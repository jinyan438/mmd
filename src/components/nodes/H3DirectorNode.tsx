import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  ChevronLeft,
  ChevronRight,
  Dices,
  Film,
  Music,
  Play,
  Settings2,
  Square,
  Trash2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import {
  durationToMinimaxFramesClient,
  PORT_COLORS,
  resolveDirectorInputs,
} from "../../lib/graphResolver";
import type { TaskMode } from "../../shared/types";
import { useCanvasStore } from "../../store/canvasStore";
import type { DirectorNodeData } from "../../types/canvas";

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
  { id: "prompt", label: "提示词", color: PORT_COLORS.prompt, top: 64 },
  { id: "startFrame", label: "首帧", color: PORT_COLORS.image, top: 102 },
  { id: "endFrame", label: "尾帧", color: PORT_COLORS.image, top: 140 },
  { id: "refImages", label: "参考图", color: PORT_COLORS.image, top: 178 },
  { id: "refVideos", label: "参考视频", color: PORT_COLORS.video, top: 216 },
  { id: "refAudios", label: "参考音频", color: PORT_COLORS.audio, top: 254 },
] as const;

export function H3DirectorNode({ id, data, selected }: NodeProps) {
  const nodeData = data as DirectorNodeData;
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const job = useCanvasStore((s) => s.jobsByNodeId[id]);
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const reorderDirectorRef = useCanvasStore((s) => s.reorderDirectorRef);
  const startGeneration = useCanvasStore((s) => s.startGeneration);
  const cancelGeneration = useCanvasStore((s) => s.cancelGeneration);

  const [advOpen, setAdvOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const resolved = useMemo(() => {
    const selfNode = nodes.find((n) => n.id === id);
    if (!selfNode) return null;
    return resolveDirectorInputs(selfNode, nodes, edges);
  }, [id, nodes, edges]);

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

  const insertTagAtCursor = (tag: string) => {
    const el = textareaRef.current;
    const current = nodeData.prompt || "";
    if (!el) {
      updateNodeData(id, {
        prompt: current ? `${current} ${tag}` : tag,
      });
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const padLeft = before && !/\s$/.test(before) ? " " : "";
    const padRight = after && !/^\s/.test(after) ? " " : "";
    const next = `${before}${padLeft}${tag}${padRight}${after}`;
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

  return (
    <div
      className={`group relative w-[410px] rounded-2xl border bg-[#131720] shadow-2xl transition-colors ${
        selected
          ? "border-indigo-400/75 ring-1 ring-indigo-400/30"
          : "border-white/10 hover:border-white/20"
      }`}
    >
      {/* Left typed handles */}
      {HANDLE_SPECS.map((h) => (
        <div
          key={h.id}
          style={{ top: h.top }}
          className="pointer-events-none absolute -left-[1px] z-10 flex items-center"
        >
          <Handle
            type="target"
            position={Position.Left}
            id={h.id}
            style={{
              backgroundColor: h.color,
              position: "relative",
              left: 0,
              top: 0,
              transform: "translateX(-50%)",
              pointerEvents: "all",
            }}
          />
          <span className="-ml-1 rounded bg-[#0b0d12]/85 px-1 py-0.5 text-[10px] font-medium text-slate-400 backdrop-blur">
            {h.label}
          </span>
        </div>
      ))}

      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/6 bg-white/[0.025] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-400 shadow-[0_0_8px_rgba(129,140,248,0.7)]" />
          <input
            value={nodeData.label}
            onChange={(e) => updateNodeData(id, { label: e.target.value })}
            className="nodrag min-w-0 flex-1 truncate bg-transparent text-sm font-semibold text-white outline-none"
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-md bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-indigo-300">
            {(resolved?.resolvedMode || "t2v").toUpperCase()}
          </span>
          <select
            value={nodeData.taskMode}
            onChange={(e) =>
              updateNodeData(id, { taskMode: e.target.value as TaskMode })
            }
            className="nodrag rounded-md border border-white/10 bg-[#0b0d12] px-1.5 py-0.5 text-[11px] text-slate-300 outline-none focus:border-indigo-400/60"
          >
            {Object.entries(MODE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => deleteNode(id)}
            className="nodrag rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-red-500/20 hover:text-red-300 group-hover:opacity-100"
            title="删除节点"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body with left clearance for handle labels */}
      <div className="space-y-2.5 py-3 pr-3.5 pl-16">
        {/* Connected Reference Chip Bar */}
        {hasAnyChips && resolved && (
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-white/6 bg-[#0b0d12]/80 p-1.5">
            {resolved.startFrame &&
              (resolved.startFrame.asset.kind === "video" ? (
                <div
                  className="flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/15 px-1.5 py-1"
                  title={`自动取「${resolved.startFrame.label}」尾帧作为首帧`}
                >
                  <Film className="h-3 w-3 text-violet-300" />
                  <span className="text-[10px] font-medium text-violet-200">
                    首帧·尾帧续写
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 pr-1.5">
                  <img
                    src={resolved.startFrame.asset.url}
                    alt=""
                    className="h-6 w-6 rounded-l-lg object-cover"
                  />
                  <span className="text-[10px] font-medium text-emerald-300">
                    首帧
                  </span>
                </div>
              ))}
            {!resolved.startFrame && resolved.startFramePending && (
              <div className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-1.5 py-1">
                <Film className="h-3 w-3 text-amber-300" />
                <span className="text-[10px] font-medium text-amber-200">
                  首帧·待生成
                </span>
              </div>
            )}
            {resolved.endFrame &&
              (resolved.endFrame.asset.kind === "video" ? (
                <div
                  className="flex items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/15 px-1.5 py-1"
                  title={`自动取「${resolved.endFrame.label}」首帧作为尾帧`}
                >
                  <Film className="h-3 w-3 text-violet-300" />
                  <span className="text-[10px] font-medium text-violet-200">
                    尾帧·视频首帧
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 pr-1.5">
                  <img
                    src={resolved.endFrame.asset.url}
                    alt=""
                    className="h-6 w-6 rounded-l-lg object-cover"
                  />
                  <span className="text-[10px] font-medium text-emerald-300">
                    尾帧
                  </span>
                </div>
              ))}
            {!resolved.endFrame && resolved.endFramePending && (
              <div className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-1.5 py-1">
                <Film className="h-3 w-3 text-amber-300" />
                <span className="text-[10px] font-medium text-amber-200">
                  尾帧·待生成
                </span>
              </div>
            )}
            {resolved.refImages.map((item, idx) => (
              <div
                key={item.edgeId}
                className="flex items-center gap-1 rounded-lg border border-emerald-500/25 bg-white/5 pr-1"
              >
                <button
                  type="button"
                  onClick={() => insertTagAtCursor(`<Picture ${idx + 1}>`)}
                  className="nodrag flex items-center gap-1 text-left hover:opacity-85"
                  title="点击插入标签到提示词"
                >
                  <img
                    src={item.asset.url}
                    alt=""
                    className="h-6 w-6 rounded-l-lg object-cover"
                  />
                  <span className="font-mono text-[10px] text-emerald-300">
                    P{idx + 1}
                  </span>
                </button>
                {resolved.refImages.length > 1 && (
                  <div className="flex items-center">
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
                      className="nodrag text-slate-400 hover:text-white disabled:opacity-25"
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
                      className="nodrag text-slate-400 hover:text-white disabled:opacity-25"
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
                className="flex items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/10 px-1.5 py-1"
              >
                <button
                  type="button"
                  onClick={() => insertTagAtCursor(`<Video ${idx + 1}>`)}
                  className="nodrag flex items-center gap-1 font-mono text-[10px] text-violet-300 hover:opacity-85"
                  title="点击插入标签到提示词"
                >
                  <Film className="h-3 w-3" />
                  V{idx + 1}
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
                      className="nodrag text-slate-400 hover:text-white disabled:opacity-25"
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
                      className="nodrag text-slate-400 hover:text-white disabled:opacity-25"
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
                className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-1.5 py-1"
              >
                <button
                  type="button"
                  onClick={() => insertTagAtCursor(`<Audio ${idx + 1}>`)}
                  className="nodrag flex items-center gap-1 font-mono text-[10px] text-amber-300 hover:opacity-85"
                  title="点击插入标签到提示词"
                >
                  <Music className="h-3 w-3" />
                  A{idx + 1}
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
                      className="nodrag text-slate-400 hover:text-white disabled:opacity-25"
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
                      className="nodrag text-slate-400 hover:text-white disabled:opacity-25"
                    >
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Prompt Input */}
        <div className="relative">
          <textarea
            ref={textareaRef}
            value={nodeData.prompt}
            onChange={(e) => updateNodeData(id, { prompt: e.target.value })}
            placeholder={
              resolved?.upstreamPrompts.length
                ? `已串联 ${resolved.upstreamPrompts.length} 组上游提示词，可在此追加镜头描述...`
                : "输入视频提示词（点击上方标签可插入 <Picture N> / <Video N> / <Audio N>）"
            }
            rows={4}
            className="nodrag nowheel w-full resize-none rounded-xl border border-white/8 bg-[#0b0d12] p-2.5 text-xs leading-relaxed text-slate-100 placeholder-slate-600 outline-none focus:border-indigo-400/60"
          />
          <span className="pointer-events-none absolute right-2 bottom-2 font-mono text-[10px] text-slate-600">
            {(resolved?.combinedPrompt || "").length}
          </span>
        </div>

        {/* Compact Parameter Strip */}
        <div className="grid grid-cols-4 gap-1.5">
          <div className="rounded-lg border border-white/6 bg-[#0b0d12] px-2 py-1">
            <div className="text-[10px] text-slate-500">画幅</div>
            <select
              value={params.ratio}
              onChange={(e) =>
                updateParams({
                  ratio: e.target.value as DirectorNodeData["params"]["ratio"],
                })
              }
              className="nodrag w-full bg-transparent text-xs font-medium text-slate-200 outline-none"
            >
              <option value="16:9">16:9</option>
              <option value="9:16">9:16</option>
              <option value="1:1">1:1</option>
              <option value="custom">自定义</option>
            </select>
          </div>

          <div className="rounded-lg border border-white/6 bg-[#0b0d12] px-2 py-1">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>时长</span>
              <span className="font-mono text-indigo-300">{alignedFrames}f</span>
            </div>
            <select
              value={params.durationSec}
              onChange={(e) =>
                updateParams({ durationSec: Number(e.target.value) })
              }
              className="nodrag w-full bg-transparent text-xs font-medium text-slate-200 outline-none"
            >
              {[4, 5, 6, 7, 8, 9, 10, 12, 15].map((sec) => (
                <option key={sec} value={sec}>
                  {sec}s
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-white/6 bg-[#0b0d12] px-2 py-1">
            <div className="text-[10px] text-slate-500">步数</div>
            <input
              type="number"
              min={1}
              max={100}
              value={params.steps}
              onChange={(e) =>
                updateParams({ steps: Math.max(1, Number(e.target.value) || 8) })
              }
              className="nodrag w-full bg-transparent font-mono text-xs font-medium text-slate-200 outline-none"
            />
          </div>

          <div className="rounded-lg border border-white/6 bg-[#0b0d12] px-2 py-1">
            <div className="flex items-center justify-between text-[10px] text-slate-500">
              <span>种子</span>
              <button
                type="button"
                onClick={() => updateParams({ seed: -1 })}
                className="nodrag text-slate-400 hover:text-indigo-300"
                title="随机种子 (-1)"
              >
                <Dices className="h-3 w-3" />
              </button>
            </div>
            <input
              type="number"
              min={-1}
              value={params.seed}
              onChange={(e) => updateParams({ seed: Number(e.target.value) })}
              className="nodrag w-full bg-transparent font-mono text-xs font-medium text-slate-200 outline-none"
            />
          </div>
        </div>

        {/* Custom dimensions row */}
        {params.ratio === "custom" && (
          <div className="grid grid-cols-2 gap-1.5">
            <div className="flex items-center justify-between rounded-lg border border-white/6 bg-[#0b0d12] px-2 py-1">
              <span className="text-[10px] text-slate-500">宽</span>
              <input
                type="number"
                step={32}
                min={256}
                max={2048}
                value={params.width}
                onChange={(e) =>
                  updateParams({ width: Number(e.target.value) || 1376 })
                }
                className="nodrag w-20 bg-transparent text-right font-mono text-xs text-slate-200 outline-none"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/6 bg-[#0b0d12] px-2 py-1">
              <span className="text-[10px] text-slate-500">高</span>
              <input
                type="number"
                step={32}
                min={256}
                max={2048}
                value={params.height}
                onChange={(e) =>
                  updateParams({ height: Number(e.target.value) || 768 })
                }
                className="nodrag w-20 bg-transparent text-right font-mono text-xs text-slate-200 outline-none"
              />
            </div>
          </div>
        )}

        {/* Advanced Drawer */}
        {advOpen && (
          <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0d12]/90 p-2.5 text-[11px]">
            <div className="grid grid-cols-3 gap-1.5">
              <label className="block">
                <span className="text-[10px] text-slate-500">CFG</span>
                <input
                  type="number"
                  step={0.1}
                  value={params.cfg}
                  onChange={(e) =>
                    updateParams({ cfg: Number(e.target.value) })
                  }
                  className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 font-mono text-slate-200 outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">Shift V</span>
                <input
                  type="number"
                  step={0.5}
                  value={params.shiftVideo}
                  onChange={(e) =>
                    updateParams({ shiftVideo: Number(e.target.value) })
                  }
                  className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 font-mono text-slate-200 outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">Shift A</span>
                <input
                  type="number"
                  step={0.5}
                  value={params.shiftAudio}
                  onChange={(e) =>
                    updateParams({ shiftAudio: Number(e.target.value) })
                  }
                  className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 font-mono text-slate-200 outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="block">
                <span className="text-[10px] text-slate-500">Sampler</span>
                <select
                  value={params.sampler}
                  onChange={(e) => updateParams({ sampler: e.target.value })}
                  className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 text-slate-200 outline-none"
                >
                  <option value="euler">euler</option>
                  <option value="euler_ancestral">euler_a</option>
                  <option value="dpmpp_2m">dpmpp_2m</option>
                  <option value="res_multistep">res_multistep</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">Scheduler</span>
                <select
                  value={params.scheduler}
                  onChange={(e) => updateParams({ scheduler: e.target.value })}
                  className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 text-slate-200 outline-none"
                >
                  <option value="simple">simple</option>
                  <option value="normal">normal</option>
                  <option value="sgm_uniform">sgm_uniform</option>
                  <option value="beta">beta</option>
                </select>
              </label>
              {params.ratio !== "custom" ? (
                <label className="block">
                  <span className="text-[10px] text-slate-500">一采底分</span>
                  <select
                    value={params.baseResolution || "768p"}
                    onChange={(e) =>
                      updateParams({
                        baseResolution: e.target.value as "480p" | "768p",
                      })
                    }
                    className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 text-slate-200 outline-none"
                  >
                    <option value="768p">768P</option>
                    <option value="480p">480P</option>
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="text-[10px] text-slate-500">RefMax</span>
                  <input
                    type="number"
                    step={32}
                    value={params.refMaxSize}
                    onChange={(e) =>
                      updateParams({ refMaxSize: Number(e.target.value) || 1376 })
                    }
                    className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 font-mono text-slate-200 outline-none"
                  />
                </label>
              )}
            </div>

            {/* 3D Refine 二采 */}
            <div className="space-y-1.5 border-t border-white/6 pt-2">
              <div className="flex items-center justify-between">
                <label className="nodrag flex cursor-pointer items-center gap-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={params.refine.enabled}
                    onChange={(e) => updateRefine({ enabled: e.target.checked })}
                    className="accent-indigo-500"
                  />
                  <span>3D 隐空间二采</span>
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
                    className="nodrag rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 text-[10px] text-slate-300 outline-none"
                  >
                    <option value="upscale">放大二采</option>
                    <option value="refine">同分精修</option>
                    <option value="latent_upscale">仅3D放大</option>
                  </select>
                )}
              </div>

              {params.refine.enabled && (
                <>
                  <div className="grid grid-cols-3 gap-1.5">
                    {params.refine.mode !== "refine" && (
                      <label className="block">
                        <span className="text-[10px] text-slate-500">目标像素</span>
                        <select
                          value={params.refine.megapixels}
                          onChange={(e) =>
                            updateRefine({ megapixels: Number(e.target.value) })
                          }
                          className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 font-mono text-slate-200 outline-none"
                        >
                          <option value={1.0}>1.0MP</option>
                          <option value={1.5}>1.5MP</option>
                          <option value={1.8}>1.8MP</option>
                          <option value={2.0}>2.0MP</option>
                        </select>
                      </label>
                    )}
                    <label className="block">
                      <span className="text-[10px] text-slate-500">二采采样</span>
                      <select
                        value={params.refine.sampler}
                        onChange={(e) =>
                          updateRefine({ sampler: e.target.value })
                        }
                        className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 text-slate-200 outline-none"
                      >
                        <option value="euler">euler</option>
                        <option value="res_multistep">res_multistep</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">轮次</span>
                      <input
                        type="number"
                        min={1}
                        max={4}
                        value={params.refine.passes}
                        onChange={(e) =>
                          updateRefine({
                            passes: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 font-mono text-slate-200 outline-none"
                      />
                    </label>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-slate-500">Sigmas</span>
                      <div className="flex items-center gap-1">
                        {[
                          { label: "海螺3步", val: "0.85, 0.7250, 0.4219, 0.0" },
                          { label: "轻修3步", val: "0.65, 0.45, 0.22, 0.0" },
                          { label: "深修4步", val: "0.88, 0.72, 0.48, 0.22, 0.0" },
                        ].map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => updateRefine({ sigmas: p.val })}
                            className={`nodrag rounded px-1.5 py-0.5 text-[9px] transition-colors ${
                              params.refine.sigmas === p.val
                                ? "bg-indigo-600 text-white"
                                : "bg-[#131720] text-slate-400 hover:text-white"
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      value={params.refine.sigmas}
                      onChange={(e) => updateRefine({ sigmas: e.target.value })}
                      className="nodrag w-full rounded border border-white/8 bg-[#131720] px-1.5 py-1 font-mono text-[10px] text-slate-200 outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-slate-400">
                    <label className="nodrag flex cursor-pointer items-center gap-1">
                      <input
                        type="checkbox"
                        checked={params.refine.skipFl2v}
                        onChange={(e) =>
                          updateRefine({ skipFl2v: e.target.checked })
                        }
                        className="accent-indigo-500"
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
                        className="accent-indigo-500"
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
                        className="accent-indigo-500"
                      />
                      空间分块
                    </label>
                  </div>
                </>
              )}
            </div>

            {/* SelfLift 渐进一采 */}
            <div className="space-y-1.5 border-t border-white/6 pt-2">
              <div className="flex items-center justify-between">
                <label className="nodrag flex cursor-pointer items-center gap-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={params.selfLift.enabled}
                    onChange={(e) =>
                      updateSelfLift({ enabled: e.target.checked })
                    }
                    className="accent-indigo-500"
                  />
                  <span>SelfLift 渐进一采</span>
                </label>
                {params.selfLift.enabled && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={params.selfLift.lowresScale}
                      onChange={(e) =>
                        updateSelfLift({ lowresScale: Number(e.target.value) })
                      }
                      className="nodrag rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 outline-none"
                    >
                      <option value={0.5}>0.5x</option>
                      <option value={0.6}>0.6x</option>
                      <option value={0.75}>0.75x</option>
                    </select>
                    <select
                      value={params.selfLift.highresSteps}
                      onChange={(e) =>
                        updateSelfLift({ highresSteps: Number(e.target.value) })
                      }
                      className="nodrag rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 outline-none"
                    >
                      <option value={2}>收尾2步</option>
                      <option value={3}>收尾3步</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-white/6 pt-2">
              <div className="flex items-center justify-between">
                <label className="nodrag flex cursor-pointer items-center gap-1.5 text-slate-200">
                  <input
                    type="checkbox"
                    checked={params.faceRefine.enabled}
                    onChange={(e) =>
                      updateFaceRefine({ enabled: e.target.checked })
                    }
                    className="accent-indigo-500"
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
                    className="nodrag rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 text-[10px] text-slate-300 outline-none"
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
                    <span className="text-[10px] text-slate-500">Denoise</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      max={1}
                      value={params.faceRefine.denoise}
                      onChange={(e) =>
                        updateFaceRefine({ denoise: Number(e.target.value) })
                      }
                      className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 font-mono text-slate-200 outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-500">Conf</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.05}
                      max={1}
                      value={params.faceRefine.confidence}
                      onChange={(e) =>
                        updateFaceRefine({ confidence: Number(e.target.value) })
                      }
                      className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 font-mono text-slate-200 outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[10px] text-slate-500">Steps</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={params.faceRefine.steps}
                      onChange={(e) =>
                        updateFaceRefine({
                          steps: Math.max(1, Number(e.target.value) || 8),
                        })
                      }
                      className="nodrag mt-0.5 w-full rounded border border-white/8 bg-[#131720] px-1.5 py-0.5 font-mono text-slate-200 outline-none"
                    />
                  </label>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 border-t border-white/6 pt-2 text-[10px] text-slate-400">
              <label className="nodrag flex cursor-pointer items-center gap-1">
                <input
                  type="checkbox"
                  checked={params.clearVramBetweenSegments}
                  onChange={(e) =>
                    updateParams({
                      clearVramBetweenSegments: e.target.checked,
                    })
                  }
                  className="accent-indigo-500"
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
                  className="accent-indigo-500"
                />
                脸修前清显存
              </label>
            </div>
          </div>
        )}

        {/* Inline Error */}
        {displayError && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
            {displayError}
          </div>
        )}

        {/* Progress Bar */}
        {job && isRunning && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-indigo-300">{job.stage}</span>
              <span className="font-mono text-slate-400">
                {Math.round(job.progress * 100)}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
              <div
                className="h-full rounded-full bg-indigo-500 transition-all duration-300"
                style={{ width: `${Math.max(4, job.progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => setAdvOpen((v) => !v)}
            className={`nodrag flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
              advOpen
                ? "border-indigo-400/50 bg-indigo-500/15 text-indigo-200"
                : "border-white/8 bg-[#0b0d12] text-slate-400 hover:text-white"
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>高级</span>
          </button>

          <button
            type="button"
            onClick={() => updateRefine({ enabled: !params.refine.enabled })}
            className={`nodrag rounded-lg border px-2 py-1.5 font-mono text-[11px] transition-colors ${
              params.refine.enabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-white/8 bg-[#0b0d12] text-slate-500 hover:text-slate-300"
            }`}
            title="点击开关 3D 隐空间二采"
          >
            {params.refine.enabled
              ? params.refine.mode === "refine"
                ? "二采·精修"
                : `二采·${params.refine.megapixels}MP`
              : "二采关"}
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={() => void cancelGeneration(id)}
              className="nodrag flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/30"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              中断生成
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleGenerate()}
              className="nodrag flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              生成视频
            </button>
          )}
        </div>
      </div>

      {/* Right output handle */}
      <Handle
        type="source"
        position={Position.Right}
        id="video"
        style={{ backgroundColor: PORT_COLORS.video }}
        title="成片视频输出"
      />
    </div>
  );
}
