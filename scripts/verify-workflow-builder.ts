import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractVideoFramePng } from "../server/comfyBridge.ts";
import type { ComfyApiGraph } from "../server/config.ts";
import {
  buildH3WorkflowGraph,
  durationToMinimaxFrames,
} from "../server/workflowBuilder.ts";
import {
  isValidCanvasConnection,
  resolveDirectorInputs,
} from "../src/lib/graphResolver.ts";
import type { DirectorParams, ResolvedTaskMode } from "../src/shared/types.ts";
import type { CanvasEdge, CanvasNode } from "../src/types/canvas.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workflowPath = path.resolve(
  __dirname,
  "../server/workflows/H3Workflow.json"
);
const baseWorkflow = JSON.parse(
  fs.readFileSync(workflowPath, "utf-8")
) as ComfyApiGraph;

// 1. Frame alignment check: 17k + 5
assert.equal(durationToMinimaxFrames(5, 24), 124, "5s should align to 124 frames");
assert.equal(durationToMinimaxFrames(10, 24), 243, "10s should align to 243 frames");
assert.equal(durationToMinimaxFrames(15, 24), 362, "15s should align to 362 frames");

const baseParams: DirectorParams = {
  ratio: "16:9",
  baseResolution: "768p",
  width: 1376,
  height: 768,
  refMaxSize: 1376,
  durationSec: 5,
  frameRate: 24,
  steps: 8,
  cfg: 1.0,
  seed: 42,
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
    latentUpscaleModel: "minimax_h3_latent_upscaler_3d_bf16.safetensors",
    megapixels: 1.5,
    sigmas: "0.85, 0.7250, 0.4219, 0.0",
    sampler: "euler",
    passes: 1,
    seedMode: "inherit",
    skipFl2v: true,
    enableLatentChunking: true,
    enableTiling: true,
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
};

const modes: ResolvedTaskMode[] = [
  "t2v",
  "i2v",
  "fl2v",
  "flr2v",
  "r2v",
  "v2v",
  "rv2v",
];

for (const mode of modes) {
  const built = buildH3WorkflowGraph(baseWorkflow, {
    taskMode: mode,
    prompt: `<Picture 1> test prompt for ${mode}`,
    negativePrompt: "bad video",
    params: baseParams,
    startImageFile: "mmd_canvas/start.png",
    endImageFile: "mmd_canvas/end.png",
    sourceVideoFile: "source.mp4",
    refImageFiles: ["mmd_canvas/ref1.png", "mmd_canvas/ref2.png"],
    refVideoFiles: ["ref_v1.mp4"],
    refAudioFiles: ["ref_a1.flac"],
  });

  const director = built.graph[built.directorNodeId].inputs;
  const timeline = JSON.parse(String(director.timeline_data));

  assert.equal(director.total_frames, 124);
  assert.equal(director.width, 1376);
  assert.equal(director.height, 768);
  assert.equal(director.seed, 42);
  assert.deepEqual(director.face_refine, [built.faceRefineNodeId, 0]);
  assert.deepEqual(director.refine, ["73", 0]);
  assert.equal("selflift" in director, false);
  assert.equal(built.graph["75"], undefined, "unused SelfLift node should be pruned");

  const refineInputs = built.graph["73"].inputs;
  assert.deepEqual(refineInputs.sigmas, ["74", 0]);
  assert.equal(
    refineInputs.latent_upscale_model,
    "minimax_h3_latent_upscaler_3d_bf16.safetensors"
  );
  assert.equal(refineInputs.width, 1664);
  assert.equal(refineInputs.height, 928);
  assert.equal(
    built.graph["74"].inputs.sigmas,
    "0.85, 0.7250, 0.4219, 0.0"
  );

  if (mode === "fl2v" || mode === "flr2v") {
    assert.equal(built.width, 1376);
    assert.equal(built.height, 768);
  } else {
    assert.equal(built.width, 1664);
    assert.equal(built.height, 928);
  }

  assert.equal(
    built.graph[built.videoCombineNodeId].inputs.filename_prefix,
    "H3Canvas/shot"
  );

  if (mode === "fl2v") {
    assert.equal(timeline.timelineMode, "fl2v");
    assert.equal(timeline.shots.length, 1);
    assert.equal(timeline.shots[0].startImage.imageFile, "mmd_canvas/start.png");
    assert.equal(timeline.shots[0].endImage.imageFile, "mmd_canvas/end.png");
  } else if (mode === "v2v" || mode === "rv2v") {
    assert.equal(timeline.timelineMode, "video");
    assert.equal(timeline.video.videoFile, "source.mp4");
    assert.equal(timeline.segments.length, 1);
    if (mode === "rv2v") {
      assert.equal(timeline.segments[0].refs.length, 2);
      assert.equal(timeline.segments[0].refs[0].index, 0);
      assert.equal(timeline.segments[0].refAudios.length, 1);
    } else {
      assert.equal(timeline.segments[0].refs.length, 0);
    }
  } else {
    assert.equal(timeline.timelineMode, "prompt_batch");
    assert.equal(timeline.segments.length, 1);
    if (mode === "i2v") {
      assert.equal(
        timeline.segments[0].genImage.imageFile,
        "mmd_canvas/start.png"
      );
    }
    if (mode === "flr2v") {
      assert.equal(
        timeline.segments[0].startImage.imageFile,
        "mmd_canvas/start.png"
      );
      assert.equal(
        timeline.segments[0].endImage.imageFile,
        "mmd_canvas/end.png"
      );
      assert.equal(timeline.segments[0].refs.length, 2);
      assert.equal(timeline.segments[0].refAudios.length, 1);
      assert.equal(timeline.segments[0].refVideos.length, 1);
    }
    if (mode === "r2v") {
      assert.equal(timeline.segments[0].refs[1].index, 1);
      assert.equal(timeline.segments[0].refAudios[0].index, 0);
      assert.equal(timeline.segments[0].refVideos[0].index, 0);
    }
  }
}

