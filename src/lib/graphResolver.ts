import type { Connection } from "@xyflow/react";
import type {
  AssetRecord,
  MediaSourceDescriptor,
  ResolvedTaskMode,
  TaskMode,
} from "../shared/types";
import type {
  AudioAssetNodeData,
  CanvasEdge,
  CanvasNode,
  DirectorNodeData,
  IdeaPromptNodeData,
  ImageAssetNodeData,
  PromptNoteNodeData,
  VideoAssetNodeData,
  VideoOutputNodeData,
} from "../types/canvas";

export interface WiredRefItem {
  edgeId: string;
  sourceNodeId: string;
  label: string;
  asset: AssetRecord;
  descriptor: MediaSourceDescriptor;
  boundPrompt?: string;
}

export interface BoundPromptEntry {
  edgeId: string;
  sourceNodeId: string;
  tag: string;
  prompt: string;
  formatted: string;
}

export interface ResolvedDirectorInputs {
  boundAssetPrompts: BoundPromptEntry[];
  upstreamPrompts: { nodeId: string; text: string }[];
  upstreamIdeas: { nodeId: string; text: string }[];
  combinedPrompt: string;
  isStructuredH3: boolean;
  startFrame: WiredRefItem | null;
  endFrame: WiredRefItem | null;
  startFramePending: boolean;
  endFramePending: boolean;
  refImages: WiredRefItem[];
  refVideos: WiredRefItem[];
  refAudios: WiredRefItem[];
  resolvedMode: ResolvedTaskMode;
}

export function isStructuredH3Prompt(text: string | undefined): boolean {
  const trimmed = (text || "").trim();
  if (!trimmed) return false;
  return /^(?:motion_transfer:|vfx_edit:|For the target video|How the reference pictures align|subject_definitions:|integrated_multimodal_description:)/i.test(
    trimmed
  );
}

/**
 * Composes the final prompt submitted to ComfyUI.
 * - For plain / non-H3 prompts: prepends bound asset prompts and upstream promptNote nodes.
 * - For structured H3 prompts (Ref2VA 6-section or Base 3-section):
 *   1. Keeps any LoRA trigger (`motion_transfer:` / `vfx_edit:`) or alignment sentence on line 1.
 *   2. Splices bound asset prompts (`<Picture N>是...` etc.) into `subject_definitions:`
 *      (or `integrated_multimodal_description:` in base modes).
 *   3. Splices upstream `promptNote` texts into the end of the visual description section
 *      (`detailed_description:` / `integrated_multimodal_description:`), right before
 *      `overall_soundscape:` / `non_diegetic_music:`.
 * - Note: `ideaPrompt` nodes are intentionally excluded and never enter video generation.
 */
export function composeDirectorPrompt(
  localPrompt: string,
  boundPromptBlock: string,
  upstreamPromptBlock: string
): string {
  const local = (localPrompt || "").trim();
  const bound = (boundPromptBlock || "").trim();
  const upstream = (upstreamPromptBlock || "").trim();

  if (!isStructuredH3Prompt(local)) {
    return [bound, upstream, local].filter(Boolean).join("\n\n");
  }

  let result = local;

  if (bound) {
    const subjectDefRe = /^(subject_definitions:)[ \t]*(.*)$/im;
    const integratedRe = /^(integrated_multimodal_description:)[ \t]*(.*)$/im;

    if (subjectDefRe.test(result)) {
      result = result.replace(subjectDefRe, (_m, header: string, rest: string) => {
        const inlineRest = rest.trim();
        return inlineRest
          ? `${header}\n${bound}\n${inlineRest}`
          : `${header}\n${bound}`;
      });
    } else if (integratedRe.test(result)) {
      result = result.replace(integratedRe, (_m, header: string, rest: string) => {
        const inlineRest = rest.trim();
        return inlineRest
          ? `${header}\n${bound}\n${inlineRest}`
          : `${header}\n${bound}`;
      });
    } else {
      // Preserve line-1 trigger / alignment sentence if present
      const firstBreak = result.indexOf("\n");
      if (firstBreak !== -1) {
        result = `${result.slice(0, firstBreak)}\n\n${bound}\n\n${result
          .slice(firstBreak + 1)
          .trimStart()}`;
      } else {
        result = `${result}\n\n${bound}`;
      }
    }
  }

  if (upstream) {
    const soundscapeRe = /\n*(?=^overall_soundscape:)/im;
    const musicRe = /\n*(?=^non_diegetic_music:)/im;

    if (soundscapeRe.test(result)) {
      result = result.replace(soundscapeRe, `\n\n${upstream}\n\n`);
    } else if (musicRe.test(result)) {
      result = result.replace(musicRe, `\n\n${upstream}\n\n`);
    } else {
      result = `${result}\n\n${upstream}`;
    }
  }

  return result.trim();
}

