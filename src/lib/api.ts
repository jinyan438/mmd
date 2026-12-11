import type {
  AppSettings,
  AssetFolderRecord,
  AssetLibraryCategory,
  AssetRecord,
  CanvasProject,
  CanvasProjectMeta,
  ComfyMediaItem,
  ComfyStatus,
  GenerateH3PromptPayload,
  GenerateH3PromptResult,
  GenerateJobPayload,
  GenerationJob,
  LlmSettings,
  LlmSkillStatus,
  MediaKind,
  PromptAssetRecord,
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
  saveSettings: (
    settings: Partial<{ comfyUrl: string; llm: Partial<LlmSettings> }>
  ) =>
    req<AppSettings>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    }),

  getLlmSkillStatus: () => req<LlmSkillStatus>("/api/llm/skill-status"),
  fetchLlmModels: (llm?: Partial<LlmSettings>) =>
    req<{ models: string[] }>("/api/llm/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(llm ?? {}),
    }),
  testLlmConnection: (llm?: Partial<LlmSettings>) =>
    req<{ ok: boolean; message: string; modelsCount?: number }>(
      "/api/llm/test",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(llm ?? {}),
      }
    ),
  generateH3Prompt: (payload: GenerateH3PromptPayload) =>
    req<GenerateH3PromptResult>("/api/llm/generate-h3-prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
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

  getLibrary: () =>
    req<{
      assets: AssetRecord[];
      promptAssets: PromptAssetRecord[];
      folders: AssetFolderRecord[];
      localPath: string;
    }>("/api/library"),

  openLocalAssetsFolder: (category?: AssetLibraryCategory) =>
    req<{ ok: boolean; path: string }>("/api/assets/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category }),
    }),

  listAssets: () => req<{ assets: AssetRecord[] }>("/api/assets"),

  updateAsset: async (
    id: string,
    patch: { name?: string; boundPrompt?: string; folderId?: string | null }
  ): Promise<AssetRecord> => {
    const res = await req<{ asset: AssetRecord }>(
      `/api/assets/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }
    );
    return res.asset;
  },

  deleteAsset: (id: string) =>
    req<{ ok: boolean }>(`/api/assets/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listAssetFolders: () =>
    req<{ folders: AssetFolderRecord[] }>("/api/asset-folders"),

  createAssetFolder: async (payload: {
    category: AssetLibraryCategory;
    name: string;
    parentId?: string | null;
  }): Promise<AssetFolderRecord> => {
    const res = await req<{ folder: AssetFolderRecord }>("/api/asset-folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return res.folder;
  },

  updateAssetFolder: async (
    id: string,
    patch: { name?: string; parentId?: string | null }
  ): Promise<AssetFolderRecord> => {
    const res = await req<{ folder: AssetFolderRecord }>(
      `/api/asset-folders/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }
    );
    return res.folder;
  },

  deleteAssetFolder: (id: string) =>
    req<{ ok: boolean }>(`/api/asset-folders/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  listPromptAssets: () =>
    req<{ promptAssets: PromptAssetRecord[] }>("/api/prompt-assets"),

  createPromptAsset: async (payload: {
    name: string;
    content: string;
    folderId?: string | null;
  }): Promise<PromptAssetRecord> => {
    const res = await req<{ promptAsset: PromptAssetRecord }>(
      "/api/prompt-assets",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    return res.promptAsset;
  },

  updatePromptAsset: async (
    id: string,
    patch: { name?: string; content?: string; folderId?: string | null }
  ): Promise<PromptAssetRecord> => {
    const res = await req<{ promptAsset: PromptAssetRecord }>(
      `/api/prompt-assets/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }
    );
    return res.promptAsset;
  },

  deletePromptAsset: (id: string) =>
    req<{ ok: boolean }>(`/api/prompt-assets/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  uploadAsset: async (
    file: File,
    meta?: {
      width?: number;
      height?: number;
      durationSec?: number;
      folderId?: string;
    }
  ): Promise<AssetRecord> => {
    const form = new FormData();
    form.append("file", file);
    if (meta?.width) form.append("width", String(meta.width));
    if (meta?.height) form.append("height", String(meta.height));
    if (meta?.durationSec) form.append("durationSec", String(meta.durationSec));
    if (meta?.folderId) form.append("folderId", meta.folderId);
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

export interface LibrarySyncPayload {
  assets: AssetRecord[];
  promptAssets: PromptAssetRecord[];
  folders: AssetFolderRecord[];
  localPath?: string;
}

export function subscribeJobEvents(
  onInit: (jobs: GenerationJob[]) => void,
  onUpdate: (job: GenerationJob) => void,
  onLibrarySync?: (payload: LibrarySyncPayload) => void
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
          assets?: AssetRecord[];
          promptAssets?: PromptAssetRecord[];
          folders?: AssetFolderRecord[];
          localPath?: string;
        };
        if (msg.type === "jobs:init" && Array.isArray(msg.jobs)) {
          onInit(msg.jobs);
        } else if (msg.type === "job:update" && msg.job) {
          onUpdate(msg.job);
        } else if (
          msg.type === "library:sync" &&
          Array.isArray(msg.assets) &&
          Array.isArray(msg.promptAssets) &&
          Array.isArray(msg.folders)
        ) {
          onLibrarySync?.({
            assets: msg.assets,
            promptAssets: msg.promptAssets,
            folders: msg.folders,
            localPath: msg.localPath,
          });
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
