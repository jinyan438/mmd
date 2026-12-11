import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Dices,
  Download,
  Film,
  Loader2,
  Music,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { extractVideoFrame } from "../../lib/frameExtract";
import {
  durationToMinimaxFramesClient,
  PORT_COLORS,
  resolveDirectorInputs,
} from "../../lib/graphResolver";
import type {
  BaseResolution,
  PromptGenImageInput,
  PromptGenMediaInput,
  SparseAttentionParams,
  TakeRecord,
  TaskMode,
} from "../../shared/types";
import { useCanvasStore } from "../../store/canvasStore";
import type { DirectorNodeData } from "../../types/canvas";
import { NodeShell, ToolbarButton, ToolbarDivider } from "./NodeShell";

const MODE_LABELS: Record<string, string> = {
  auto: "自动",
  t2v: "T2V",
  i2v: "I2V",
  fl2v: "FL2V",
  flr2v: "FLR2V",
  r2v: "R2V",
  v2v: "V2V",
  rv2v: "RV2V",
};

const HANDLE_SPECS = [
  { id: "idea", label: "扩写想法", color: PORT_COLORS.idea, pct: 12 },
  { id: "prompt", label: "提示词", color: PORT_COLORS.prompt, pct: 24 },
  { id: "startFrame", label: "首帧", color: PORT_COLORS.image, pct: 37 },
  { id: "endFrame", label: "尾帧", color: PORT_COLORS.image, pct: 50 },
  { id: "refImages", label: "参考图", color: PORT_COLORS.image, pct: 63 },
  { id: "refVideos", label: "参考视频", color: PORT_COLORS.video, pct: 76 },
  { id: "refAudios", label: "参考音频", color: PORT_COLORS.audio, pct: 88 },
] as const;

function resolveDisplayDimensions(params: DirectorNodeData["params"]): string {
  if (params.ratio === "custom") {
    return `${params.width}×${params.height}`;
  }
  const res = (params.baseResolution || "768p").toUpperCase();
  return `${params.ratio} · ${res}`;
}

function resolveTakeElapsedSec(take: TakeRecord | null): number | null {
  if (!take) return null;
  if (
    typeof take.elapsedSec === "number" &&
    Number.isFinite(take.elapsedSec) &&
    take.elapsedSec >= 0
  ) {
    return take.elapsedSec;
  }
  const m = /^job_(\d+)_/.exec(take.jobId || "");
  if (m && Number.isFinite(take.createdAt)) {
    const diffSec = (take.createdAt - Number(m[1])) / 1000;
    if (diffSec > 0 && diffSec < 86400) {
      return Number(diffSec.toFixed(1));
    }
  }
  return null;
}

function formatElapsed(seconds: number): string {
  const totalSec = Math.max(0, Math.round(seconds));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins > 0) {
    return `${mins}分${secs}秒`;
  }
  return `${secs}秒`;
}

