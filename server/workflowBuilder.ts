import { findNodeIdByClass, type ComfyApiGraph } from "./config.ts";
import type {
  AspectRatio,
  DirectorParams,
  ResolvedTaskMode,
} from "../src/shared/types.ts";

export const TASK_LABELS: Record<ResolvedTaskMode, string> = {
  t2v: "t2v — 文生视频(Text to Video)",
  i2v: "i2v — 图生视频(Image to Video)",
  fl2v: "fl2v — 首尾帧生视频(First-Last Frame)",
  flr2v: "flr2v — 首尾帧+多参生视频(First-Last + References)",
  r2v: "r2v — 参考主体生视频(Reference to Video)",
  v2v: "v2v — 视频转视频(Video to Video)",
  rv2v: "rv2v — 参考素材改视频(Reference Video Edit)",
};

export const RATIO_PRESETS: Record<Exclude<AspectRatio, "custom">, [number, number]> = {
  "16:9": [1376, 768],
  "9:16": [768, 1376],
  "1:1": [1024, 1024],
};

export const RATIO_PRESETS_480P: Record<Exclude<AspectRatio, "custom">, [number, number]> = {
  "16:9": [864, 480],
  "9:16": [480, 864],
  "1:1": [640, 640],
};

export const RATIO_PRESETS_1_5MP: Record<Exclude<AspectRatio, "custom">, [number, number]> = {
  "16:9": [1664, 928],
  "9:16": [928, 1664],
  "1:1": [1248, 1248],
};

export const RATIO_PRESETS_2_0MP: Record<Exclude<AspectRatio, "custom">, [number, number]> = {
  "16:9": [1920, 1088],
  "9:16": [1088, 1920],
  "1:1": [1440, 1440],
};

/**
 * Official MiniMax H3 frame alignment from fl2v_timeline.py:
 * max(5, round(seconds * fps)) snapped up to 17k + 5.
 */
export function durationToMinimaxFrames(seconds: number, fps = 24): number {
  const a = Math.max(0.1, Number.isFinite(seconds) ? seconds : 5);
  const rate = Math.max(1, Number.isFinite(fps) ? fps : 24);
  const n = Math.max(5, Math.round(a * rate));
  const rem = (5 - (n % 17)) % 17;
  return n + rem;
}

export function snapMultiple32(value: number, fallback = 768): number {
  const v = Number.isFinite(value) && value >= 64 ? value : fallback;
  return Math.max(64, Math.round(v / 32) * 32);
}

export function resolveCanvasDimensions(params: DirectorParams): [number, number] {
  if (params.ratio !== "custom") {
    const presets =
      params.baseResolution === "480p"
        ? RATIO_PRESETS_480P
        : params.baseResolution === "1.5mp"
          ? RATIO_PRESETS_1_5MP
          : params.baseResolution === "2.0mp"
            ? RATIO_PRESETS_2_0MP
            : RATIO_PRESETS;
    if (presets[params.ratio]) {
      return presets[params.ratio];
    }
  }
  return [snapMultiple32(params.width, 1376), snapMultiple32(params.height, 768)];
}

export function canvasFromMegapixels(
  srcWidth: number,
  srcHeight: number,
  megapixels: number
): [number, number] {
  const mp = Math.min(16, Math.max(0.1, Number.isFinite(megapixels) ? megapixels : 1.5));
  const total = mp * 1024 * 1024;
  const aspect = Math.max(1, srcWidth) / Math.max(1, srcHeight);
  const height = Math.sqrt(total / aspect);
  const width = aspect * height;
  const w = Math.max(64, Math.round(width / 32) * 32);
  const h = Math.max(64, Math.round(height / 32) * 32);
  return [w, h];
}

export interface UploadedRefsPayload {
  taskMode: ResolvedTaskMode;
  prompt: string;
  negativePrompt?: string;
  params: DirectorParams;
  startImageFile?: string;
  endImageFile?: string;
  sourceVideoFile?: string;
  refImageFiles: string[];
  refVideoFiles: string[];
  refAudioFiles: string[];
  outputPrefix?: string;
}

