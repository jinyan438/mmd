import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ComfyApiGraph } from "../server/config.ts";
import {
  buildH3WorkflowGraph,
  durationToMinimaxFrames,
} from "../server/workflowBuilder.ts";
import type { DirectorParams, ResolvedTaskMode } from "../src/shared/types.ts";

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

console.log("ALL 7 MODES + 3D REFINE + SELFLIFT + 480P/768P VERIFIED OK");
