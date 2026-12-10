import crypto from "node:crypto";
import fs from "node:fs";
import WebSocket from "ws";
import {
  getActiveWorkflow,
  getSettings,
  normalizeComfyUrl,
} from "./config.ts";
import {
  getAssetById,
  getAssetFilePath,
  getOutputFilePath,
  saveUploadedAsset,
} from "./storage.ts";
import { buildH3WorkflowGraph } from "./workflowBuilder.ts";
import type {
  ComfyMediaItem,
  ComfyStatus,
  GenerateJobPayload,
  GenerationJob,
  MediaKind,
  MediaSourceDescriptor,
} from "../src/shared/types.ts";

const CHUNK_SIZE = 4 * 1024 * 1024;
const uploadedCache = new Map<string, string>(); // `${comfyUrl}::${sha256}::${kind}` -> relPath

function toWsUrl(httpUrl: string, clientId: string): string {
  const base = httpUrl.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  return `${base}/ws?clientId=${encodeURIComponent(clientId)}`;
}

async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<T> {
  const signal = AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, { ...init, signal });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
  return res.json() as Promise<T>;
}

export async function checkComfyStatus(overrideUrl?: string): Promise<ComfyStatus> {
  const comfyUrl = normalizeComfyUrl(overrideUrl ?? getSettings().comfyUrl);
  try {
    const [stats, objectInfo, queue] = await Promise.all([
      fetchJson<{
        devices?: Array<{
          name?: string;
          vram_total?: number;
          vram_free?: number;
        }>;
      }>(`${comfyUrl}/system_stats`, {}, 4000),
      fetchJson<Record<string, unknown>>(
        `${comfyUrl}/object_info/ComfyMiniMaxH3Director`,
        {},
        4000
      ).catch((): Record<string, unknown> => ({})),
      fetchJson<{ queue_running?: unknown[]; queue_pending?: unknown[] }>(
        `${comfyUrl}/queue`,
        {},
        4000
      ).catch(() => ({ queue_running: [], queue_pending: [] })),
    ]);

    const device = stats.devices?.[0];
    return {
      connected: true,
      comfyUrl,
      directorNodeAvailable: Boolean(objectInfo?.ComfyMiniMaxH3Director),
      gpuName: device?.name,
      vramTotalBytes: device?.vram_total,
      vramFreeBytes: device?.vram_free,
      queueRunning: queue.queue_running?.length ?? 0,
      queuePending: queue.queue_pending?.length ?? 0,
    };
  } catch (err) {
    return {
      connected: false,
      comfyUrl,
      directorNodeAvailable: false,
      queueRunning: 0,
      queuePending: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function listComfyInputMedia(
  kind: MediaKind
): Promise<ComfyMediaItem[]> {
  const comfyUrl = getSettings().comfyUrl;
  const data = await fetchJson<{ items?: ComfyMediaItem[] } | ComfyMediaItem[]>(
    `${comfyUrl}/minimax/director/list_input_media?kind=${encodeURIComponent(kind)}`,
    {},
    10000
  );
  if (Array.isArray(data)) return data;
  return Array.isArray(data.items) ? data.items : [];
}

async function uploadImageToComfy(
  comfyUrl: string,
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string> {
  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], {
    type: mimeType || "image/png",
  });
  form.append("image", blob, filename);
  form.append("subfolder", "mmd_canvas");
  form.append("type", "input");
  form.append("overwrite", "false");

  const res = await fetch(`${comfyUrl}/upload/image`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    throw new Error(`上传图片到 ComfyUI 失败: HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    name?: string;
    subfolder?: string;
    type?: string;
  };
  if (!data.name) {
    throw new Error("ComfyUI 未返回有效的图片文件名");
  }
  return [data.subfolder, data.name].filter(Boolean).join("/");
}

async function uploadChunkedToComfy(
  comfyUrl: string,
  endpoint: string,
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string> {
  const uploadId = `mmd_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const totalChunks = Math.max(1, Math.ceil(buffer.byteLength / CHUNK_SIZE));
  let finalResult: { name?: string; relPath?: string; subfolder?: string } = {};

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(buffer.byteLength, start + CHUNK_SIZE);
    const slice = buffer.subarray(start, end);

    const form = new FormData();
    form.append("upload_id", uploadId);
    form.append("filename", filename);
    form.append("chunk_index", String(i));
    form.append("total_chunks", String(totalChunks));
    form.append(
      "chunk",
      new Blob([new Uint8Array(slice)], {
        type: mimeType || "application/octet-stream",
      }),
      filename
    );

    const res = await fetch(`${comfyUrl}${endpoint}`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`分片上传失败 (${endpoint}): HTTP ${res.status} ${text}`);
    }
    finalResult = (await res.json()) as typeof finalResult;
  }

  const rel =
    finalResult.relPath ||
    [finalResult.subfolder, finalResult.name].filter(Boolean).join("/");
  if (!rel) {
    throw new Error(`ComfyUI 未返回有效媒体路径 (${endpoint})`);
  }
  return rel;
}

async function ensureDescriptorUploaded(
  comfyUrl: string,
  desc: MediaSourceDescriptor
): Promise<string> {
  if (desc.comfyRelPath) {
    return desc.comfyRelPath;
  }
  if (!desc.assetId) {
    throw new Error("媒体源缺少 assetId 或 comfyRelPath");
  }
  const asset = getAssetById(desc.assetId);
  if (!asset) {
    throw new Error(`本地素材不存在: ${desc.assetId}`);
  }
  if (asset.comfyRelPath) {
    return asset.comfyRelPath;
  }

  const cacheKey = `${comfyUrl}::${asset.sha256}::${desc.kind}`;
  const cached = uploadedCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const filePath = getAssetFilePath(asset);
  const buffer = fs.readFileSync(filePath);
  let relPath: string;

  if (desc.kind === "image") {
    relPath = await uploadImageToComfy(
      comfyUrl,
      buffer,
      asset.filename,
      asset.mimeType
    );
  } else if (desc.kind === "video") {
    relPath = await uploadChunkedToComfy(
      comfyUrl,
      "/minimax/director/upload_chunk",
      buffer,
      asset.filename,
      asset.mimeType
    );
  } else {
    relPath = await uploadChunkedToComfy(
      comfyUrl,
      "/minimax/director/prepare_reference_audio_chunk",
      buffer,
      asset.filename,
      asset.mimeType
    );
  }

  uploadedCache.set(cacheKey, relPath);
  return relPath;
}

export type JobListener = (job: GenerationJob) => void;

class ComfyJobManager {
  private clientId = `mmd_canvas_${crypto.randomBytes(6).toString("hex")}`;
  private jobs = new Map<string, GenerationJob>();
  private promptToJobId = new Map<string, string>();
  private jobCombineNodeId = new Map<string, string>();
  private jobDirectorNodeId = new Map<string, string>();
  private jobRefineNodeId = new Map<string, string>();
  private jobSelfLiftNodeId = new Map<string, string>();
  private listeners = new Set<JobListener>();
  private ws: WebSocket | null = null;
  private wsUrl = "";
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pollTimers = new Map<string, NodeJS.Timeout>();

  subscribe(listener: JobListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(job: GenerationJob): void {
    for (const listener of this.listeners) {
      try {
        listener(job);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  private updateJob(jobId: string, patch: Partial<GenerationJob>): GenerationJob | null {
    const existing = this.jobs.get(jobId);
    if (!existing) return null;
    const next: GenerationJob = {
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    };
    this.jobs.set(jobId, next);
    this.emit(next);
    return next;
  }

  listJobs(): GenerationJob[] {
    return Array.from(this.jobs.values()).sort(
      (a, b) => b.createdAt - a.createdAt
    );
  }

  getJob(jobId: string): GenerationJob | null {
    return this.jobs.get(jobId) ?? null;
  }

  ensureWsConnected(comfyUrl?: string): void {
    const url = normalizeComfyUrl(comfyUrl ?? getSettings().comfyUrl);
    if (
      this.ws &&
      this.wsUrl === url &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    this.wsUrl = url;
    const wsEndpoint = toWsUrl(url, this.clientId);
    try {
      const socket = new WebSocket(wsEndpoint);
      this.ws = socket;

      socket.on("message", (raw) => {
        if (typeof raw !== "string" && !Buffer.isBuffer(raw)) return;
        const text = raw.toString("utf-8");
        if (!text.startsWith("{")) return;
        try {
          const msg = JSON.parse(text) as {
            type?: string;
            data?: Record<string, unknown>;
          };
          this.handleComfyWsMessage(msg);
        } catch {
          // ignore binary/non-json messages
        }
      });

      socket.on("close", () => {
        if (this.ws === socket) {
          this.ws = null;
        }
        this.scheduleReconnect();
      });

      socket.on("error", () => {
        // handled on close
      });
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      const hasActive = Array.from(this.jobs.values()).some(
        (j) =>
          j.status === "uploading" ||
          j.status === "queued" ||
          j.status === "running"
      );
      if (hasActive) {
        this.ensureWsConnected();
      }
    }, 3000);
  }

  private handleComfyWsMessage(msg: {
    type?: string;
    data?: Record<string, unknown>;
  }): void {
    const type = msg.type;
    const data = msg.data || {};
    const promptId = typeof data.prompt_id === "string" ? data.prompt_id : "";
    const jobId = promptId ? this.promptToJobId.get(promptId) : undefined;
    if (!jobId) return;

    const job = this.jobs.get(jobId);
    if (!job || job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
      return;
    }

    if (type === "execution_start") {
      this.updateJob(jobId, {
        status: "running",
        stage: "加载模型",
        progress: Math.max(job.progress, 0.05),
      });
    } else if (type === "executing") {
      const node = data.node;
      if (node === null) {
        // Execution finished for this prompt
        void this.checkHistoryAndFinalize(jobId);
      } else {
        const directorId = this.jobDirectorNodeId.get(jobId);
        const combineId = this.jobCombineNodeId.get(jobId);
        const refineId = this.jobRefineNodeId.get(jobId);
        const selfLiftId = this.jobSelfLiftNodeId.get(jobId);
        let stage = "执行节点";
        if (String(node) === directorId) stage = "导演台采样";
        else if (String(node) === refineId) stage = "准备二采";
        else if (String(node) === selfLiftId) stage = "渐进一采";
        else if (String(node) === combineId) stage = "封装 MP4";
        this.updateJob(jobId, {
          status: "running",
          stage,
        });
      }
    } else if (type === "progress") {
      const value = Number(data.value ?? 0);
      const max = Math.max(1, Number(data.max ?? 1));
      const ratio = Math.min(0.95, Math.max(0.05, value / max));
      this.updateJob(jobId, {
        status: "running",
        stage: `采样 ${value}/${max}`,
        step: value,
        maxStep: max,
        progress: ratio,
      });
    } else if (type === "executed") {
      const node = String(data.node ?? "");
      const combineId = this.jobCombineNodeId.get(jobId);
      if (node && node === combineId) {
        void this.checkHistoryAndFinalize(jobId);
      }
    } else if (type === "execution_error") {
      const errMsg = String(
        data.exception_message || data.error || "ComfyUI 执行出错"
      );
      this.stopPolling(jobId);
      this.updateJob(jobId, {
        status: "failed",
        stage: "失败",
        error: errMsg,
      });
    } else if (type === "execution_interrupted") {
      this.stopPolling(jobId);
      this.updateJob(jobId, {
        status: "cancelled",
        stage: "已中断",
      });
    }
  }

  private startPolling(jobId: string): void {
    this.stopPolling(jobId);
    const timer = setInterval(() => {
      void this.checkHistoryAndFinalize(jobId);
    }, 3000);
    this.pollTimers.set(jobId, timer);
  }

  private stopPolling(jobId: string): void {
    const timer = this.pollTimers.get(jobId);
    if (timer) {
      clearInterval(timer);
      this.pollTimers.delete(jobId);
    }
  }

  private async checkHistoryAndFinalize(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || !job.promptId) return;
    if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
      this.stopPolling(jobId);
      return;
    }

    const comfyUrl = getSettings().comfyUrl;
    try {
      const history = await fetchJson<
        Record<
          string,
          {
            status?: { status_str?: string; completed?: boolean };
            outputs?: Record<
              string,
              {
                gifs?: Array<{
                  filename?: string;
                  subfolder?: string;
                  type?: string;
                  format?: string;
                }>;
              }
            >;
          }
        >
      >(`${comfyUrl}/history/${encodeURIComponent(job.promptId)}`, {}, 10000);

      const entry = history[job.promptId];
      if (!entry) return;

      if (entry.status?.status_str === "error") {
        this.stopPolling(jobId);
        this.updateJob(jobId, {
          status: "failed",
          stage: "失败",
          error: "ComfyUI 任务执行失败，请查看 ComfyUI 控制台",
        });
        return;
      }

      const combineId = this.jobCombineNodeId.get(jobId) || "38";
      const gifs = entry.outputs?.[combineId]?.gifs || [];
      const output =
        gifs.find(
          (item) =>
            typeof item.filename === "string" &&
            /\.mp4$/i.test(item.filename)
        ) ?? gifs[0];

      if (entry.status?.completed && output?.filename) {
        this.stopPolling(jobId);
        const viewParams = {
          filename: output.filename,
          subfolder: output.subfolder ?? "",
          type: output.type ?? "output",
        };
        const query = new URLSearchParams(viewParams);
        let outputUrl = `/api/comfy/view?${query.toString()}`;
        let outputAssetId: string | undefined;

        try {
          const videoRes = await fetch(`${comfyUrl}/view?${query.toString()}`, {
            signal: AbortSignal.timeout(120000),
          });
          if (videoRes.ok) {
            const buf = Buffer.from(await videoRes.arrayBuffer());
            const localName = `${jobId}.mp4`;
            fs.writeFileSync(getOutputFilePath(localName), buf);
            const asset = saveUploadedAsset(
              buf,
              output.filename,
              "video/mp4",
              "video",
              {
                width: job.width,
                height: job.height,
                durationSec: job.durationSec,
              }
            );
            outputAssetId = asset.id;
            outputUrl = `/media/outputs/${encodeURIComponent(localName)}`;
          }
        } catch {
          // Keep proxy /api/comfy/view fallback
        }

        this.updateJob(jobId, {
          status: "completed",
          stage: "完成",
          progress: 1,
          outputUrl,
          outputAssetId,
          comfyViewParams: viewParams,
        });
      }
    } catch {
      // Transient polling error; retry on next tick
    }
  }

  async startGeneration(payload: GenerateJobPayload): Promise<GenerationJob> {
    const comfyUrl = getSettings().comfyUrl;
    this.ensureWsConnected(comfyUrl);

    const jobId = `job_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const initialJob: GenerationJob = {
      id: jobId,
      nodeId: payload.nodeId,
      status: "uploading",
      stage: "上传素材",
      progress: 0.02,
      step: 0,
      maxStep: payload.params.steps || 8,
      taskType: payload.taskMode,
      seed: payload.params.seed,
      durationSec: payload.params.durationSec,
      frameCount: 0,
      width: payload.params.width,
      height: payload.params.height,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.jobs.set(jobId, initialJob);
    this.emit(initialJob);

    try {
      const startImageFile = payload.startFrame
        ? await ensureDescriptorUploaded(comfyUrl, payload.startFrame)
        : undefined;
      const endImageFile = payload.endFrame
        ? await ensureDescriptorUploaded(comfyUrl, payload.endFrame)
        : undefined;
      const sourceVideoFile = payload.sourceVideo
        ? await ensureDescriptorUploaded(comfyUrl, payload.sourceVideo)
        : undefined;

      const refImageFiles: string[] = [];
      for (const item of payload.refImages.slice(0, 9)) {
        refImageFiles.push(await ensureDescriptorUploaded(comfyUrl, item));
      }

      const refVideoFiles: string[] = [];
      for (const item of payload.refVideos.slice(0, 3)) {
        refVideoFiles.push(await ensureDescriptorUploaded(comfyUrl, item));
      }

      const refAudioFiles: string[] = [];
      for (const item of payload.refAudios.slice(0, 3)) {
        refAudioFiles.push(await ensureDescriptorUploaded(comfyUrl, item));
      }

      const baseWorkflow = getActiveWorkflow();
      const built = buildH3WorkflowGraph(baseWorkflow, {
        taskMode: payload.taskMode,
        prompt: payload.prompt,
        negativePrompt: payload.negativePrompt,
        params: payload.params,
        startImageFile,
        endImageFile,
        sourceVideoFile,
        refImageFiles,
        refVideoFiles,
        refAudioFiles,
        outputPrefix: "H3Canvas/shot",
      });

      this.jobDirectorNodeId.set(jobId, built.directorNodeId);
      this.jobCombineNodeId.set(jobId, built.videoCombineNodeId);
      if (built.refineNodeId) this.jobRefineNodeId.set(jobId, built.refineNodeId);
      if (built.selfLiftNodeId) this.jobSelfLiftNodeId.set(jobId, built.selfLiftNodeId);

      const submitRes = await fetchJson<{
        prompt_id?: string;
        error?: unknown;
        node_errors?: Record<string, unknown>;
      }>(
        `${comfyUrl}/prompt`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: built.graph,
            client_id: this.clientId,
          }),
        },
        30000
      );

      if (
        !submitRes.prompt_id ||
        submitRes.error ||
        (submitRes.node_errors && Object.keys(submitRes.node_errors).length > 0)
      ) {
        const detail = JSON.stringify(
          submitRes.error || submitRes.node_errors || "ComfyUI 拒绝了工作流"
        );
        throw new Error(detail);
      }

      this.promptToJobId.set(submitRes.prompt_id, jobId);
      const queuedJob = this.updateJob(jobId, {
        promptId: submitRes.prompt_id,
        status: "queued",
        stage: "排队中",
        progress: 0.04,
        seed: built.seed,
        frameCount: built.frameCount,
        width: built.width,
        height: built.height,
      });

      this.startPolling(jobId);
      return queuedJob ?? initialJob;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failed = this.updateJob(jobId, {
        status: "failed",
        stage: "失败",
        error: msg,
      });
      return failed ?? initialJob;
    }
  }

  async cancelJob(jobId: string): Promise<GenerationJob | null> {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    const comfyUrl = getSettings().comfyUrl;

    if (job.promptId) {
      try {
        await fetch(`${comfyUrl}/queue`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ delete: [job.promptId] }),
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        // ignore
      }
      if (job.status === "running") {
        try {
          await fetch(`${comfyUrl}/interrupt`, {
            method: "POST",
            signal: AbortSignal.timeout(5000),
          });
        } catch {
          // ignore
        }
      }
    }

    this.stopPolling(jobId);
    return this.updateJob(jobId, {
      status: "cancelled",
      stage: "已中断",
    });
  }
}

export const jobManager = new ComfyJobManager();