export type PortKind = "image" | "video" | "audio" | "prompt" | "idea";

export const PORT_COLORS: Record<PortKind, string> = {
  image: "#10b981", // Emerald
  video: "#8b5cf6", // Violet
  audio: "#f59e0b", // Amber
  prompt: "#38bdf8", // Sky
  idea: "#f472b6", // Pink
};

export function getHandlePortKind(
  nodeType: string | undefined,
  handleId: string | null | undefined,
  direction: "source" | "target"
): PortKind | null {
  if (direction === "source") {
    if (nodeType === "imageAsset") return "image";
    if (nodeType === "videoAsset") {
      return handleId === "audio" ? "audio" : "video";
    }
    if (nodeType === "videoOutput") return "video";
    if (nodeType === "audioAsset") return "audio";
    if (nodeType === "promptNote") return "prompt";
    if (nodeType === "ideaPrompt") return "idea";
    if (nodeType === "h3Director") return "video";
    return null;
  }

  if (nodeType === "h3Director") {
    if (handleId === "prompt") return "prompt";
    if (handleId === "idea") return "idea";
    if (
      handleId === "startFrame" ||
      handleId === "endFrame" ||
      handleId === "refImages"
    ) {
      return "image";
    }
    if (handleId === "refVideos") return "video";
    if (handleId === "refAudios") return "audio";
  }
  return null;
}

function createsCycle(
  edges: CanvasEdge[],
  source: string,
  target: string
): boolean {
  if (source === target) return true;
  const visited = new Set<string>();
  const stack = [target];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === source) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const edge of edges) {
      if (edge.source === curr) {
        stack.push(edge.target);
      }
    }
  }
  return false;
}

export function isValidCanvasConnection(
  conn: Connection,
  nodes: CanvasNode[],
  edges: CanvasEdge[]
): boolean {
  if (!conn.source || !conn.target) return false;
  if (createsCycle(edges, conn.source, conn.target)) return false;

  const sourceNode = nodes.find((n) => n.id === conn.source);
  const targetNode = nodes.find((n) => n.id === conn.target);
  if (!sourceNode || !targetNode) return false;

  const sourceKind = getHandlePortKind(
    sourceNode.type,
    conn.sourceHandle,
    "source"
  );
  const targetKind = getHandlePortKind(
    targetNode.type,
    conn.targetHandle,
    "target"
  );
  const isVideoToFrame =
    sourceKind === "video" &&
    targetNode.type === "h3Director" &&
    (conn.targetHandle === "startFrame" || conn.targetHandle === "endFrame");
  if (
    !sourceKind ||
    !targetKind ||
    (sourceKind !== targetKind && !isVideoToFrame)
  ) {
    return false;
  }

  // Prevent duplicate identical connection
  const dup = edges.some(
    (e) =>
      e.source === conn.source &&
      e.target === conn.target &&
      (e.sourceHandle || null) === (conn.sourceHandle || null) &&
      (e.targetHandle || null) === (conn.targetHandle || null)
  );
  if (dup) return false;

  const existingToTargetHandle = edges.filter(
    (e) =>
      e.target === conn.target &&
      (e.targetHandle || null) === (conn.targetHandle || null)
  );

  if (conn.targetHandle === "startFrame" || conn.targetHandle === "endFrame") {
    return existingToTargetHandle.length < 1;
  }
  if (conn.targetHandle === "refImages") {
    return existingToTargetHandle.length < 9;
  }
  if (
    conn.targetHandle === "refVideos" ||
    conn.targetHandle === "refAudios"
  ) {
    return existingToTargetHandle.length < 3;
  }

  return true;
}

