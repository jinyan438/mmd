import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppSettings, WorkflowSummary } from "../src/shared/types.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, "..");
export const DATA_DIR = path.join(ROOT_DIR, "data");
export const ASSETS_DIR = path.join(DATA_DIR, "assets");
export const OUTPUTS_DIR = path.join(DATA_DIR, "outputs");
export const PROJECTS_DIR = path.join(DATA_DIR, "projects");
export const DIST_DIR = path.join(ROOT_DIR, "dist");

export const SETTINGS_PATH = path.join(DATA_DIR, "settings.json");
export const DEFAULT_WORKFLOW_PATH = path.join(
  __dirname,
  "workflows",
  "H3Workflow.json"
);
export const CUSTOM_WORKFLOW_PATH = path.join(DATA_DIR, "custom_workflow.json");

export const DEFAULT_SETTINGS: AppSettings = {
  comfyUrl: "http://127.0.0.1:8188",
};

export type ComfyApiNode = {
  class_type: string;
  inputs: Record<string, unknown>;
};

export type ComfyApiGraph = Record<string, ComfyApiNode>;

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, ASSETS_DIR, OUTPUTS_DIR, PROJECTS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function normalizeComfyUrl(rawUrl: string): string {
  const trimmed = (rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_SETTINGS.comfyUrl;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function getSettings(): AppSettings {
  ensureDataDirs();
  if (!fs.existsSync(SETTINGS_PATH)) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8"));
    return {
      comfyUrl: normalizeComfyUrl(parsed.comfyUrl ?? DEFAULT_SETTINGS.comfyUrl),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(next: Partial<AppSettings>): AppSettings {
  ensureDataDirs();
  const current = getSettings();
  const merged: AppSettings = {
    comfyUrl: normalizeComfyUrl(next.comfyUrl ?? current.comfyUrl),
  };
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(merged, null, 2), "utf-8");
  return merged;
}

export function hasCustomWorkflow(): boolean {
  return fs.existsSync(CUSTOM_WORKFLOW_PATH);
}

export function getActiveWorkflow(): ComfyApiGraph {
  ensureDataDirs();
  const target = hasCustomWorkflow()
    ? CUSTOM_WORKFLOW_PATH
    : DEFAULT_WORKFLOW_PATH;
  return JSON.parse(fs.readFileSync(target, "utf-8")) as ComfyApiGraph;
}

export function saveCustomWorkflow(graph: ComfyApiGraph): void {
  ensureDataDirs();
  fs.writeFileSync(
    CUSTOM_WORKFLOW_PATH,
    JSON.stringify(graph, null, 2),
    "utf-8"
  );
}

export function resetCustomWorkflow(): void {
  if (fs.existsSync(CUSTOM_WORKFLOW_PATH)) {
    fs.unlinkSync(CUSTOM_WORKFLOW_PATH);
  }
}

export function findNodeIdByClass(
  graph: ComfyApiGraph,
  classType: string,
  fallbackId?: string
): string | null {
  if (fallbackId && graph[fallbackId]?.class_type === classType) {
    return fallbackId;
  }
  for (const [id, node] of Object.entries(graph)) {
    if (node?.class_type === classType) return id;
  }
  return null;
}

export function summarizeWorkflow(graph: ComfyApiGraph): WorkflowSummary {
  const directorId = findNodeIdByClass(graph, "ComfyMiniMaxH3Director", "68");
  const combineId = findNodeIdByClass(graph, "VHS_VideoCombine", "38");
  const faceRefineId = findNodeIdByClass(
    graph,
    "MiniMaxH3DirectorFaceRefine",
    "72"
  );
  const refineId = findNodeIdByClass(graph, "MiniMaxH3DirectorRefine", "73");
  const selfLiftId = findNodeIdByClass(
    graph,
    "MiniMaxH3DirectorSelfLift",
    "75"
  );
  const unetId = findNodeIdByClass(graph, "UNETLoader", "12");
  const clipId = findNodeIdByClass(graph, "CLIPLoader", "6");

  const vaeNodes = Object.values(graph).filter(
    (n) => n?.class_type === "VAELoader"
  );
  const videoVae = vaeNodes.find((n) =>
    String(n.inputs?.vae_name ?? "").includes("video")
  );
  const audioVae = vaeNodes.find((n) =>
    String(n.inputs?.vae_name ?? "").includes("audio")
  );

  return {
    isCustom: hasCustomWorkflow(),
    nodeCount: Object.keys(graph).length,
    directorNodeId: directorId,
    videoCombineNodeId: combineId,
    faceRefineNodeId: faceRefineId,
    refineNodeId: refineId,
    selfLiftNodeId: selfLiftId,
    unetName: unetId ? String(graph[unetId]?.inputs?.unet_name ?? "") : undefined,
    clipName: clipId ? String(graph[clipId]?.inputs?.clip_name ?? "") : undefined,
    videoVaeName: videoVae
      ? String(videoVae.inputs?.vae_name ?? "")
      : undefined,
    audioVaeName: audioVae
      ? String(audioVae.inputs?.vae_name ?? "")
      : undefined,
    latentUpscalerName: refineId
      ? String(graph[refineId]?.inputs?.latent_upscale_model ?? "")
      : undefined,
  };
}