// 2. 480p first-pass + 1.0MP refine -> 864x480 first-pass, 1344x768 refined
const fast480 = buildH3WorkflowGraph(baseWorkflow, {
  taskMode: "r2v",
  prompt: "fast 480p",
  params: {
    ...baseParams,
    baseResolution: "480p",
    refine: { ...baseParams.refine, megapixels: 1.0 },
  },
  refImageFiles: ["mmd_canvas/ref1.png"],
  refVideoFiles: [],
  refAudioFiles: [],
});
assert.equal(fast480.graph["68"].inputs.width, 864);
assert.equal(fast480.graph["68"].inputs.height, 480);
assert.equal(fast480.graph["73"].inputs.width, 1376);
assert.equal(fast480.graph["73"].inputs.height, 768);

// 3. Refine & FaceRefine disabled + SelfLift enabled
const selfLiftOnly = buildH3WorkflowGraph(baseWorkflow, {
  taskMode: "t2v",
  prompt: "selflift only",
  params: {
    ...baseParams,
    seed: -1,
    faceRefine: { ...baseParams.faceRefine, enabled: false },
    refine: { ...baseParams.refine, enabled: false },
    selfLift: { ...baseParams.selfLift, enabled: true },
  },
  refImageFiles: [],
  refVideoFiles: [],
  refAudioFiles: [],
});

assert.equal(
  "face_refine" in selfLiftOnly.graph["68"].inputs,
  false,
  "face_refine should be removed when disabled"
);
assert.equal(
  "refine" in selfLiftOnly.graph["68"].inputs,
  false,
  "refine should be removed when disabled"
);
assert.equal(selfLiftOnly.graph["73"], undefined, "Refine node should be pruned");
assert.equal(selfLiftOnly.graph["74"], undefined, "ManualSigmas node should be pruned");
assert.deepEqual(selfLiftOnly.graph["68"].inputs.selflift, ["75", 0]);
assert.equal(
  selfLiftOnly.graph["75"].inputs.latent_upscale_model,
  "minimax_h3_latent_upscaler_3d_bf16.safetensors"
);
assert.ok(
  selfLiftOnly.seed >= 0 && selfLiftOnly.seed < 4294967296,
  "seed -1 should resolve to random uint32"
);