function sortByOrder<T extends { sourceNodeId: string }>(
  items: T[],
  order: string[] | undefined
): T[] {
  if (!order?.length) return items;
  const pos = new Map<string, number>();
  order.forEach((id, idx) => pos.set(id, idx));
  return [...items].sort((a, b) => {
    const ia = pos.get(a.sourceNodeId) ?? Number.MAX_SAFE_INTEGER;
    const ib = pos.get(b.sourceNodeId) ?? Number.MAX_SAFE_INTEGER;
    return ia - ib;
  });
}

function assetToDescriptor(
  asset: AssetRecord,
  extra?: Partial<MediaSourceDescriptor>
): MediaSourceDescriptor {
  return {
    assetId: asset.id,
    comfyRelPath: asset.comfyRelPath,
    url: asset.url,
    kind: asset.kind,
    name: asset.name,
    ...extra,
  };
}

function extractNodeBoundPrompt(data: {
  boundPrompt?: string;
  asset?: AssetRecord | null;
}): string {
  if (typeof data.boundPrompt === "string") {
    return data.boundPrompt.trim();
  }
  return (data.asset?.boundPrompt || "").trim();
}

function extractVideoAssetFromNode(
  node: CanvasNode,
  nodes: CanvasNode[],
  edges: CanvasEdge[]
): {
  asset: AssetRecord | null;
  label: string;
  boundPrompt?: string;
} {
  if (node.type === "videoAsset") {
    const d = node.data as VideoAssetNodeData;
    return {
      asset: d.asset,
      label: d.label || d.asset?.name || "视频",
      boundPrompt: extractNodeBoundPrompt(d),
    };
  }
  if (node.type === "videoOutput") {
    const d = node.data as VideoOutputNodeData;
    const take =
      d.takes.find((t) => t.id === d.activeTakeId) ??
      d.takes[d.takes.length - 1];
    if (!take) return { asset: null, label: d.label || "成片" };
    return {
      label: d.label || "成片",
      asset: {
        id: take.outputAssetId || take.jobId,
        sha256: take.jobId,
        kind: "video",
        name: `${d.label || "成片"}.mp4`,
        filename: `${take.jobId}.mp4`,
        mimeType: "video/mp4",
        size: 0,
        url: take.url,
        width: take.width,
        height: take.height,
        durationSec: take.durationSec,
        createdAt: take.createdAt,
      },
    };
  }
  if (node.type === "h3Director") {
    const d = node.data as DirectorNodeData;
    const directTakes = d.takes || [];
    const directTake =
      directTakes.find((t) => t.id === d.activeTakeId) ??
      directTakes[directTakes.length - 1];
    if (directTake) {
      return {
        label: d.label || "镜头",
        asset: {
          id: directTake.outputAssetId || directTake.jobId,
          sha256: directTake.jobId,
          kind: "video",
          name: `${d.label || "镜头"}.mp4`,
          filename: `${directTake.jobId}.mp4`,
          mimeType: "video/mp4",
          size: 0,
          url: directTake.url,
          width: directTake.width,
          height: directTake.height,
          durationSec: directTake.durationSec,
          createdAt: directTake.createdAt,
        },
      };
    }
    const outEdge = edges.find(
      (e) =>
        e.source === node.id &&
        nodes.some((n) => n.id === e.target && n.type === "videoOutput")
    );
    const outNode =
      (outEdge ? nodes.find((n) => n.id === outEdge.target) : undefined) ??
      nodes.find(
        (n) =>
          n.type === "videoOutput" &&
          (n.data as VideoOutputNodeData).directorNodeId === node.id
      );
    if (!outNode) return { asset: null, label: d.label || "镜头" };
    return extractVideoAssetFromNode(outNode, nodes, edges);
  }
  return { asset: null, label: "" };
}

export function inferTaskMode(
  inputs: {
    startFrame: WiredRefItem | null;
    endFrame: WiredRefItem | null;
    startFramePending?: boolean;
    endFramePending?: boolean;
    refImages: WiredRefItem[];
    refVideos: WiredRefItem[];
    refAudios: WiredRefItem[];
  },
  manualMode: TaskMode
): ResolvedTaskMode {
  if (manualMode !== "auto") return manualMode;

  const hasStart = Boolean(inputs.startFrame || inputs.startFramePending);
  const hasEnd = Boolean(inputs.endFrame || inputs.endFramePending);
  const hasEndpoint = hasStart || hasEnd;
  const hasRefs =
    inputs.refImages.length > 0 ||
    inputs.refVideos.length > 0 ||
    inputs.refAudios.length > 0;

  if (hasEndpoint && hasRefs) return "flr2v";
  if ((hasStart && hasEnd) || hasEnd) return "fl2v";
  if (hasStart) return "i2v";
  if (hasRefs) return "r2v";
  return "t2v";
}