export function H3DirectorNode({ id, data, selected }: NodeProps) {
  const nodeData = data as DirectorNodeData;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const job = useCanvasStore((s) => s.jobsByNodeId[id]);
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const reorderDirectorRef = useCanvasStore((s) => s.reorderDirectorRef);
  const spawnExtractedFrameNode = useCanvasStore(
    (s) => s.spawnExtractedFrameNode
  );
  const startGeneration = useCanvasStore((s) => s.startGeneration);
  const cancelGeneration = useCanvasStore((s) => s.cancelGeneration);
  const pushHistory = useCanvasStore((s) => s.pushHistory);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);

  const [detailOpen, setDetailOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [generatingPrompt, setGeneratingPrompt] = useState(false);
  const [promptGenInfo, setPromptGenInfo] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const storePrompt = useCanvasStore((s) => {
    const found = s.nodes.find((n) => n.id === id);
    return found?.type === "h3Director"
      ? ((found.data as DirectorNodeData).prompt ?? "")
      : "";
  });
  const [draftPrompt, setDraftPrompt] = useState(storePrompt);
  const isComposingRef = useRef(false);

  useEffect(() => {
    if (!isComposingRef.current && storePrompt !== draftPrompt) {
      setDraftPrompt(storePrompt);
    }
  }, [storePrompt]);

  const resolved = useMemo(() => {
    const selfNode = nodes.find((n) => n.id === id);
    if (!selfNode) return null;
    return resolveDirectorInputs(selfNode, nodes, edges);
  }, [id, nodes, edges]);

  const takes = nodeData.takes || [];
  const activeTake =
    takes.find((t) => t.id === nodeData.activeTakeId) ??
    takes[takes.length - 1] ??
    null;
  const elapsedSec = resolveTakeElapsedSec(activeTake);

  const handleExtract = async (mode: "current" | "last") => {
    const vid = videoRef.current;
    if (!vid || extracting || !activeTake) return;
    setExtracting(true);
    try {
      const target =
        mode === "last"
          ? Math.max(0, (vid.duration || 0) - 0.05)
          : vid.currentTime;
      const asset = await extractVideoFrame(
        vid,
        target,
        `take_${activeTake.seed}_${mode}`
      );
      spawnExtractedFrameNode(id, asset);
    } finally {
      setExtracting(false);
    }
  };

  const params = nodeData.params;
  const alignedFrames = durationToMinimaxFramesClient(
    params.durationSec,
    params.frameRate
  );

  const isRunning =
    submitting ||
    job?.status === "uploading" ||
    job?.status === "queued" ||
    job?.status === "running";

  const [nowMs, setNowMs] = useState(() => Date.now());
  const jobStartMs = job?.startedAt ?? job?.createdAt;

  useEffect(() => {
    if (!isRunning || !jobStartMs) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, jobStartMs]);

  const runningElapsedSec =
    isRunning && jobStartMs ? Math.max(0, (nowMs - jobStartMs) / 1000) : null;

  const updateParams = (patch: Partial<DirectorNodeData["params"]>) => {
    updateNodeData(id, {
      params: { ...params, ...patch },
    });
  };

  const updateFaceRefine = (
    patch: Partial<DirectorNodeData["params"]["faceRefine"]>
  ) => {
    updateNodeData(id, {
      params: {
        ...params,
        faceRefine: { ...params.faceRefine, ...patch },
      },
    });
  };

  const updateRefine = (
    patch: Partial<DirectorNodeData["params"]["refine"]>
  ) => {
    updateNodeData(id, {
      params: {
        ...params,
        refine: { ...params.refine, ...patch },
      },
    });
  };

  const updateSelfLift = (
    patch: Partial<DirectorNodeData["params"]["selfLift"]>
  ) => {
    updateNodeData(id, {
      params: {
        ...params,
        selfLift: { ...params.selfLift, ...patch },
      },
    });
  };

  const sparseAttn: SparseAttentionParams = {
    enabled: params.sparseAttention?.enabled ?? true,
    tau: params.sparseAttention?.tau ?? 1.3,
    startPercent: params.sparseAttention?.startPercent ?? 0.2,
  };

  const updateSparseAttention = (patch: Partial<SparseAttentionParams>) => {
    updateNodeData(id, {
      params: {
        ...params,
        sparseAttention: { ...sparseAttn, ...patch },
      },
    });
  };

  const insertTagAtCursor = (tag: string) => {
    const el = textareaRef.current;
    const current = draftPrompt || "";
    if (!el) {
      const next = current ? `${current} ${tag}` : tag;
      setDraftPrompt(next);
      updateNodeData(id, { prompt: next });
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const padLeft = before && !/\s$/.test(before) ? " " : "";
    const padRight = after && !/^\s/.test(after) ? " " : "";
    const next = `${before}${padLeft}${tag}${padRight}${after}`;
    setDraftPrompt(next);
    updateNodeData(id, { prompt: next });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + padLeft.length + tag.length + padRight.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleGenerate = async () => {
    if (isRunning) return;
    setLocalError(null);
    setSubmitting(true);
    try {
      await startGeneration(id);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateH3Prompt = async () => {
    if (generatingPrompt || !resolved) return;
    const upstreamIdea = resolved.upstreamIdeas
      .map((p) => p.text.trim())
      .filter(Boolean)
      .join("\n\n");
    const localPrompt = (nodeData.prompt || "").trim();
    const idea = upstreamIdea || localPrompt;

    if (!idea) {
      setLocalError("请先接入「扩写想法」节点或在镜头输入框中写下画面想法");
      return;
    }

    setLocalError(null);
    setPromptGenInfo(null);
    setGeneratingPrompt(true);

    try {
      const mode = resolved.resolvedMode;
      const images: PromptGenImageInput[] = [];
      const isBaseKeyframeMode = mode === "i2v" || mode === "fl2v";

      if (isBaseKeyframeMode) {
        let picIdx = 1;
        if (resolved.startFrame && resolved.startFrame.asset.kind === "image") {
          images.push({
            role: "startFrame",
            tag: `<Picture ${picIdx++}>`,
            name: resolved.startFrame.label,
            assetId: resolved.startFrame.asset.id,
            comfyRelPath: resolved.startFrame.asset.comfyRelPath,
            url: resolved.startFrame.asset.url,
            boundPrompt: resolved.startFrame.boundPrompt,
          });
        }
        if (resolved.endFrame && resolved.endFrame.asset.kind === "image") {
          images.push({
            role: "endFrame",
            tag: `<Picture ${picIdx++}>`,
            name: resolved.endFrame.label,
            assetId: resolved.endFrame.asset.id,
            comfyRelPath: resolved.endFrame.asset.comfyRelPath,
            url: resolved.endFrame.asset.url,
            boundPrompt: resolved.endFrame.boundPrompt,
          });
        }
      } else {
        resolved.refImages.forEach((item, idx) => {
          images.push({
            role: "refImage",
            tag: `<Picture ${idx + 1}>`,
            name: item.label,
            assetId: item.asset.id,
            comfyRelPath: item.asset.comfyRelPath,
            url: item.asset.url,
            boundPrompt: item.boundPrompt,
          });
        });
        if (resolved.startFrame && resolved.startFrame.asset.kind === "image") {
          images.push({
            role: "startFrame",
            tag: "首帧锚点图",
            name: resolved.startFrame.label,
            assetId: resolved.startFrame.asset.id,
            comfyRelPath: resolved.startFrame.asset.comfyRelPath,
            url: resolved.startFrame.asset.url,
            boundPrompt: resolved.startFrame.boundPrompt,
          });
        }
        if (resolved.endFrame && resolved.endFrame.asset.kind === "image") {
          images.push({
            role: "endFrame",
            tag: "尾帧锚点图",
            name: resolved.endFrame.label,
            assetId: resolved.endFrame.asset.id,
            comfyRelPath: resolved.endFrame.asset.comfyRelPath,
            url: resolved.endFrame.asset.url,
            boundPrompt: resolved.endFrame.boundPrompt,
          });
        }
      }

      const videos: PromptGenMediaInput[] = resolved.refVideos.map((v, idx) => ({
        role:
          mode === "v2v" || mode === "rv2v"
            ? idx === 0
              ? "sourceVideo"
              : "refVideo"
            : "refVideo",
        tag: `<Video ${idx + 1}>`,
        name: v.label,
        boundPrompt: v.boundPrompt,
      }));

      const audios: PromptGenMediaInput[] = resolved.refAudios.map((a, idx) => ({
        role: "refAudio",
        tag: `<Audio ${idx + 1}>`,
        name: a.label,
        boundPrompt: a.boundPrompt,
      }));

      const ratioLabel =
        params.ratio === "custom"
          ? `${params.width}x${params.height}`
          : params.ratio;

      const res = await api.generateH3Prompt({
        taskMode: mode,
        durationSec: params.durationSec,
        ratio: ratioLabel,
        idea,
        existingPrompt:
          upstreamIdea && localPrompt && !resolved.isStructuredH3
            ? localPrompt
            : undefined,
        images,
        videos,
        audios,
      });

      pushHistory();
      updateNodeData(id, { prompt: res.prompt });
      const visionNote = res.usedVision
        ? ` · 已识图 ${res.visionImageCount} 张`
        : images.length > 0
          ? " · 仅传图片提示词"
          : "";
      setPromptGenInfo(
        `已生成 H3 中文提示词 (${res.skillMode === "ref" ? "Ref2VA六段" : "基础三段"}${visionNote})`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingPrompt(false);
    }
  };

  const refImageIds = resolved?.refImages.map((r) => r.sourceNodeId) ?? [];
  const refVideoIds = resolved?.refVideos.map((r) => r.sourceNodeId) ?? [];
  const refAudioIds = resolved?.refAudios.map((r) => r.sourceNodeId) ?? [];

  const hasAnyChips =
    Boolean(resolved?.startFrame) ||
    Boolean(resolved?.endFrame) ||
    Boolean(resolved?.startFramePending) ||
    Boolean(resolved?.endFramePending) ||
    refImageIds.length > 0 ||
    refVideoIds.length > 0 ||
    refAudioIds.length > 0;

  const displayError =
    localError || (job?.status === "failed" ? job.error : undefined);

  const previewThumb =
    resolved?.startFrame?.asset.kind === "image"
      ? resolved.startFrame.asset.url
      : resolved?.refImages[0]?.asset.url;

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <NodeShell
        widthClass="w-[360px]"
        icon={<Film className="h-3.5 w-3.5" />}
        label={nodeData.label}
        onLabelChange={(label) => updateNodeData(id, { label })}
        meta={
          activeTake
            ? elapsedSec !== null
              ? `${activeTake.width}×${activeTake.height} · ${formatElapsed(elapsedSec)}`
              : `${activeTake.width}×${activeTake.height}`
            : resolveDisplayDimensions(params)
        }
        selected={selected}
        topToolbar={
          <>
            {takes.length > 1 && (
              <>
                <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                  {takes.map((t, idx) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => updateNodeData(id, { activeTakeId: t.id })}
                      className={`nodrag rounded-md px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                        t.id === activeTake?.id
                          ? "bg-white font-semibold text-zinc-950"
                          : "text-zinc-400 hover:text-white"
                      }`}
                      title={`切换到第 ${idx + 1} 版成片 (seed: ${t.seed})`}
                    >
                      #{idx + 1}
                    </button>
                  ))}
                </div>
                <ToolbarDivider />
              </>
            )}
            {activeTake && (
              <>
                <ToolbarButton
                  disabled={extracting}
                  onClick={() => void handleExtract("current")}
                  title="截取当前播放帧为图片节点"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>截当前帧</span>
                </ToolbarButton>
                <ToolbarButton
                  disabled={extracting}
                  onClick={() => void handleExtract("last")}
                  title="截取视频尾帧为图片节点"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  <span>截尾帧</span>
                </ToolbarButton>
                <a
                  href={activeTake.url}
                  download={`H3_${activeTake.taskType}_${activeTake.seed}.mp4`}
                  className="nodrag flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                  title="下载当前成片"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>下载</span>
                </a>
                <ToolbarDivider />
              </>
            )}
            <select
              value={nodeData.taskMode}
              onChange={(e) =>
                updateNodeData(id, { taskMode: e.target.value as TaskMode })
              }
              className="nodrag rounded-lg bg-white/[0.05] px-2 py-1 text-[11px] font-medium text-zinc-200 outline-none hover:bg-white/[0.1]"
              title="切换任务模式"
            >
              {Object.entries(MODE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  模式: {v}
                </option>
              ))}
            </select>
            <ToolbarDivider />
            <ToolbarButton
              active={generatingPrompt}
              disabled={generatingPrompt}
              onClick={() => void handleGenerateH3Prompt()}
              title="根据接入的「扩写想法」节点与参考素材，使用 H3 Skill 生成完整中文提示词并覆盖到本镜头"
            >
              {generatingPrompt ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-300" />
              ) : (
                <Wand2 className="h-3.5 w-3.5 text-indigo-300" />
              )}
              <span>{generatingPrompt ? "扩写中..." : "AI 提示词"}</span>
            </ToolbarButton>
            <ToolbarDivider />
            <ToolbarButton
              active={params.refine.enabled}
              onClick={() => updateRefine({ enabled: !params.refine.enabled })}
              title="开关 3D 隐空间二采"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {params.refine.enabled
                  ? params.refine.mode === "refine"
                    ? "二采·精修"
                    : `二采 ${params.refine.megapixels}MP`
                  : "二采关"}
              </span>
            </ToolbarButton>
            <ToolbarButton
              active={detailOpen}
              onClick={() => setDetailOpen((v) => !v)}
              title="展开/收起高级参数"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>详细参数</span>
            </ToolbarButton>
            <ToolbarDivider />
            <ToolbarButton
              danger
              onClick={() => deleteNode(id)}
              title="删除节点"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </ToolbarButton>
          </>
        }
        handles={
          <>
            {HANDLE_SPECS.map((h) => (
              <div
                key={h.id}
                style={{ top: `${h.pct}%` }}
                className="pointer-events-none absolute -left-[1px] z-20 flex -translate-y-1/2 items-center"
              >
                <span
                  className={`pointer-events-none absolute right-3 whitespace-nowrap rounded-md border border-white/[0.08] bg-[#16161a]/95 px-1.5 py-0.5 text-[10px] text-zinc-300 shadow-lg transition-opacity duration-150 ${
                    selected || hovered ? "opacity-100" : "opacity-0"
                  }`}
                >
                  {h.label}
                </span>
                <Handle
                  type="target"
                  position={Position.Left}
                  id={h.id}
                  style={{
                    borderColor: h.color,
                    position: "relative",
                    left: 0,
                    top: 0,
                    transform: "translateX(-50%)",
                    pointerEvents: "all",
                  }}
                />
              </div>
            ))}

            <Handle
              type="source"
              position={Position.Right}
              id="video"
              style={{ borderColor: PORT_COLORS.video }}
              title="成片视频输出"
            />
          </>
        }
        bottomPanel={
          selected ? (
            <div className="w-[440px] rounded-2xl border border-white/[0.1] bg-[#18181c]/95 p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.78)] backdrop-blur-xl">
              {/* Connected Reference Thumbnails (Picture 1 / 2 style) */}
              {hasAnyChips && resolved && (
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                  {resolved.startFrame &&
                    (resolved.startFrame.asset.kind === "video" ? (
                      <div
                        className="flex h-10 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[10px] text-zinc-200"
                        title={`自动取「${resolved.startFrame.label}」尾帧作为首帧`}
                      >
                        <Film className="h-3.5 w-3.5 text-violet-300" />
                        <span>首帧·续写</span>
                      </div>
                    ) : (
                      <div className="relative h-10 w-10 overflow-hidden rounded-lg border border-white/15">
                        <img
                          src={resolved.startFrame.asset.url}
                          alt="首帧"
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute top-0.5 left-0.5 rounded bg-black/75 px-1 text-[9px] font-medium text-emerald-300">
                          首
                        </span>
                      </div>
                    ))}
                  {!resolved.startFrame && resolved.startFramePending && (
                    <div className="flex h-10 items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 text-[10px] text-amber-200">
                      <Film className="h-3 w-3" />
                      首帧·待生成
                    </div>
                  )}

                  {resolved.endFrame &&
                    (resolved.endFrame.asset.kind === "video" ? (
                      <div
                        className="flex h-10 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 text-[10px] text-zinc-200"
                        title={`自动取「${resolved.endFrame.label}」首帧作为尾帧`}
                      >
                        <Film className="h-3.5 w-3.5 text-violet-300" />
                        <span>尾帧·首帧</span>
                      </div>
                    ) : (
                      <div className="relative h-10 w-10 overflow-hidden rounded-lg border border-white/15">
                        <img
                          src={resolved.endFrame.asset.url}
                          alt="尾帧"
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute top-0.5 left-0.5 rounded bg-black/75 px-1 text-[9px] font-medium text-emerald-300">
                          尾
                        </span>
                      </div>
                    ))}
                  {!resolved.endFrame && resolved.endFramePending && (
                    <div className="flex h-10 items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 text-[10px] text-amber-200">
                      <Film className="h-3 w-3" />
                      尾帧·待生成
                    </div>
                  )}

                  {resolved.refImages.map((item, idx) => (
                    <div
                      key={item.edgeId}
                      className="group/chip relative flex items-center rounded-lg border border-white/12 bg-white/[0.03]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          insertTagAtCursor(`<Picture ${idx + 1}>`)
                        }
                        className="nodrag relative h-10 w-10 overflow-hidden rounded-lg transition-opacity hover:opacity-85"
                        title={`点击插入 <Picture ${idx + 1}>`}
                      >
                        <img
                          src={item.asset.url}
                          alt={`P${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute top-0.5 left-0.5 flex h-4 min-w-[16px] items-center justify-center rounded bg-black/80 px-1 font-mono text-[9px] font-semibold text-white">
                          {idx + 1}
                        </span>
                      </button>
                      {resolved.refImages.length > 1 && (
                        <div className="flex flex-col px-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              reorderDirectorRef(
                                id,
                                "refImageOrder",
                                item.sourceNodeId,
                                -1,
                                refImageIds
                              )
                            }
                            className="nodrag text-zinc-500 hover:text-white disabled:opacity-20"
                          >
                            <ChevronLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === resolved.refImages.length - 1}
                            onClick={() =>
                              reorderDirectorRef(
                                id,
                                "refImageOrder",
                                item.sourceNodeId,
                                1,
                                refImageIds
                              )
                            }
                            className="nodrag text-zinc-500 hover:text-white disabled:opacity-20"
                          >
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {resolved.refVideos.map((item, idx) => (
                    <div
                      key={item.edgeId}
                      className="flex h-10 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2"
                    >
                      <button
                        type="button"
                        onClick={() => insertTagAtCursor(`<Video ${idx + 1}>`)}
                        className="nodrag flex items-center gap-1 font-mono text-[11px] text-violet-300 hover:text-white"
                        title={`点击插入 <Video ${idx + 1}>`}
                      >
                        <Film className="h-3.5 w-3.5" />V{idx + 1}
                      </button>
                      {resolved.refVideos.length > 1 && (
                        <div className="flex items-center">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              reorderDirectorRef(
                                id,
                                "refVideoOrder",
                                item.sourceNodeId,
                                -1,
                                refVideoIds
                              )
                            }
                            className="nodrag text-zinc-500 hover:text-white disabled:opacity-20"
                          >
                            <ChevronLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === resolved.refVideos.length - 1}
                            onClick={() =>
                              reorderDirectorRef(
                                id,
                                "refVideoOrder",
                                item.sourceNodeId,
                                1,
                                refVideoIds
                              )
                            }
                            className="nodrag text-zinc-500 hover:text-white disabled:opacity-20"
                          >
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {resolved.refAudios.map((item, idx) => (
                    <div
                      key={item.edgeId}
                      className="flex h-10 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2"
                    >
                      <button
                        type="button"
                        onClick={() => insertTagAtCursor(`<Audio ${idx + 1}>`)}
                        className="nodrag flex items-center gap-1 font-mono text-[11px] text-amber-300 hover:text-white"
                        title={`点击插入 <Audio ${idx + 1}>`}
                      >
                        <Music className="h-3.5 w-3.5" />A{idx + 1}
                      </button>
                      {resolved.refAudios.length > 1 && (
                        <div className="flex items-center">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() =>
                              reorderDirectorRef(
                                id,
                                "refAudioOrder",
                                item.sourceNodeId,
                                -1,
                                refAudioIds
                              )
                            }
                            className="nodrag text-zinc-500 hover:text-white disabled:opacity-20"
                          >
                            <ChevronLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === resolved.refAudios.length - 1}
                            onClick={() =>
                              reorderDirectorRef(
                                id,
                                "refAudioOrder",
                                item.sourceNodeId,
                                1,
                                refAudioIds
                              )
                            }
                            className="nodrag text-zinc-500 hover:text-white disabled:opacity-20"
                          >
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Auto-spliced Bound Asset Prompts Preview */}
              {resolved && resolved.boundAssetPrompts.length > 0 && (
                <div className="mb-2.5 rounded-xl border border-indigo-400/20 bg-indigo-500/[0.06] px-2.5 py-2">
                  <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-indigo-300">
                    <span className="flex items-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      {`生成时自动拼入绑定提示词 (${resolved.boundAssetPrompts.length})`}
                    </span>
                    <span className="text-[9px] text-indigo-300/70">
                      {resolved.isStructuredH3
                        ? /^subject_definitions:/im.test(nodeData.prompt || "")
                          ? "自动拼入 subject_definitions"
                          : "自动拼入正文开头"
                        : "随连接序号实时同步"}
                    </span>
                  </div>
                  <div className="max-h-24 space-y-1 overflow-y-auto pr-1 text-[11px] leading-relaxed text-zinc-200">
                    {resolved.boundAssetPrompts.map((bp) => (
                      <div key={bp.edgeId} className="break-all">
                        <span className="mr-0.5 font-mono text-[10px] font-semibold text-indigo-300">
                          {bp.tag}
                        </span>
                        <span className="text-zinc-400">是</span>
                        <span>{bp.prompt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {promptGenInfo && (
                <div className="mb-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[10px] text-emerald-300">
                  {promptGenInfo}
                </div>
              )}

              {/* Clean Borderless Prompt Area */}
              <div className="relative">
                <textarea
                  ref={textareaRef}
                  value={draftPrompt}
                  onCompositionStart={() => {
                    isComposingRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    isComposingRef.current = false;
                    const val = e.currentTarget.value;
                    setDraftPrompt(val);
                    updateNodeData(id, { prompt: val });
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftPrompt(val);
                    if (!isComposingRef.current) {
                      updateNodeData(id, { prompt: val });
                    }
                  }}
                  placeholder={
                    resolved?.upstreamIdeas.length
                      ? `已接入 ${resolved.upstreamIdeas.length} 组扩写想法，点击顶部「AI 提示词」即可扩写为完整 H3 提示词...`
                      : resolved?.upstreamPrompts.length
                        ? `已串联 ${resolved.upstreamPrompts.length} 组上游提示词（生成时自动拼入），可在此补充镜头描述...`
                        : "描述你的视频镜头、动作与运镜（点击上方参考图可插入 <Picture N>）"
                  }
                  rows={resolved?.isStructuredH3 ? 8 : 4}
                  className="nodrag nowheel w-full resize-y bg-transparent text-[13px] leading-relaxed text-zinc-100 placeholder-zinc-500 outline-none"
                />
                <span className="pointer-events-none absolute right-0 bottom-0 font-mono text-[10px] text-zinc-600">
                  {(resolved?.combinedPrompt || "").length}
                </span>
              </div>

              {/* Expandable Detailed Config Drawer */}
              {detailOpen && (
                <div className="mt-3 space-y-2.5 border-t border-white/[0.08] pt-3 text-[11px]">
                  {/* Core Strip: Ratio / Duration / Steps / Seed */}
                  <div className="grid grid-cols-4 gap-1.5">
                    <div className="rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1.5">
                      <div className="text-[10px] text-zinc-500">画幅</div>
                      <select
                        value={params.ratio}
                        onChange={(e) =>
                          updateParams({
                            ratio: e.target
                              .value as DirectorNodeData["params"]["ratio"],
                          })
                        }
                        className="nodrag w-full bg-transparent text-xs font-medium text-zinc-200 outline-none"
                      >
                        <option value="16:9">16:9</option>
                        <option value="9:16">9:16</option>
                        <option value="1:1">1:1</option>
                        <option value="custom">自定义</option>
                      </select>
                    </div>

                    <div className="rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1.5">
                      <div className="flex items-center justify-between text-[10px] text-zinc-500">
                        <span>时长</span>
                        <span className="font-mono text-zinc-400">
                          {alignedFrames}f
                        </span>
                      </div>
                      <select
                        value={params.durationSec}
                        onChange={(e) =>
                          updateParams({ durationSec: Number(e.target.value) })
                        }
                        className="nodrag w-full bg-transparent text-xs font-medium text-zinc-200 outline-none"
                      >
                        {[4, 5, 6, 7, 8, 9, 10, 12, 15].map((sec) => (
                          <option key={sec} value={sec}>
                            {sec}s
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1.5">
                      <div className="text-[10px] text-zinc-500">步数</div>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={params.steps}
                        onChange={(e) =>
                          updateParams({
                            steps: Math.max(1, Number(e.target.value) || 8),
                          })
                        }
                        className="nodrag w-full bg-transparent font-mono text-xs font-medium text-zinc-200 outline-none"
                      />
                    </div>

                    <div className="rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1.5">
                      <div className="flex items-center justify-between text-[10px] text-zinc-500">
                        <span>种子</span>
                        <button
                          type="button"
                          onClick={() => updateParams({ seed: -1 })}
                          className="nodrag text-zinc-400 hover:text-white"
                          title="随机种子 (-1)"
                        >
                          <Dices className="h-3 w-3" />
                        </button>
                      </div>
                      <input
                        type="number"
                        min={-1}
                        value={params.seed}
                        onChange={(e) =>
                          updateParams({ seed: Number(e.target.value) })
                        }
                        className="nodrag w-full bg-transparent font-mono text-xs font-medium text-zinc-200 outline-none"
                      />
                    </div>
                  </div>

                  {/* Custom dimensions */}
                  {params.ratio === "custom" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-[#111114] px-2.5 py-1.5">
                        <span className="text-[10px] text-zinc-500">宽</span>
                        <input
                          type="number"
                          step={32}
                          min={256}
                          max={2048}
                          value={params.width}
                          onChange={(e) =>
                            updateParams({
                              width: Number(e.target.value) || 1376,
                            })
                          }
                          className="nodrag w-20 bg-transparent text-right font-mono text-xs text-zinc-200 outline-none"
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-[#111114] px-2.5 py-1.5">
                        <span className="text-[10px] text-zinc-500">高</span>
                        <input
                          type="number"
                          step={32}
                          min={256}
                          max={2048}
                          value={params.height}
                          onChange={(e) =>
                            updateParams({
                              height: Number(e.target.value) || 768,
                            })
                          }
                          className="nodrag w-20 bg-transparent text-right font-mono text-xs text-zinc-200 outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {/* Sampler & Shifts */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="block rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1">
                      <span className="text-[10px] text-zinc-500">CFG</span>
                      <input
                        type="number"
                        step={0.1}
                        value={params.cfg}
                        onChange={(e) =>
                          updateParams({ cfg: Number(e.target.value) })
                        }
                        className="nodrag w-full bg-transparent font-mono text-xs text-zinc-200 outline-none"
                      />
                    </label>
                    <label className="block rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1">
                      <span className="text-[10px] text-zinc-500">Shift V</span>
                      <input
                        type="number"
                        step={0.5}
                        value={params.shiftVideo}
                        onChange={(e) =>
                          updateParams({ shiftVideo: Number(e.target.value) })
                        }
                        className="nodrag w-full bg-transparent font-mono text-xs text-zinc-200 outline-none"
                      />
                    </label>
                    <label className="block rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1">
                      <span className="text-[10px] text-zinc-500">Shift A</span>
                      <input
                        type="number"
                        step={0.5}
                        value={params.shiftAudio}
                        onChange={(e) =>
                          updateParams({ shiftAudio: Number(e.target.value) })
                        }
                        className="nodrag w-full bg-transparent font-mono text-xs text-zinc-200 outline-none"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="block rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1">
                      <span className="text-[10px] text-zinc-500">Sampler</span>
                      <select
                        value={params.sampler}
                        onChange={(e) =>
                          updateParams({ sampler: e.target.value })
                        }
                        className="nodrag w-full bg-transparent text-xs text-zinc-200 outline-none"
                      >
                        <option value="euler">euler</option>
                        <option value="euler_ancestral">euler_a</option>
                        <option value="dpmpp_2m">dpmpp_2m</option>
                        <option value="res_multistep">res_multistep</option>
                      </select>
                    </label>
                    <label className="block rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1">
                      <span className="text-[10px] text-zinc-500">
                        Scheduler
                      </span>
                      <select
                        value={params.scheduler}
                        onChange={(e) =>
                          updateParams({ scheduler: e.target.value })
                        }
                        className="nodrag w-full bg-transparent text-xs text-zinc-200 outline-none"
                      >
                        <option value="simple">simple</option>
                        <option value="normal">normal</option>
                        <option value="sgm_uniform">sgm_uniform</option>
                        <option value="beta">beta</option>
                      </select>
                    </label>
                    {params.ratio !== "custom" ? (
                      <label className="block rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1">
                        <span className="text-[10px] text-zinc-500">
                          一采底分
                        </span>
                        <select
                          value={params.baseResolution || "768p"}
                          onChange={(e) =>
                            updateParams({
                              baseResolution: e.target.value as BaseResolution,
                            })
                          }
                          className="nodrag w-full bg-transparent text-xs text-zinc-200 outline-none"
                        >
                          <option value="480p">480P</option>
                          <option value="768p">768P</option>
                          <option value="1.5mp">1.5MP</option>
                          <option value="2.0mp">2.0MP</option>
                        </select>
                      </label>
                    ) : (
                      <label className="block rounded-lg border border-white/[0.07] bg-[#111114] px-2 py-1">
                        <span className="text-[10px] text-zinc-500">RefMax</span>
                        <input
                          type="number"
                          step={32}
                          value={params.refMaxSize}
                          onChange={(e) =>
                            updateParams({
                              refMaxSize: Number(e.target.value) || 1376,
                            })
                          }
                          className="nodrag w-full bg-transparent font-mono text-xs text-zinc-200 outline-none"
                        />
                      </label>
                    )}
                  </div>

                  {/* 3D Refine */}
                  <div className="space-y-1.5 rounded-xl border border-white/[0.06] bg-[#111114] p-2.5">
                    <div className="flex items-center justify-between">
                      <label className="nodrag flex cursor-pointer items-center gap-1.5 text-zinc-200">
                        <input
                          type="checkbox"
                          checked={params.refine.enabled}
                          onChange={(e) =>
                            updateRefine({ enabled: e.target.checked })
                          }
                          className="accent-white"
                        />
                        <span>隐空间二采</span>
                      </label>
                      {params.refine.enabled && (
                        <select
                          value={params.refine.mode}
                          onChange={(e) =>
                            updateRefine({
                              mode: e.target.value as
                                | "upscale"
                                | "refine"
                                | "latent_upscale",
                            })
                          }
                          className="nodrag rounded border border-white/10 bg-[#18181c] px-1.5 py-0.5 text-[10px] text-zinc-200 outline-none"
                        >
                          <option value="upscale">放大二采</option>
                          <option value="refine">同分精修</option>
                          <option value="latent_upscale">仅3D放大</option>
                        </select>
                      )}
                    </div>

                    {params.refine.enabled && (
                      <>
                        {params.refine.mode !== "refine" && (
                          <div className="grid grid-cols-2 gap-1.5">
                            <label className="block">
                              <span className="text-[10px] text-zinc-500">
                                放大方式
                              </span>
                              <select
                                value={params.refine.upscaleMethod}
                                onChange={(e) =>
                                  updateRefine({
                                    upscaleMethod: e.target.value as
                                      | "h3_latent"
                                      | "lanczos"
                                      | "nvidia_rtx_vsr",
                                  })
                                }
                                className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 text-zinc-200 outline-none"
                              >
                                <option value="h3_latent">H3 隐空间</option>
                                <option value="lanczos">Lanczos 像素</option>
                                <option value="nvidia_rtx_vsr">RTX VSR</option>
                              </select>
                            </label>
                            {params.refine.upscaleMethod === "h3_latent" && (
                              <label className="block">
                                <span className="text-[10px] text-zinc-500">
                                  放大权重
                                </span>
                                <select
                                  value={params.refine.latentUpscaleModel}
                                  onChange={(e) =>
                                    updateRefine({
                                      latentUpscaleModel: e.target.value,
                                    })
                                  }
                                  className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 text-zinc-200 outline-none"
                                >
                                  <option value="minimax_h3_latent_upscaler_2d_conv_v1_bf16.safetensors">
                                    2D v1 (通用)
                                  </option>
                                  <option value="minimax_h3_latent_upscaler_3d_bf16.safetensors">
                                    3D v1 (2x+)
                                  </option>
                                </select>
                              </label>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-1.5">
                          {params.refine.mode !== "refine" && (
                            <label className="block">
                              <span className="text-[10px] text-zinc-500">
                                目标像素
                              </span>
                              <select
                                value={params.refine.megapixels}
                                onChange={(e) =>
                                  updateRefine({
                                    megapixels: Number(e.target.value),
                                  })
                                }
                                className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 font-mono text-zinc-200 outline-none"
                              >
                                <option value={1.0}>1.0MP</option>
                                <option value={1.5}>1.5MP</option>
                                <option value={1.8}>1.8MP</option>
                                <option value={2.0}>2.0MP</option>
                              </select>
                            </label>
                          )}
                          <label className="block">
                            <span className="text-[10px] text-zinc-500">
                              二采采样
                            </span>
                            <select
                              value={params.refine.sampler}
                              onChange={(e) =>
                                updateRefine({ sampler: e.target.value })
                              }
                              className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 text-zinc-200 outline-none"
                            >
                              <option value="euler">euler</option>
                              <option value="res_multistep">
                                res_multistep
                              </option>
                            </select>
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-zinc-500">
                              轮次
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={4}
                              value={params.refine.passes}
                              onChange={(e) =>
                                updateRefine({
                                  passes: Math.max(
                                    1,
                                    Number(e.target.value) || 1
                                  ),
                                })
                              }
                              className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 font-mono text-zinc-200 outline-none"
                            />
                          </label>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-zinc-500">
                              Sigmas
                            </span>
                            <div className="flex items-center gap-1">
                              {[
                                {
                                  label: "海螺3步",
                                  val: "0.85, 0.7250, 0.4219, 0.0",
                                },
                                {
                                  label: "轻修3步",
                                  val: "0.65, 0.45, 0.22, 0.0",
                                },
                                {
                                  label: "深修4步",
                                  val: "0.88, 0.72, 0.48, 0.22, 0.0",
                                },
                              ].map((p) => (
                                <button
                                  key={p.label}
                                  type="button"
                                  onClick={() => updateRefine({ sigmas: p.val })}
                                  className={`nodrag rounded px-1.5 py-0.5 text-[9px] transition-colors ${
                                    params.refine.sigmas === p.val
                                      ? "bg-white text-zinc-950 font-medium"
                                      : "bg-[#18181c] text-zinc-400 hover:text-white"
                                  }`}
                                >
                                  {p.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            value={params.refine.sigmas}
                            onChange={(e) =>
                              updateRefine({ sigmas: e.target.value })
                            }
                            className="nodrag w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-1 font-mono text-[10px] text-zinc-200 outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-zinc-400">
                          <label className="nodrag flex cursor-pointer items-center gap-1">
                            <input
                              type="checkbox"
                              checked={params.refine.skipFl2v}
                              onChange={(e) =>
                                updateRefine({ skipFl2v: e.target.checked })
                              }
                              className="accent-white"
                            />
                            跳过首尾帧
                          </label>
                          <label className="nodrag flex cursor-pointer items-center gap-1">
                            <input
                              type="checkbox"
                              checked={params.refine.enableLatentChunking}
                              onChange={(e) =>
                                updateRefine({
                                  enableLatentChunking: e.target.checked,
                                })
                              }
                              className="accent-white"
                            />
                            时间分块
                          </label>
                          <label className="nodrag flex cursor-pointer items-center gap-1">
                            <input
                              type="checkbox"
                              checked={params.refine.enableTiling}
                              onChange={(e) =>
                                updateRefine({ enableTiling: e.target.checked })
                              }
                              className="accent-white"
                            />
                            空间分块
                          </label>
                        </div>
                      </>
                    )}
                  </div>

                  {/* SelfLift + FaceRefine */}
                  <div className="space-y-2 rounded-xl border border-white/[0.06] bg-[#111114] p-2.5">
                    <div className="flex items-center justify-between">
                      <label className="nodrag flex cursor-pointer items-center gap-1.5 text-zinc-200">
                        <input
                          type="checkbox"
                          checked={params.selfLift.enabled}
                          onChange={(e) =>
                            updateSelfLift({ enabled: e.target.checked })
                          }
                          className="accent-white"
                        />
                        <span>SelfLift 渐进一采</span>
                      </label>
                      {params.selfLift.enabled && (
                        <div className="flex items-center gap-1.5">
                          <select
                            value={params.selfLift.lowresScale}
                            onChange={(e) =>
                              updateSelfLift({
                                lowresScale: Number(e.target.value),
                              })
                            }
                            className="nodrag rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 font-mono text-[10px] text-zinc-200 outline-none"
                          >
                            <option value={0.5}>0.5x</option>
                            <option value={0.6}>0.6x</option>
                            <option value={0.75}>0.75x</option>
                          </select>
                          <select
                            value={params.selfLift.highresSteps}
                            onChange={(e) =>
                              updateSelfLift({
                                highresSteps: Number(e.target.value),
                              })
                            }
                            className="nodrag rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 font-mono text-[10px] text-zinc-200 outline-none"
                          >
                            <option value={2}>收尾2步</option>
                            <option value={3}>收尾3步</option>
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-white/[0.06] pt-2">
                      <div className="flex items-center justify-between">
                        <label className="nodrag flex cursor-pointer items-center gap-1.5 text-zinc-200">
                          <input
                            type="checkbox"
                            checked={params.faceRefine.enabled}
                            onChange={(e) =>
                              updateFaceRefine({ enabled: e.target.checked })
                            }
                            className="accent-white"
                          />
                          <span>FaceRefine 脸部精修</span>
                        </label>
                        {params.faceRefine.enabled && (
                          <select
                            value={params.faceRefine.pasteRegion}
                            onChange={(e) =>
                              updateFaceRefine({
                                pasteRegion: e.target.value as
                                  | "face_only"
                                  | "face_and_hair"
                                  | "full_bbox",
                              })
                            }
                            className="nodrag rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 text-[10px] text-zinc-200 outline-none"
                          >
                            <option value="face_only">face_only</option>
                            <option value="face_and_hair">face_and_hair</option>
                            <option value="full_bbox">full_bbox</option>
                          </select>
                        )}
                      </div>

                      {params.faceRefine.enabled && (
                        <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                          <label className="block">
                            <span className="text-[10px] text-zinc-500">
                              Denoise
                            </span>
                            <input
                              type="number"
                              step={0.05}
                              min={0}
                              max={1}
                              value={params.faceRefine.denoise}
                              onChange={(e) =>
                                updateFaceRefine({
                                  denoise: Number(e.target.value),
                                })
                              }
                              className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 font-mono text-zinc-200 outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-zinc-500">
                              Conf
                            </span>
                            <input
                              type="number"
                              step={0.05}
                              min={0.05}
                              max={1}
                              value={params.faceRefine.confidence}
                              onChange={(e) =>
                                updateFaceRefine({
                                  confidence: Number(e.target.value),
                                })
                              }
                              className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 font-mono text-zinc-200 outline-none"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-zinc-500">
                              Steps
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={50}
                              value={params.faceRefine.steps}
                              onChange={(e) =>
                                updateFaceRefine({
                                  steps: Math.max(
                                    1,
                                    Number(e.target.value) || 8
                                  ),
                                })
                              }
                              className="nodrag mt-0.5 w-full rounded border border-white/[0.08] bg-[#18181c] px-1.5 py-0.5 font-mono text-zinc-200 outline-none"
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-white/[0.06] pt-2">
                      <div className="flex items-center justify-between">
                        <label className="nodrag flex cursor-pointer items-center gap-1.5 text-zinc-200">
                          <input
                            type="checkbox"
                            checked={sparseAttn.enabled}
                            onChange={(e) =>
                              updateSparseAttention({
                                enabled: e.target.checked,
                              })
                            }
                            className="accent-white"
                          />
                          <span>Sol-Attn 稀疏加速</span>
                        </label>
                        {sparseAttn.enabled && (
                          <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
                            <label className="flex items-center gap-1">
                              <span>τ</span>
                              <input
                                type="number"
                                step={0.05}
                                min={0.5}
                                max={3.0}
                                value={sparseAttn.tau}
                                onChange={(e) =>
                                  updateSparseAttention({
                                    tau: Number(e.target.value) || 1.3,
                                  })
                                }
                                className="nodrag w-12 rounded border border-white/[0.08] bg-[#18181c] px-1 py-0.5 text-center text-zinc-200 outline-none"
                              />
                            </label>
                            <label className="flex items-center gap-1">
                              <span>起</span>
                              <input
                                type="number"
                                step={0.05}
                                min={0}
                                max={1}
                                value={sparseAttn.startPercent}
                                onChange={(e) =>
                                  updateSparseAttention({
                                    startPercent: Math.max(
                                      0,
                                      Math.min(1, Number(e.target.value))
                                    ),
                                  })
                                }
                                className="nodrag w-12 rounded border border-white/[0.08] bg-[#18181c] px-1 py-0.5 text-center text-zinc-200 outline-none"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 border-t border-white/[0.06] pt-2 text-[10px] text-zinc-400">
                      <label className="nodrag flex cursor-pointer items-center gap-1">
                        <input
                          type="checkbox"
                          checked={params.clearVramBetweenSegments}
                          onChange={(e) =>
                            updateParams({
                              clearVramBetweenSegments: e.target.checked,
                            })
                          }
                          className="accent-white"
                        />
                        段间清显存
                      </label>
                      <label className="nodrag flex cursor-pointer items-center gap-1">
                        <input
                          type="checkbox"
                          checked={params.clearVramBeforeFaceRefine}
                          onChange={(e) =>
                            updateParams({
                              clearVramBeforeFaceRefine: e.target.checked,
                            })
                          }
                          className="accent-white"
                        />
                        脸修前清显存
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* Active Take Metadata Strip (when detailed params open & take exists) */}
              {detailOpen && activeTake && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5 font-mono text-[10px] text-zinc-400">
                  <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-zinc-200">
                    当前成片 #{takes.findIndex((t) => t.id === activeTake.id) + 1}
                  </span>
                  <span className="rounded bg-white/[0.04] px-1.5 py-0.5">
                    {activeTake.taskType.toUpperCase()}
                  </span>
                  <span className="rounded bg-white/[0.04] px-1.5 py-0.5">
                    {activeTake.width}×{activeTake.height}
                  </span>
                  <span className="rounded bg-white/[0.04] px-1.5 py-0.5">
                    {activeTake.frameCount}f
                  </span>
                  <span className="rounded bg-white/[0.04] px-1.5 py-0.5">
                    seed:{activeTake.seed}
                  </span>
                  {elapsedSec !== null && (
                    <span className="inline-flex items-center gap-1 rounded bg-white/[0.04] px-1.5 py-0.5 text-zinc-300">
                      <Clock className="h-2.5 w-2.5 text-zinc-400" />
                      {formatElapsed(elapsedSec)}
                    </span>
                  )}
                </div>
              )}

              {/* Inline Error */}
              {displayError && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
                  <span className="break-all">{displayError}</span>
                  {displayError.includes("设置") && (
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="nodrag shrink-0 rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-medium text-red-100 hover:bg-red-500/35"
                    >
                      去设置
                    </button>
                  )}
                </div>
              )}

              {/* Bottom Control Bar (Toonflow style) */}
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5">
                <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-zinc-300">
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span className="truncate font-medium">
                    MiniMax H3 · 本地混合涡轮
                  </span>
                  <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                    {(resolved?.resolvedMode || "t2v").toUpperCase()}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setDetailOpen((v) => !v)}
                    className={`nodrag flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[11px] transition-colors ${
                      detailOpen
                        ? "bg-white/12 text-white"
                        : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                    }`}
                    title="点击展开或隐藏详细参数配置"
                  >
                    <span>
                      {params.ratio === "custom"
                        ? `${params.width}×${params.height}`
                        : `${params.ratio} · ${(params.baseResolution || "768p").toUpperCase()}`}{" "}
                      · {params.durationSec}s
                    </span>
                    {detailOpen ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronUp className="h-3 w-3" />
                    )}
                  </button>

                  {isRunning ? (
                    <button
                      type="button"
                      onClick={() => void cancelGeneration(id)}
                      className="nodrag flex h-7 w-7 items-center justify-center rounded-full bg-red-500/90 text-white shadow-lg transition-transform hover:scale-105 hover:bg-red-500"
                      title="中断生成"
                    >
                      <Square className="h-3 w-3 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleGenerate()}
                      className="nodrag flex h-7 w-7 items-center justify-center rounded-full bg-white text-zinc-950 shadow-lg transition-transform hover:scale-105 hover:bg-zinc-200"
                      title="生成视频"
                    >
                      <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : undefined
        }
      >
        {/* Main Clean Preview / Player Surface */}
        <div className="relative flex aspect-video w-full flex-col justify-between overflow-hidden rounded-2xl bg-[#131316]">
          {activeTake ? (
            <video
              key={activeTake.url}
              ref={videoRef}
              src={activeTake.url}
              controls
              loop
              playsInline
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.bottom - e.clientY <= 52) {
                  e.stopPropagation();
                }
              }}
              onMouseDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.bottom - e.clientY <= 52) {
                  e.stopPropagation();
                }
              }}
              className="h-full w-full cursor-grab bg-black object-contain active:cursor-grabbing"
            />
          ) : previewThumb ? (
            <>
              <img
                src={previewThumb}
                alt=""
                className="h-full w-full object-cover opacity-35 blur-[1px]"
                draggable={false}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0f0f12] via-[#0f0f12]/50 to-transparent" />
            </>
          ) : null}

          {/* Clean Overlay Info when idle & no video take */}
          {!activeTake && (
            <div className="relative z-10 flex h-full flex-col justify-between p-4">
              <div className="flex items-center justify-between">
                <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-300">
                  {(resolved?.resolvedMode || "t2v").toUpperCase()}
                </span>
                <span className="font-mono text-[10px] text-zinc-500">
                  {params.durationSec}s · {params.steps}步
                  {params.refine.enabled ? ` · 二采` : ""}
                </span>
              </div>

              <div className="space-y-1">
                <p className="line-clamp-2 text-xs leading-relaxed text-zinc-300">
                  {nodeData.prompt?.trim()
                    ? nodeData.prompt
                    : resolved?.upstreamPrompts.length
                      ? `已接入 ${resolved.upstreamPrompts.length} 组上游提示词`
                      : resolved?.upstreamIdeas.length
                        ? `已接入 ${resolved.upstreamIdeas.length} 组扩写想法，点击顶部「AI 提示词」扩写`
                        : "点击节点展开提示词与生成配置"}
                </p>
              </div>
            </div>
          )}

          {/* Running Progress Overlay */}
          {job && isRunning && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-black/70 px-6 backdrop-blur-sm">
              <div className="flex w-full items-center justify-between text-[11px]">
                <span className="truncate text-zinc-200">{job.stage}</span>
                <span className="shrink-0 pl-2 font-mono text-zinc-300">
                  总进度 {Math.round(job.progress * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/12">
                <div
                  className="h-full rounded-full bg-white transition-all duration-300"
                  style={{ width: `${Math.max(4, job.progress * 100)}%` }}
                />
              </div>
              {runningElapsedSec !== null && (
                <div className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-300">
                  <Clock className="h-3 w-3 text-zinc-400" />
                  <span>{formatElapsed(runningElapsedSec)}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </NodeShell>
    </div>
  );
}
