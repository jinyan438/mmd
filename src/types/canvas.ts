import type { Edge, Node } from "@xyflow/react";
import type {
  AssetRecord,
  DirectorParams,
  TakeRecord,
  TaskMode,
} from "../shared/types";

export interface ImageAssetNodeData extends Record<string, unknown> {
  label: string;
  asset: AssetRecord | null;
  boundPrompt?: string;
}

export interface VideoAssetNodeData extends Record<string, unknown> {
  label: string;
  asset: AssetRecord | null;
  boundPrompt?: string;
}

export interface AudioAssetNodeData extends Record<string, unknown> {
  label: string;
  asset: AssetRecord | null;
  boundPrompt?: string;
}

export interface PromptNoteNodeData extends Record<string, unknown> {
  label: string;
  text: string;
}

export interface IdeaPromptNodeData extends Record<string, unknown> {
  label: string;
  text: string;
}

export interface DirectorNodeData extends Record<string, unknown> {
  label: string;
  taskMode: TaskMode;
  prompt: string;
  negativePrompt: string;
  params: DirectorParams;
  refImageOrder: string[];
  refVideoOrder: string[];
  refAudioOrder: string[];
  takes?: TakeRecord[];
  activeTakeId?: string | null;
}

export interface VideoOutputNodeData extends Record<string, unknown> {
  label: string;
  directorNodeId: string;
  takes: TakeRecord[];
  activeTakeId: string | null;
}

export type CanvasNode =
  | Node<ImageAssetNodeData, "imageAsset">
  | Node<VideoAssetNodeData, "videoAsset">
  | Node<AudioAssetNodeData, "audioAsset">
  | Node<PromptNoteNodeData, "promptNote">
  | Node<IdeaPromptNodeData, "ideaPrompt">
  | Node<DirectorNodeData, "h3Director">
  | Node<VideoOutputNodeData, "videoOutput">;

export type CanvasEdge = Edge;

export const DEFAULT_DIRECTOR_PARAMS: DirectorParams = {
  ratio: "16:9",
  baseResolution: "768p",
  width: 1376,
  height: 768,
  refMaxSize: 1376,
  durationSec: 5,
  frameRate: 24,
  steps: 8,
  cfg: 1.0,
  seed: -1,
  sampler: "euler",
  scheduler: "simple",
  shiftVideo: 12.0,
  shiftAudio: 3.0,
  clearVramBetweenSegments: false,
  clearVramBeforeFaceRefine: false,
  faceRefine: {
    enabled: true,
    denoise: 0.4,
    confidence: 0.35,
    pasteRegion: "face_only",
    steps: 8,
  },
  refine: {
    enabled: true,
    mode: "upscale",
    upscaleMethod: "h3_latent",
    latentUpscaleModel: "minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors",
    megapixels: 1.5,
    sigmas: "0.65, 0.45, 0.22, 0.0",
    sampler: "euler",
    passes: 1,
    seedMode: "inherit",
    skipFl2v: true,
    enableLatentChunking: true,
    enableTiling: false,
    tileCount: 2,
    tileOverlap: 128,
  },
  selfLift: {
    enabled: false,
    lowresScale: 0.5,
    highresSteps: 2,
    enableLatentChunking: true,
    enableTiling: false,
  },
  sparseAttention: {
    enabled: true,
    tau: 1.3,
    startPercent: 0.2,
  },
};