export interface BuiltWorkflowResult {
  graph: ComfyApiGraph;
  directorNodeId: string;
  videoCombineNodeId: string;
  faceRefineNodeId: string | null;
  refineNodeId: string | null;
  selfLiftNodeId: string | null;
  frameCount: number;
  width: number;
  height: number;
  seed: number;
}

function makeImageRef(imageFile: string) {
  return { imageFile, imageB64: "" };
}

function splitSubfolder(relPath: string): { fileName: string; subfolder: string } {
  const normalized = relPath.replaceAll("\\", "/").replace(/^\/+/, "");
  const idx = normalized.lastIndexOf("/");
  if (idx === -1) {
    return { fileName: normalized, subfolder: "" };
  }
  return {
    subfolder: normalized.slice(0, idx),
    fileName: normalized.slice(idx + 1),
  };
}

export function buildH3WorkflowGraph(
  baseWorkflow: ComfyApiGraph,
  payload: UploadedRefsPayload
): BuiltWorkflowResult {
  const graph = JSON.parse(JSON.stringify(baseWorkflow)) as ComfyApiGraph;
  const directorNodeId = findNodeIdByClass(graph, "ComfyMiniMaxH3Director", "68");
  const videoCombineNodeId = findNodeIdByClass(graph, "VHS_VideoCombine", "38");
  const faceRefineNodeId = findNodeIdByClass(
    graph,
    "MiniMaxH3DirectorFaceRefine",
    "72"
  );

  if (!directorNodeId) {
    throw new Error("Workflow 缺少 ComfyMiniMaxH3Director 节点");
  }
  if (!videoCombineNodeId) {
    throw new Error("Workflow 缺少 VHS_VideoCombine 节点");
  }

  const { params, taskMode } = payload;
  const fps = Math.max(1, Number(params.frameRate) || 24);
  const frameCount = durationToMinimaxFrames(params.durationSec, fps);
  const [width, height] = resolveCanvasDimensions(params);
  const refMaxSize = Math.max(width, height, Number(params.refMaxSize) || 0);
  const seed =
    params.seed === -1 || !Number.isFinite(params.seed) || params.seed < 0
      ? Math.floor(Math.random() * 4294967296)
      : Math.floor(params.seed);

  const refs = payload.refImageFiles.slice(0, 9).map((imageFile, index) => ({
    index,
    imageFile,
    imageB64: "",
  }));

  const refAudios = payload.refAudioFiles.slice(0, 3).map((audioFile, index) => {
    const { fileName } = splitSubfolder(audioFile);
    return {
      index,
      audioFile,
      fileName,
      subfolder: "",
    };
  });

  const refVideos = payload.refVideoFiles.slice(0, 3).map((videoFile, index) => {
    const { fileName } = splitSubfolder(videoFile);
    return {
      index,
      videoFile,
      fileName,
      subfolder: "",
      type: "input",
    };
  });

  const prompt = (payload.prompt || "").trim() || "A cinematic scene with natural motion.";
  const negativePrompt = (payload.negativePrompt || "").trim() || "bad video";

  let timeline: Record<string, unknown>;

  if (taskMode === "fl2v") {
    timeline = {
      version: 4,
      timelineMode: "fl2v",
      editMode: "segment",
      frameRate: fps,
      totalFrames: frameCount,
      width,
      height,
      refMaxSize,
      global: {
        taskType: taskMode,
        commonEnabled: false,
        prompt: "",
        refs: [],
        refAudios: [],
        refVideos: [],
      },
      output: {
        mode: "fixed",
        aspectRatio: params.ratio === "custom" ? "custom" : params.ratio,
        width,
        height,
        longEdge: Math.max(width, height),
        megapixels: 1,
        multiple: 32,
        maxExportFrames: frameCount,
        exportMode: "all",
        audioMode: "generate",
        exportSourceImages: false,
        exportPreFaceRefine: false,
        refImageSize: "match",
        continuityEnabled: false,
      },
      shots: [
        {
          id: "shot_1",
          startImage: payload.startImageFile
            ? makeImageRef(payload.startImageFile)
            : null,
          endImage: payload.endImageFile
            ? makeImageRef(payload.endImageFile)
            : null,
          durationSec: params.durationSec,
          prompt,
          negativePrompt,
          loras: [],
        },
      ],
    };
  } else if (taskMode === "v2v" || taskMode === "rv2v") {
    const sourceVideoRel = payload.sourceVideoFile || payload.refVideoFiles[0] || "";
    if (!sourceVideoRel) {
      throw new Error(`${taskMode} 模式需要连接源视频`);
    }
    const { fileName, subfolder } = splitSubfolder(sourceVideoRel);
    timeline = {
      version: 4,
      timelineMode: "video",
      editMode: "segment",
      frameRate: fps,
      totalFrames: frameCount,
      width,
      height,
      refMaxSize,
      video: {
        videoFile: sourceVideoRel,
        fileName,
        subfolder,
        type: "input",
        fps,
        totalFrames: frameCount,
      },
      global: {
        taskType: taskMode,
        commonEnabled: false,
        prompt: "",
        refs: [],
        refAudios: [],
        refVideos: [],
      },
      output: {
        mode: "fixed",
        aspectRatio: params.ratio === "custom" ? "custom" : params.ratio,
        width,
        height,
        longEdge: Math.max(width, height),
        megapixels: 1,
        multiple: 32,
        maxExportFrames: frameCount,
        exportMode: "all",
        audioMode: "generate",
        exportSourceImages: false,
        exportPreFaceRefine: false,
        refImageSize: "match",
        continuityEnabled: false,
      },
      segments: [
        {
          id: "shot_1",
          start: 0,
          length: frameCount,
          frameCount,
          taskType: taskMode,
          prompt,
          negativePrompt,
          loras: [],
          refs: taskMode === "rv2v" ? refs : [],
          refAudios: taskMode === "rv2v" ? refAudios : [],
          refVideos: [],
        },
      ],
    };
  } else {
    // t2v | i2v | flr2v | r2v -> prompt_batch
    const segment: Record<string, unknown> = {
      id: "shot_1",
      start: 0,
      length: frameCount,
      frameCount,
      durationSec: params.durationSec,
      taskType: taskMode,
      prompt,
      negativePrompt,
      loras: [],
      refs: taskMode === "r2v" || taskMode === "flr2v" ? refs : [],
      refAudios: taskMode === "r2v" || taskMode === "flr2v" ? refAudios : [],
      refVideos: taskMode === "r2v" || taskMode === "flr2v" ? refVideos : [],
    };
    if (taskMode === "i2v" && payload.startImageFile) {
      segment.genImage = makeImageRef(payload.startImageFile);
    }
    if (taskMode === "flr2v") {
      if (payload.startImageFile) {
        segment.startImage = makeImageRef(payload.startImageFile);
      }
      if (payload.endImageFile) {
        segment.endImage = makeImageRef(payload.endImageFile);
      }
    }

    timeline = {
      version: 4,
      timelineMode: "prompt_batch",
      editMode: "segment",
      frameRate: fps,
      totalFrames: frameCount,
      width,
      height,
      refMaxSize,
      global: {
        taskType: taskMode,
        commonEnabled: false,
        prompt: "",
        refs: [],
        refAudios: [],
        refVideos: [],
      },
      output: {
        mode: "fixed",
        aspectRatio: params.ratio === "custom" ? "custom" : params.ratio,
        width,
        height,
        longEdge: Math.max(width, height),
        megapixels: 1,
        multiple: 32,
        maxExportFrames: frameCount,
        exportMode: "all",
        audioMode: "generate",
        exportSourceImages: false,
        exportPreFaceRefine: false,
        refImageSize: "match",
        continuityEnabled: false,
      },
      segments: [segment],
    };
  }

  const directorInputs = graph[directorNodeId].inputs;
  directorInputs.task_type = TASK_LABELS[taskMode];
  directorInputs.global_prompt = "";
  directorInputs.cfg = Number(params.cfg ?? 1.0);
  directorInputs.seed = seed;
  directorInputs.frame_rate = fps;
  directorInputs.width = width;
  directorInputs.height = height;
  directorInputs.ref_max_size = refMaxSize;
  directorInputs.total_frames = frameCount;
  directorInputs.steps = Math.max(1, Math.round(Number(params.steps) || 8));
  directorInputs.sampler = params.sampler || "euler";
  directorInputs.scheduler = params.scheduler || "simple";
  directorInputs.shift_video = Number(params.shiftVideo ?? 12.0);
  directorInputs.shift_audio = Number(params.shiftAudio ?? 3.0);
  directorInputs.clear_vram_between_segments = Boolean(
    params.clearVramBetweenSegments
  );
  directorInputs.clear_vram_before_refine = false;
  directorInputs.clear_vram_before_face_refine = Boolean(
    params.clearVramBeforeFaceRefine
  );
  directorInputs.minimax_director_ui = "";
  directorInputs.timeline_data = JSON.stringify(timeline);

  if (params.faceRefine?.enabled && faceRefineNodeId && graph[faceRefineNodeId]) {
    directorInputs.face_refine = [faceRefineNodeId, 0];
    const frInputs = graph[faceRefineNodeId].inputs;
    frInputs.denoise = Number(params.faceRefine.denoise ?? 0.4);
    frInputs.confidence = Number(params.faceRefine.confidence ?? 0.35);
    frInputs.paste_region = params.faceRefine.pasteRegion || "face_only";
    frInputs.steps = Math.max(1, Math.round(Number(params.faceRefine.steps) || 8));
  } else {
    delete directorInputs.face_refine;
  }

  let refineNodeId = findNodeIdByClass(graph, "MiniMaxH3DirectorRefine", "73");
  let sigmasNodeId = findNodeIdByClass(graph, "ManualSigmas", "74");
  let finalWidth = width;
  let finalHeight = height;

  if (params.refine?.enabled) {
    if (!sigmasNodeId) {
      sigmasNodeId = "74";
      graph[sigmasNodeId] = {
        class_type: "ManualSigmas",
        inputs: { sigmas: "0.65, 0.45, 0.22, 0.0" },
      };
    }
    if (!refineNodeId) {
      refineNodeId = "73";
      graph[refineNodeId] = {
        class_type: "MiniMaxH3DirectorRefine",
        inputs: {},
      };
    }
    const r = params.refine;
    const [rw, rh] =
      r.mode === "refine"
        ? [width, height]
        : canvasFromMegapixels(width, height, r.megapixels ?? 1.5);
    const sigmasStr =
      (r.sigmas || "").trim() || "0.65, 0.45, 0.22, 0.0";
    graph[sigmasNodeId].inputs = { sigmas: sigmasStr };
    graph[refineNodeId].inputs = {
      mode: r.mode || "upscale",
      upscale_method: r.upscaleMethod || "h3_latent",
      latent_upscale_model:
        r.latentUpscaleModel ||
        "minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors",
      sampler: r.sampler || "euler",
      passes: Math.max(1, Math.round(Number(r.passes) || 1)),
      sigmas: [sigmasNodeId, 0],
      seed_mode: r.seedMode || "inherit",
      aspect_ratio: "跟随导演台",
      megapixels: Number(r.megapixels ?? 1.5),
      width: rw,
      height: rh,
      skip_fl2v: r.skipFl2v ?? true,
      confirm_first_pass: false,
      enable_latent_chunking: r.enableLatentChunking ?? true,
      enable_tiling: r.enableTiling ?? false,
      tile_count: Math.max(1, Math.round(Number(r.tileCount) || 2)),
      tile_overlap: Math.max(0, Math.round(Number(r.tileOverlap) ?? 128)),
      seed: 0,
    };
    directorInputs.refine = [refineNodeId, 0];

    const skippedForFl2v =
      (r.skipFl2v ?? true) && (taskMode === "fl2v" || taskMode === "flr2v");
    if (!skippedForFl2v && r.mode !== "refine") {
      finalWidth = rw;
      finalHeight = rh;
    }
  } else {
    delete directorInputs.refine;
    if (refineNodeId) delete graph[refineNodeId];
    if (sigmasNodeId) delete graph[sigmasNodeId];
    refineNodeId = null;
  }

  let selfLiftNodeId = findNodeIdByClass(
    graph,
    "MiniMaxH3DirectorSelfLift",
    "75"
  );
  if (params.selfLift?.enabled) {
    if (!selfLiftNodeId) {
      selfLiftNodeId = "75";
      graph[selfLiftNodeId] = {
        class_type: "MiniMaxH3DirectorSelfLift",
        inputs: {},
      };
    }
    const sl = params.selfLift;
    graph[selfLiftNodeId].inputs = {
      bd_grp_selflift_sample: "渐进采样",
      split_mode: "highres_steps",
      highres_steps: Math.max(1, Math.round(Number(sl.highresSteps) || 2)),
      transition_step: 6,
      lowres_scale: Number(sl.lowresScale ?? 0.5),
      sampler_mode: "euler",
      native_low_carry: true,
      bd_grp_selflift_lift: "提升 / 3D",
      latent_upscale_model:
        params.refine?.latentUpscaleModel ||
        "minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors",
      latent_upsample: "bilinear",
      rho: 0.0,
      w_min: 0.5,
      w_max: 1.0,
      enable_latent_chunking: sl.enableLatentChunking ?? true,
      bd_grp_selflift_tile: "高清分块",
      enable_tiling: sl.enableTiling ?? false,
      tile_count: 2,
      tile_overlap: 128,
    };
    directorInputs.selflift = [selfLiftNodeId, 0];
  } else {
    delete directorInputs.selflift;
    if (selfLiftNodeId) delete graph[selfLiftNodeId];
    selfLiftNodeId = null;
  }

  let sparseAttnNodeId = findNodeIdByClass(
    graph,
    "BlockSparseAttention",
    "76"
  );
  const sparseEnabled = params.sparseAttention?.enabled ?? true;
  if (sparseEnabled) {
    const sa = params.sparseAttention;
    const upstreamModel =
      sparseAttnNodeId && graph[sparseAttnNodeId]?.inputs?.model
        ? graph[sparseAttnNodeId].inputs.model
        : directorInputs.model;
    if (!sparseAttnNodeId) {
      sparseAttnNodeId = "76";
    }
    graph[sparseAttnNodeId] = {
      class_type: "BlockSparseAttention",
      inputs: {
        model: upstreamModel,
        selection: "sol-attn",
        "selection.tau": Number(sa?.tau ?? 1.3),
        start_percent: Number(sa?.startPercent ?? 0.2),
        end_percent: 1.0,
        dense_blocks: "",
        min_tokens: 12288,
        extra_tokens: 256,
        sink_conditioning: "exact_kv_and_rows",
        verbose: false,
      },
    };
    directorInputs.model = [sparseAttnNodeId, 0];
  } else if (sparseAttnNodeId && graph[sparseAttnNodeId]) {
    if (
      Array.isArray(directorInputs.model) &&
      directorInputs.model[0] === sparseAttnNodeId &&
      graph[sparseAttnNodeId].inputs?.model
    ) {
      directorInputs.model = graph[sparseAttnNodeId].inputs.model;
    }
    delete graph[sparseAttnNodeId];
  }

  const combineInputs = graph[videoCombineNodeId].inputs;
  combineInputs.filename_prefix = payload.outputPrefix || "H3Canvas/shot";
  combineInputs.frame_rate = [directorNodeId, 2];
  combineInputs.images = [directorNodeId, 0];
  combineInputs.audio = [directorNodeId, 1];

  return {
    graph,
    directorNodeId,
    videoCombineNodeId,
    faceRefineNodeId,
    refineNodeId,
    selfLiftNodeId,
    frameCount,
    width: finalWidth,
    height: finalHeight,
    seed,
  };
}
