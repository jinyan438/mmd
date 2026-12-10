import type {
  AppSettings,
  AssetRecord,
  CanvasProject,
  CanvasProjectMeta,
  ComfyMediaItem,
  ComfyStatus,
  GenerateJobPayload,
  GenerationJob,
  MediaKind,
  WorkflowSummary,
} from "../shared/types";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) msg = body.error;
    } catch {
      const text = await res.text().catch(() => "");
      if (text) msg = text;
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getSettings: () => req<AppSettings>("/api/settings"),
  saveSettings: (settings: AppSettings) =>
    req<AppSettings>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    }),

  getComfyStatus: (url?: string) =>
    req<ComfyStatus>(
      url
        ? `/api/comfy/status?url=${encodeURIComponent(url)}`
        : "/api/comfy/status"
    ),

  getComfyMedia: (kind: MediaKind) =>
    req<{ items: ComfyMediaItem[] }>(`/api/comfy/media?kind=${kind}`),

  getWorkflow: () =>
    req<{ workflow: Record<string, unknown>; summary: WorkflowSummary }>(
      "/api/workflow"
    ),
  saveWorkflow: (workflow: Record<string, unknown>) =>
    req<{ workflow: Record<string, unknown>; summary: WorkflowSummary }>(
      "/api/workflow",
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflow }),
      }
    ),
  resetWorkflow: () =>
    req<{ workflow: Record<string, unknown>; summary: WorkflowSummary }>(
      "/api/workflow/reset",
      { method: "POST" }
    ),

  listAssets: () => req<{ assets: AssetRecord[] }>("/api/assets"),

  uploadAsset: async (
    file: File,
    meta?: { width?: number; height?: number; durationSec?: number }
  ): Promise<AssetRecord> => {
    const form = new FormData();
    form.append("file", file);
    if (meta?.width) form.append("width", String(meta.width));
    if (meta?.height) form.append("height", String(meta.height));
    if (meta?.durationSec) form.append("durationSec", String(meta.durationSec));
    const res = await req<{ asset: AssetRecord }>("/api/assets/upload", {
      method: "POST",
      body: form,
    });
    return res.asset;
  },

  uploadDataUrl: async (
    dataUrl: string,
    name: string,
    width?: number,
    height?: number
  ): Promise<AssetRecord> => {
    const res = await req<{ asset: AssetRecord }>("/api/assets/from-dataurl", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl, name, width, height }),
    });
    return res.asset;
  },

  listProjects: () => req<{ projects: CanvasProjectMeta[] }>("/api/projects"),
  getProject: (id: string) =>
    req<{ project: CanvasProject }>(`/api/projects/${encodeURIComponent(id)}`),
  saveProject: (project: CanvasProject) =>
    req<{ project: CanvasProject }>(
      `/api/projects/${encodeURIComponent(project.id)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(project),
      }
    ),
  deleteProject: (id: string) =>
    req<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  generate: (payload: GenerateJobPayload) =>
    req<{ job: GenerationJob }>("/api/jobs/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  cancelJob: (jobId: string) =>
    req<{ job: GenerationJob }>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    }),
};

export function subscribeJobEvents(
  onInit: (jobs: GenerationJob[]) => void,
  onUpdate: (job: GenerationJob) => void
): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let timer: number | null = null;

  const connect = () => {
    if (closed) return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data) as {
          type?: string;
          jobs?: GenerationJob[];
          job?: GenerationJob;
        };
        if (msg.type === "jobs:init" && Array.isArray(msg.jobs)) {
          onInit(msg.jobs);
        } else if (msg.type === "job:update" && msg.job) {
          onUpdate(msg.job);
        }
      } catch {
        // ignore
      }
    };
    ws.onclose = () => {
      if (!closed) {
        timer = window.setTimeout(connect, 2500);
      }
    };
    ws.onerror = () => {
      ws?.close();
    };
  };

  connect();

  return () => {
    closed = true;
    if (timer !== null) clearTimeout(timer);
    ws?.close();
  };
}