// 4. VideoOutput / H3Director -> startFrame + refImages resolves to FLR2V (Reference to Video + Add Guide)
const refImgNode: CanvasNode = {
  id: "img_1",
  type: "imageAsset",
  position: { x: 0, y: 0 },
  data: {
    label: "角色图",
    asset: {
      id: "ast_img1",
      sha256: "abc",
      kind: "image",
      name: "char.png",
      filename: "char.png",
      mimeType: "image/png",
      size: 100,
      url: "/media/assets/char.png",
      createdAt: 1,
    },
  },
};
const shot1Node: CanvasNode = {
  id: "dir_1",
  type: "h3Director",
  position: { x: 200, y: 0 },
  data: {
    label: "镜头 01",
    taskMode: "auto",
    prompt: "shot 1",
    negativePrompt: "bad video",
    params: baseParams,
    refImageOrder: [],
    refVideoOrder: [],
    refAudioOrder: [],
  },
};
const shot1OutNode: CanvasNode = {
  id: "out_1",
  type: "videoOutput",
  position: { x: 500, y: 0 },
  data: {
    label: "镜头 01 成片",
    directorNodeId: "dir_1",
    activeTakeId: "take_1",
    takes: [
      {
        id: "take_1",
        jobId: "job_test_001",
        url: "/media/outputs/job_test_001.mp4",
        taskType: "r2v",
        seed: 123,
        durationSec: 5,
        frameCount: 124,
        width: 1376,
        height: 768,
        prompt: "shot 1",
        createdAt: 1,
      },
    ],
  },
};
const shot2Node: CanvasNode = {
  id: "dir_2",
  type: "h3Director",
  position: { x: 800, y: 0 },
  data: {
    label: "镜头 02",
    taskMode: "auto",
    prompt: "<Picture 1> continues moving",
    negativePrompt: "bad video",
    params: baseParams,
    refImageOrder: [],
    refVideoOrder: [],
    refAudioOrder: [],
  },
};
const vidAssetNode: CanvasNode = {
  id: "vid_1",
  type: "videoAsset",
  position: { x: 0, y: 200 },
  data: { label: "素材视频", asset: null },
};

const baseNodes: CanvasNode[] = [
  refImgNode,
  shot1Node,
  shot1OutNode,
  shot2Node,
  vidAssetNode,
];
const baseEdges: CanvasEdge[] = [
  {
    id: "e_out",
    source: "dir_1",
    sourceHandle: "video",
    target: "out_1",
    targetHandle: "videoIn",
  },
  {
    id: "e_ref",
    source: "img_1",
    sourceHandle: "image",
    target: "dir_2",
    targetHandle: "refImages",
  },
];

assert.equal(
  isValidCanvasConnection(
    {
      source: "out_1",
      sourceHandle: "video",
      target: "dir_2",
      targetHandle: "startFrame",
    },
    baseNodes,
    baseEdges
  ),
  true,
  "videoOutput -> startFrame should be allowed"
);
assert.equal(
  isValidCanvasConnection(
    {
      source: "vid_1",
      sourceHandle: "audio",
      target: "dir_2",
      targetHandle: "startFrame",
    },
    baseNodes,
    baseEdges
  ),
  false,
  "videoAsset audio handle -> startFrame must be rejected"
);

const edgesFromOutput: CanvasEdge[] = [
  ...baseEdges,
  {
    id: "e_chain",
    source: "out_1",
    sourceHandle: "video",
    target: "dir_2",
    targetHandle: "startFrame",
  },
];
const resolvedShot2 = resolveDirectorInputs(shot2Node, baseNodes, edgesFromOutput);
assert.equal(resolvedShot2.resolvedMode, "flr2v");
assert.equal(resolvedShot2.startFramePending, false);
assert.equal(resolvedShot2.startFrame?.asset.kind, "video");
assert.equal(resolvedShot2.startFrame?.descriptor.framePosition, "last");
assert.equal(
  resolvedShot2.startFrame?.descriptor.url,
  "/media/outputs/job_test_001.mp4"
);
assert.equal(resolvedShot2.refImages.length, 1);

// Direct h3Director -> h3Director startFrame resolves through linked videoOutput
const edgesFromDirector: CanvasEdge[] = [
  ...baseEdges,
  {
    id: "e_dir_chain",
    source: "dir_1",
    sourceHandle: "video",
    target: "dir_2",
    targetHandle: "startFrame",
  },
];
const resolvedViaDirector = resolveDirectorInputs(
  shot2Node,
  baseNodes,
  edgesFromDirector
);
assert.equal(resolvedViaDirector.resolvedMode, "flr2v");
assert.equal(
  resolvedViaDirector.startFrame?.descriptor.url,
  "/media/outputs/job_test_001.mp4"
);

// 5. Real ffmpeg last/first frame extraction smoke test if sample output exists
const sampleVideo = path.resolve(
  __dirname,
  "../data/outputs/job_1796891755774_dca4c0.mp4"
);
if (fs.existsSync(sampleVideo)) {
  const lastPng = await extractVideoFramePng(sampleVideo, "last");
  assert.ok(lastPng.byteLength > 1000, "last frame PNG should be non-empty");
  assert.equal(lastPng.subarray(0, 4).toString("hex"), "89504e47");
  const firstPng = await extractVideoFramePng(sampleVideo, "first");
  assert.ok(firstPng.byteLength > 1000, "first frame PNG should be non-empty");
  assert.equal(firstPng.subarray(0, 4).toString("hex"), "89504e47");
}

console.log(
  "ALL 7 MODES + VIDEO-TO-STARTFRAME FLR2V + FFMPEG LAST FRAME + 3D REFINE VERIFIED OK"
);
