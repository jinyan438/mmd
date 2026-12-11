export type MediaKind = "image" | "video" | "audio";

export type AssetLibraryCategory = MediaKind | "prompt";

export type TaskMode =
  | "auto"
  | "t2v"
  | "i2v"
  | "fl2v"
  | "flr2v"
  | "r2v"
  | "v2v"
  | "rv2v";

export type ResolvedTaskMode = Exclude<TaskMode, "auto">;

export type AspectRatio = "16:9" | "9:16" | "1:1" | "custom";

export interface AssetRecord {
  id: string;
  sha256: string;
  kind: MediaKind;
  name: string;
  filename: string;
  mimeType: string;
  size: number;
  url: string;
  width?: number;
  height?: number;
  durationSec?: number;
  createdAt: number;
  /** Optional folder id for organizing assets inside the library. */
  folderId?: string | null;
  /** Optional prompt bound to this asset, auto-prepended when connected to a director node. */
  boundPrompt?: string;
  /** Present when imported directly from ComfyUI input/ directory. */
  comfyRelPath?: string;
}

export interface PromptAssetRecord {
  id: string;
  name: string;
  content: string;
  folderId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AssetFolderRecord {
  id: string;
  category: AssetLibraryCategory;
  name: string;
  parentId?: string | null;
  createdAt: number;
}

export interface ComfyMediaItem {
  name: string;
  fileName: string;
  relPath: string;
  subfolder: string;
  type: "input";
  modified: number;
  width: number;
  height: number;
  mediaKind: MediaKind;
}

export interface FaceRefineParams {
  enabled: boolean;
  denoise: number;
  confidence: number;
  pasteRegion: "face_only" | "face_and_hair" | "full_bbox";
  steps: number;
}

export interface RefineParams {
  enabled: boolean;
  mode: "upscale" | "refine" | "latent_upscale";
  upscaleMethod: "h3_latent" | "lanczos" | "nvidia_rtx_vsr";
  latentUpscaleModel: string;
  megapixels: number;
  sigmas: string;
  sampler: string;
  passes: number;
  seedMode: "inherit" | "offset";
  skipFl2v: boolean;
  enableLatentChunking: boolean;
  enableTiling: boolean;
  tileCount: number;
  tileOverlap: number;
}

export interface SelfLiftParams {
  enabled: boolean;
  lowresScale: number;
  highresSteps: number;
  enableLatentChunking: boolean;
  enableTiling: boolean;
}

export type BaseResolution = "480p" | "768p" | "1.5mp" | "2.0mp";

export interface SparseAttentionParams {
  enabled: boolean;
  tau: number;
  startPercent: number;
}

export interface DirectorParams {
  ratio: AspectRatio;
  baseResolution?: BaseResolution;
  width: number;
  height: number;
  refMaxSize: number;
  durationSec: number;
  frameRate: number;
  steps: number;
  cfg: number;
  seed: number;
  sampler: string;
  scheduler: string;
  shiftVideo: number;
  shiftAudio: number;
  clearVramBetweenSegments: boolean;
  clearVramBeforeFaceRefine: boolean;
  faceRefine: FaceRefineParams;
  refine: RefineParams;
  selfLift: SelfLiftParams;
  sparseAttention?: SparseAttentionParams;
}

export interface MediaSourceDescriptor {
  assetId?: string;
  comfyRelPath?: string;
  url?: string;
  framePosition?: "first" | "last";
  kind: MediaKind;
  name?: string;
}

export interface GenerateJobPayload {
  nodeId: string;
  projectId?: string;
  taskMode: ResolvedTaskMode;
  prompt: string;
  negativePrompt?: string;
  params: DirectorParams;
  startFrame?: MediaSourceDescriptor;
  endFrame?: MediaSourceDescriptor;
  sourceVideo?: MediaSourceDescriptor;
  refImages: MediaSourceDescriptor[];
  refVideos: MediaSourceDescriptor[];
  refAudios: MediaSourceDescriptor[];
}

export type JobStatus =
  | "uploading"
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface GenerationJob {
  id: string;
  nodeId: string;
  promptId?: string;
  status: JobStatus;
  stage: string;
  progress: number;
  step: number;
  maxStep: number;
  taskType: ResolvedTaskMode;
  seed: number;
  durationSec: number;
  frameCount: number;
  width: number;
  height: number;
  outputUrl?: string;
  outputAssetId?: string;
  comfyViewParams?: {
    filename: string;
    subfolder: string;
    type: string;
  };
  error?: string;
  startedAt?: number;
  elapsedSec?: number;
  createdAt: number;
  updatedAt: number;
}

export interface TakeRecord {
  id: string;
  jobId: string;
  outputAssetId?: string;
  url: string;
  comfyUrl?: string;
  taskType: ResolvedTaskMode;
  seed: number;
  durationSec: number;
  elapsedSec?: number;
  frameCount: number;
  width: number;
  height: number;
  prompt: string;
  createdAt: number;
}

export interface ComfyStatus {
  connected: boolean;
  comfyUrl: string;
  directorNodeAvailable: boolean;
  gpuName?: string;
  vramTotalBytes?: number;
  vramFreeBytes?: number;
  queueRunning: number;
  queuePending: number;
  error?: string;
}

export interface LlmSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  enableVision: boolean;
  temperature?: number;
}

export interface AppSettings {
  comfyUrl: string;
  llm: LlmSettings;
}

export interface PromptGenImageInput {
  role: "startFrame" | "endFrame" | "refImage";
  tag: string;
  name: string;
  assetId?: string;
  comfyRelPath?: string;
  url?: string;
  boundPrompt?: string;
}

export interface PromptGenMediaInput {
  role: "refVideo" | "refAudio" | "sourceVideo";
  tag: string;
  name: string;
  boundPrompt?: string;
}

export interface GenerateH3PromptPayload {
  taskMode: ResolvedTaskMode;
  durationSec: number;
  ratio: string;
  idea: string;
  existingPrompt?: string;
  images: PromptGenImageInput[];
  videos: PromptGenMediaInput[];
  audios: PromptGenMediaInput[];
}

export interface GenerateH3PromptResult {
  prompt: string;
  usedVision: boolean;
  visionImageCount: number;
  skillMode: "base" | "ref";
  model: string;
}

export interface LlmSkillStatus {
  available: boolean;
  skillDir: string;
  loadedFiles: string[];
}

export interface WorkflowSummary {
  isCustom: boolean;
  nodeCount: number;
  directorNodeId: string | null;
  videoCombineNodeId: string | null;
  faceRefineNodeId: string | null;
  refineNodeId: string | null;
  selfLiftNodeId: string | null;
  unetName?: string;
  clipName?: string;
  videoVaeName?: string;
  audioVaeName?: string;
  latentUpscalerName?: string;
}

export interface CanvasProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  nodeCount: number;
}

export interface CanvasProject {
  id: string;
  name: string;
  nodes: unknown[];
  edges: unknown[];
  viewport: { x: number; y: number; zoom: number };
  updatedAt: number;
}
