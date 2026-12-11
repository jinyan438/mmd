import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import {
  ASSETS_DIR,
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

interface ResolvedLocalMedia {
  filePath: string;
  filename: string;
  mimeType: string;
  sha256?: string;
  cleanup?: () => void;
}

function runFfmpegPng(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      "ffmpeg",
      args,
      {
        encoding: "buffer",
        maxBuffer: 64 * 1024 * 1024,
        timeout: 30000,
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = stderr ? stderr.toString("utf-8").trim() : err.message;
          reject(new Error(`ffmpeg 抽帧失败: ${detail || err.message}`));
          return;
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
      }
    );
  });
}

function isValidPngBuffer(buf: Buffer): boolean {
  return (
    buf.byteLength > 16 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

export async function extractVideoFramePng(
  videoPath: string,
  position: "first" | "last" = "last"
): Promise<Buffer> {
  if (position === "first") {
    const buf = await runFfmpegPng([
      "-v",
      "error",
      "-i",
      videoPath,
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "pipe:1",
    ]);
    if (!isValidPngBuffer(buf)) {
      throw new Error("无法从视频中提取首帧");
    }
    return buf;
  }

  // Fast tail seek: decode only the final ~1.5s and reverse to grab exact last frame
  try {
    const tailBuf = await runFfmpegPng([
      "-v",
      "error",
      "-sseof",
      "-1.5",
      "-i",
      videoPath,
      "-vf",
      "reverse",
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "pipe:1",
    ]);
    if (isValidPngBuffer(tailBuf)) {
      return tailBuf;
    }
  } catch {
    // Fall back to full-stream reverse for very short or non-seekable clips
  }

  const fullBuf = await runFfmpegPng([
    "-v",
    "error",
    "-i",
    videoPath,
    "-vf",
    "reverse",
    "-frames:v",
    "1",
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "pipe:1",
  ]);
  if (!isValidPngBuffer(fullBuf)) {
    throw new Error("无法从视频中提取尾帧");
  }
  return fullBuf;
}

async function resolveLocalMediaFile(
  comfyUrl: string,
  desc: MediaSourceDescriptor
): Promise<ResolvedLocalMedia> {
  if (desc.assetId) {
    const asset = getAssetById(desc.assetId);
    if (asset) {
      const filePath = getAssetFilePath(asset);
      if (fs.existsSync(filePath)) {
        return {
          filePath,
          filename: path.basename(asset.filename),
          mimeType: asset.mimeType,
          sha256: asset.sha256,
        };
      }
    }
    const outputCandidate = getOutputFilePath(`${desc.assetId}.mp4`);
    if (fs.existsSync(outputCandidate)) {
      return {
        filePath: outputCandidate,
        filename: path.basename(outputCandidate),
        mimeType: "video/mp4",
      };
    }
  }

  if (desc.url) {
    if (desc.url.startsWith("/media/outputs/")) {
      const rawName = decodeURIComponent(
        desc.url.slice("/media/outputs/".length).split("?")[0]
      );
      const outputPath = getOutputFilePath(rawName);
      if (fs.existsSync(outputPath)) {
        return {
          filePath: outputPath,
          filename: path.basename(outputPath),
          mimeType: "video/mp4",
        };
      }
    } else if (desc.url.startsWith("/media/assets/")) {
      const rawRel = decodeURIComponent(
        desc.url.slice("/media/assets/".length).split("?")[0]
      );
      const parts = rawRel.replaceAll("\\", "/").split("/").filter(Boolean);
      const assetPath = path.resolve(ASSETS_DIR, ...parts);
      const resolvedRoot = path.resolve(ASSETS_DIR);
      if (
        assetPath.startsWith(resolvedRoot + path.sep) &&
        fs.existsSync(assetPath) &&
        fs.statSync(assetPath).isFile()
      ) {
        return {
          filePath: assetPath,
          filename: path.basename(assetPath),
          mimeType:
            desc.kind === "video"
              ? "video/mp4"
              : desc.kind === "audio"
                ? "audio/wav"
                : "image/png",
        };
      }
    } else if (desc.url.startsWith("/api/comfy/view?")) {
      const queryStr = desc.url.slice("/api/comfy/view?".length);
      const res = await fetch(`${comfyUrl}/view?${queryStr}`, {
        signal: AbortSignal.timeout(120000),
      });
      if (!res.ok) {
        throw new Error(`从 ComfyUI 获取视频失败: HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const tmpPath = path.join(
        os.tmpdir(),
        `mmd_view_${Date.now()}_${crypto.randomBytes(4).toString("hex")}.mp4`
      );
      fs.writeFileSync(tmpPath, buf);
      return {
        filePath: tmpPath,
        filename: path.basename(tmpPath),
        mimeType: res.headers.get("content-type") || "video/mp4",
        cleanup: () => {
          fs.rmSync(tmpPath, { force: true });
        },
      };
    }
  }

  if (desc.comfyRelPath) {
    const normalized = desc.comfyRelPath.replaceAll("\\", "/").replace(/^\/+/, "");
    const slashIdx = normalized.lastIndexOf("/");
    const subfolder = slashIdx === -1 ? "" : normalized.slice(0, slashIdx);
    const filename = slashIdx === -1 ? normalized : normalized.slice(slashIdx + 1);
    const query = new URLSearchParams({ filename, subfolder, type: "input" });
    const res = await fetch(`${comfyUrl}/view?${query.toString()}`, {
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      throw new Error(`从 ComfyUI 读取输入视频失败: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const ext = path.extname(filename) || ".mp4";
    const tmpPath = path.join(
      os.tmpdir(),
      `mmd_input_${Date.now()}_${crypto.randomBytes(4).toString("hex")}${ext}`
    );
    fs.writeFileSync(tmpPath, buf);
    return {
      filePath: tmpPath,
      filename,
      mimeType: res.headers.get("content-type") || "video/mp4",
      cleanup: () => {
        fs.rmSync(tmpPath, { force: true });
      },
    };
  }

  throw new Error(
    `本地素材不存在: ${desc.name || desc.assetId || desc.url || "unknown"}`
  );
}

async function ensureDescriptorUploaded(
  comfyUrl: string,
  desc: MediaSourceDescriptor
): Promise<string> {
  if (desc.comfyRelPath) {
    return desc.comfyRelPath;
  }
  if (desc.assetId) {
    const existingAsset = getAssetById(desc.assetId);
    if (existingAsset?.comfyRelPath) {
      return existingAsset.comfyRelPath;
    }
  }

  const local = await resolveLocalMediaFile(comfyUrl, desc);
  try {
    const buffer = fs.readFileSync(local.filePath);
    const sha256 =
      local.sha256 ||
      crypto.createHash("sha256").update(buffer).digest("hex");
    const cacheKey = `${comfyUrl}::${sha256}::${desc.kind}`;
    const cached = uploadedCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    let relPath: string;
    if (desc.kind === "image") {
      relPath = await uploadImageToComfy(
        comfyUrl,
        buffer,
        local.filename,
        local.mimeType
      );
    } else if (desc.kind === "video") {
      relPath = await uploadChunkedToComfy(
        comfyUrl,
        "/minimax/director/upload_chunk",
        buffer,
        local.filename,
        local.mimeType
      );
    } else {
      relPath = await uploadChunkedToComfy(
        comfyUrl,
        "/minimax/director/prepare_reference_audio_chunk",
        buffer,
        local.filename,
        local.mimeType
      );
    }

    uploadedCache.set(cacheKey, relPath);
    return relPath;
  } finally {
    local.cleanup?.();
  }
}

async function ensureFrameImageUploaded(
  comfyUrl: string,
  desc: MediaSourceDescriptor,
  defaultVideoPos: "first" | "last"
): Promise<string> {
  if (desc.kind !== "video") {
    return ensureDescriptorUploaded(comfyUrl, desc);
  }
  const position = desc.framePosition || defaultVideoPos;
  const local = await resolveLocalMediaFile(comfyUrl, desc);
  try {
    const pngBuf = await extractVideoFramePng(local.filePath, position);
    const pngSha = crypto.createHash("sha256").update(pngBuf).digest("hex");
    const cacheKey = `${comfyUrl}::${pngSha}::image`;
    const cached = uploadedCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const stem = path
      .basename(local.filename, path.extname(local.filename))
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40);
    const relPath = await uploadImageToComfy(
      comfyUrl,
      pngBuf,
      `${stem || "video"}_${position}_${pngSha.slice(0, 8)}.png`,
      "image/png"
    );
    uploadedCache.set(cacheKey, relPath);
    return relPath;
  } finally {
    local.cleanup?.();
  }
}

export type JobListener = (job: GenerationJob) => void;

interface ProgressPhase {
  label: string;
  expectedMax: number;
  start: number;
  end: number;
}

interface JobProgressTracker {
  phases: ProgressPhase[];
  activePhaseIdx: number;
  hasReceivedProgress: boolean;
  lastValue: number;
  lastMax: number;
  extraPhaseStart: number;
}

function countSigmasSteps(sigmasStr: string | undefined): number {
  const parts = (sigmasStr || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return Math.max(1, parts.length > 1 ? parts.length - 1 : 3);
}

function buildJobProgressTracker(payload: GenerateJobPayload): JobProgressTracker {
  const params = payload.params;
  const rawPhases: Array<{ label: string; expectedMax: number; weight: number }> = [];

  const mainSteps = Math.max(1, Math.round(Number(params.steps) || 8));
  if (params.selfLift?.enabled) {
    const highSteps = Math.max(
      1,
      Math.min(mainSteps - 1, Math.round(Number(params.selfLift.highresSteps) || 2))
    );
    const lowSteps = Math.max(1, mainSteps - highSteps);
    rawPhases.push({
      label: "渐进低分一采",
      expectedMax: lowSteps,
      weight: 0.45,
    });
    rawPhases.push({
      label: "渐进高分一采",
      expectedMax: highSteps,
      weight: 0.55,
    });
  } else {
    rawPhases.push({
      label: "一采",
      expectedMax: mainSteps,
      weight: 1.0,
    });
  }

  const refineSkipped =
    (params.refine?.skipFl2v ?? true) &&
    (payload.taskMode === "fl2v" || payload.taskMode === "flr2v");

  if (params.refine?.enabled && !refineSkipped) {
    const sigmasSteps = countSigmasSteps(params.refine.sigmas);
    const passes = Math.max(1, Math.round(Number(params.refine.passes) || 1));
    const tiles = params.refine.enableTiling
      ? Math.max(1, Math.round(Number(params.refine.tileCount) || 2))
      : 1;
    const totalSubPasses = passes * tiles;
    const totalRefineWeight = Math.min(
      1.35,
      Math.max(
        0.35,
        passes *
          (sigmasSteps / mainSteps) *
          (params.refine.mode === "refine" ? 1.0 : 1.35)
      )
    );
    const perSubWeight = totalRefineWeight / totalSubPasses;
    for (let i = 0; i < totalSubPasses; i++) {
      rawPhases.push({
        label: totalSubPasses > 1 ? `二采 ${i + 1}/${totalSubPasses}` : "二采",
        expectedMax: sigmasSteps,
        weight: perSubWeight,
      });
    }
  }

  if (params.faceRefine?.enabled) {
    const faceSteps = Math.max(
      1,
      Math.round(Number(params.faceRefine.steps) || 8)
    );
    rawPhases.push({
      label: "人脸精修",
      expectedMax: faceSteps,
      weight: 0.28,
    });
  }

  const totalWeight = rawPhases.reduce((sum, p) => sum + p.weight, 0) || 1;
  const rangeStart = 0.06;
  const rangeEnd = 0.93;
  const span = rangeEnd - rangeStart;

  let cursor = rangeStart;
  const phases: ProgressPhase[] = rawPhases.map((p, idx) => {
    const start = cursor;
    const end =
      idx === rawPhases.length - 1
        ? rangeEnd
        : start + (p.weight / totalWeight) * span;
    cursor = end;
    return {
      label: p.label,
      expectedMax: p.expectedMax,
      start,
      end,
    };
  });

  return {
    phases,
    activePhaseIdx: 0,
    hasReceivedProgress: false,
    lastValue: 0,
    lastMax: 0,
    extraPhaseStart: rangeEnd,
  };
}

class ComfyJobManager {
  private clientId = `mmd_canvas_${crypto.randomBytes(6).toString("hex")}`;
  private jobs = new Map<string, GenerationJob>();
  private promptToJobId = new Map<string, string>();
  private jobCombineNodeId = new Map<string, string>();
  private jobDirectorNodeId = new Map<string, string>();
  private jobRefineNodeId = new Map<string, string>();
  private jobSelfLiftNodeId = new Map<string, string>();
  private jobProgressTrackers = new Map<string, JobProgressTracker>();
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
        startedAt: job.startedAt ?? Date.now(),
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
        let stage = "准备模型";
        let minProgress = job.progress;
        if (String(node) === directorId) {
          stage = "导演台准备采样";
          minProgress = Math.max(minProgress, 0.06);
        } else if (String(node) === refineId) {
          stage = "配置二采参数";
        } else if (String(node) === selfLiftId) {
          stage = "配置渐进采样";
        } else if (String(node) === combineId) {
          stage = "封装 MP4";
          minProgress = Math.max(minProgress, 0.95);
        }
        this.updateJob(jobId, {
          status: "running",
          stage,
          progress: minProgress,
        });
      }
    } else if (type === "progress") {
      const value = Math.max(0, Number(data.value ?? 0));
      const max = Math.max(1, Number(data.max ?? 1));
      const localRatio = Math.min(1, Math.max(0, value / max));

      const tracker = this.jobProgressTrackers.get(jobId);
      let overallProgress = Math.min(0.94, Math.max(0.06, 0.06 + localRatio * 0.87));
      let stageLabel = `采样 ${value}/${max}`;

      if (tracker && tracker.phases.length > 0) {
        if (!tracker.hasReceivedProgress) {
          tracker.hasReceivedProgress = true;
        } else if (value < tracker.lastValue || max !== tracker.lastMax) {
          // Entered a new sub-progress cycle
          if (tracker.activePhaseIdx + 1 < tracker.phases.length) {
            const matchedIdx = tracker.phases.findIndex(
              (p, i) => i > tracker.activePhaseIdx && p.expectedMax === max
            );
            tracker.activePhaseIdx =
              matchedIdx !== -1 ? matchedIdx : tracker.activePhaseIdx + 1;
          } else {
            // Extra unpredicted phase (e.g. tiled VAE decode or extra face loop)
            tracker.activePhaseIdx = tracker.phases.length;
            tracker.extraPhaseStart = Math.max(
              tracker.extraPhaseStart,
              job.progress
            );
          }
        }

        tracker.lastValue = value;
        tracker.lastMax = max;

        if (tracker.activePhaseIdx < tracker.phases.length) {
          const phase = tracker.phases[tracker.activePhaseIdx];
          overallProgress =
            phase.start + (phase.end - phase.start) * localRatio;
          stageLabel = `${phase.label} ${value}/${max}`;
        } else {
          // Smoothly creep between current progress and 94% for extra post-processing steps
          const floor = Math.min(0.93, tracker.extraPhaseStart);
          overallProgress = floor + (0.94 - floor) * localRatio;
          stageLabel = `后处理 ${value}/${max}`;
        }
      }

      const monotonicProgress = Math.min(
        0.94,
        Math.max(job.progress, overallProgress)
      );

      this.updateJob(jobId, {
        status: "running",
        stage: stageLabel,
        step: value,
        maxStep: max,
        progress: monotonicProgress,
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
    this.jobProgressTrackers.delete(jobId);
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
            status?: {
              status_str?: string;
              completed?: boolean;
              messages?: Array<[string, Record<string, unknown>]>;
            };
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
        const finishedAt = Date.now();
        let elapsedSec: number | undefined;
        const messages = entry.status?.messages;
        if (Array.isArray(messages)) {
          let execStartTs: number | undefined;
          let execSuccessTs: number | undefined;
          for (const msg of messages) {
            if (!Array.isArray(msg) || msg.length < 2) continue;
            const [eventName, payload] = msg;
            const ts = Number(payload?.timestamp);
            if (!Number.isFinite(ts)) continue;
            if (eventName === "execution_start" && execStartTs === undefined) {
              execStartTs = ts;
            } else if (eventName === "execution_success") {
              execSuccessTs = ts;
            }
          }
          if (
            execStartTs !== undefined &&
            execSuccessTs !== undefined &&
            execSuccessTs >= execStartTs
          ) {
            elapsedSec = Math.max(
              0.1,
              Number(((execSuccessTs - execStartTs) / 1000).toFixed(1))
            );
          }
        }
        if (elapsedSec === undefined) {
          const startMs = job.startedAt ?? job.createdAt;
          elapsedSec = Math.max(
            0.1,
            Number(((finishedAt - startMs) / 1000).toFixed(1))
          );
        }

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
          elapsedSec,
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
      if (
        payload.startFrame?.kind === "video" ||
        payload.endFrame?.kind === "video"
      ) {
        this.updateJob(jobId, { stage: "提取视频衔接帧" });
      }
      const startImageFile = payload.startFrame
        ? await ensureFrameImageUploaded(comfyUrl, payload.startFrame, "last")
        : undefined;
      const endImageFile = payload.endFrame
        ? await ensureFrameImageUploaded(comfyUrl, payload.endFrame, "first")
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
      this.jobProgressTrackers.set(jobId, buildJobProgressTracker(payload));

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