export function resolveDirectorInputs(
  directorNode: CanvasNode,
  nodes: CanvasNode[],
  edges: CanvasEdge[]
): ResolvedDirectorInputs {
  const data = directorNode.data as DirectorNodeData;
  const incoming = edges.filter((e) => e.target === directorNode.id);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const upstreamPrompts: { nodeId: string; text: string }[] = [];
  const upstreamIdeas: { nodeId: string; text: string }[] = [];
  let startFrame: WiredRefItem | null = null;
  let endFrame: WiredRefItem | null = null;
  let startFramePending = false;
  let endFramePending = false;
  const refImagesRaw: WiredRefItem[] = [];
  const refVideosRaw: WiredRefItem[] = [];
  const refAudiosRaw: WiredRefItem[] = [];

  for (const edge of incoming) {
    const src = nodeMap.get(edge.source);
    if (!src) continue;
    const h = edge.targetHandle;

    if (h === "prompt" && src.type === "promptNote") {
      const pd = src.data as PromptNoteNodeData;
      const text = (pd.text || "").trim();
      if (text) upstreamPrompts.push({ nodeId: src.id, text });
    } else if (h === "idea" && src.type === "ideaPrompt") {
      const idData = src.data as IdeaPromptNodeData;
      const text = (idData.text || "").trim();
      if (text) upstreamIdeas.push({ nodeId: src.id, text });
    } else if (
      (h === "startFrame" || h === "endFrame" || h === "refImages") &&
      src.type === "imageAsset"
    ) {
      const imgData = src.data as ImageAssetNodeData;
      if (!imgData.asset) continue;
      const item: WiredRefItem = {
        edgeId: edge.id,
        sourceNodeId: src.id,
        label: imgData.label || imgData.asset.name,
        asset: imgData.asset,
        descriptor: assetToDescriptor(imgData.asset),
        boundPrompt: extractNodeBoundPrompt(imgData),
      };
      if (h === "startFrame") startFrame = item;
      else if (h === "endFrame") endFrame = item;
      else refImagesRaw.push(item);
    } else if (
      (h === "startFrame" || h === "endFrame") &&
      edge.sourceHandle !== "audio" &&
      (src.type === "videoOutput" ||
        src.type === "videoAsset" ||
        src.type === "h3Director")
    ) {
      const { asset, label } = extractVideoAssetFromNode(src, nodes, edges);
      if (!asset) {
        if (h === "startFrame") startFramePending = true;
        else endFramePending = true;
        continue;
      }
      const item: WiredRefItem = {
        edgeId: edge.id,
        sourceNodeId: src.id,
        label,
        asset,
        descriptor: assetToDescriptor(asset, {
          kind: "video",
          framePosition: h === "endFrame" ? "first" : "last",
        }),
      };
      if (h === "startFrame") startFrame = item;
      else endFrame = item;
    } else if (
      h === "refVideos" &&
      edge.sourceHandle !== "audio" &&
      (src.type === "videoAsset" ||
        src.type === "videoOutput" ||
        src.type === "h3Director")
    ) {
      const { asset, label, boundPrompt } = extractVideoAssetFromNode(
        src,
        nodes,
        edges
      );
      if (!asset) continue;
      refVideosRaw.push({
        edgeId: edge.id,
        sourceNodeId: src.id,
        label,
        asset,
        descriptor: assetToDescriptor(asset),
        boundPrompt,
      });
    } else if (h === "refAudios") {
      if (src.type === "audioAsset") {
        const ad = src.data as AudioAssetNodeData;
        if (!ad.asset) continue;
        refAudiosRaw.push({
          edgeId: edge.id,
          sourceNodeId: src.id,
          label: ad.label || ad.asset.name,
          asset: ad.asset,
          descriptor: assetToDescriptor(ad.asset),
          boundPrompt: extractNodeBoundPrompt(ad),
        });
      } else if (src.type === "videoAsset") {
        const vd = src.data as VideoAssetNodeData;
        if (!vd.asset) continue;
        refAudiosRaw.push({
          edgeId: edge.id,
          sourceNodeId: src.id,
          label: vd.label || vd.asset.name,
          asset: vd.asset,
          descriptor: {
            ...assetToDescriptor(vd.asset),
            kind: "audio",
          },
          boundPrompt: extractNodeBoundPrompt(vd),
        });
      }
    }
  }

  const refImages = sortByOrder(refImagesRaw, data.refImageOrder).slice(0, 9);
  const refVideos = sortByOrder(refVideosRaw, data.refVideoOrder).slice(0, 3);
  const refAudios = sortByOrder(refAudiosRaw, data.refAudioOrder).slice(0, 3);

  const resolvedMode = inferTaskMode(
    {
      startFrame,
      endFrame,
      startFramePending,
      endFramePending,
      refImages,
      refVideos,
      refAudios,
    },
    data.taskMode
  );

  const boundAssetPrompts: BoundPromptEntry[] = [];
  const isBaseKeyframeMode = resolvedMode === "i2v" || resolvedMode === "fl2v";
  if (isBaseKeyframeMode && refImages.length === 0) {
    let picIdx = 1;
    if (startFrame && startFrame.asset.kind === "image") {
      const tag = `<Picture ${picIdx++}>`;
      const bp = (startFrame.boundPrompt || "").trim();
      if (bp) {
        boundAssetPrompts.push({
          edgeId: startFrame.edgeId,
          sourceNodeId: startFrame.sourceNodeId,
          tag,
          prompt: bp,
          formatted: `${tag}是${bp}`,
        });
      }
    }
    if (endFrame && endFrame.asset.kind === "image") {
      const tag = `<Picture ${picIdx++}>`;
      const bp = (endFrame.boundPrompt || "").trim();
      if (bp) {
        boundAssetPrompts.push({
          edgeId: endFrame.edgeId,
          sourceNodeId: endFrame.sourceNodeId,
          tag,
          prompt: bp,
          formatted: `${tag}是${bp}`,
        });
      }
    }
  } else {
    refImages.forEach((item, idx) => {
      const bp = (item.boundPrompt || "").trim();
      if (!bp) return;
      const tag = `<Picture ${idx + 1}>`;
      boundAssetPrompts.push({
        edgeId: item.edgeId,
        sourceNodeId: item.sourceNodeId,
        tag,
        prompt: bp,
        formatted: `${tag}是${bp}`,
      });
    });
  }
  refVideos.forEach((item, idx) => {
    const bp = (item.boundPrompt || "").trim();
    if (!bp) return;
    const tag = `<Video ${idx + 1}>`;
    boundAssetPrompts.push({
      edgeId: item.edgeId,
      sourceNodeId: item.sourceNodeId,
      tag,
      prompt: bp,
      formatted: `${tag}是${bp}`,
    });
  });
  refAudios.forEach((item, idx) => {
    const bp = (item.boundPrompt || "").trim();
    if (!bp) return;
    const tag = `<Audio ${idx + 1}>`;
    boundAssetPrompts.push({
      edgeId: item.edgeId,
      sourceNodeId: item.sourceNodeId,
      tag,
      prompt: bp,
      formatted: `${tag}是${bp}`,
    });
  });

  const boundPromptBlock = boundAssetPrompts.map((b) => b.formatted).join("\n");
  const upstreamPromptBlock = upstreamPrompts.map((p) => p.text).join("\n\n");
  const localPromptTrimmed = (data.prompt || "").trim();
  const isStructuredH3 = isStructuredH3Prompt(localPromptTrimmed);
  const combinedPrompt = composeDirectorPrompt(
    localPromptTrimmed,
    boundPromptBlock,
    upstreamPromptBlock
  );

  return {
    boundAssetPrompts,
    upstreamPrompts,
    upstreamIdeas,
    combinedPrompt,
    isStructuredH3,
    startFrame,
    endFrame,
    startFramePending,
    endFramePending,
    refImages,
    refVideos,
    refAudios,
    resolvedMode,
  };
}

export function durationToMinimaxFramesClient(
  seconds: number,
  fps = 24
): number {
  const a = Math.max(0.1, seconds || 5);
  const n = Math.max(5, Math.round(a * fps));
  const rem = (5 - (n % 17)) % 17;
  return n + rem;
}
