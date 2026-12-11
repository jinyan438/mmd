import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Clock, Download, Scissors, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { extractVideoFrame } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { TakeRecord } from "../../shared/types";
import type { VideoOutputNodeData } from "../../types/canvas";

function resolveTakeElapsedSec(take: TakeRecord | undefined): number | null {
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

export function VideoOutputNode({ id, data, selected }: NodeProps) {
  const nodeData = data as VideoOutputNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const spawnExtractedFrameNode = useCanvasStore(
    (s) => s.spawnExtractedFrameNode
  );
  const videoRef = useRef<HTMLVideoElement>(null);
  const [extracting, setExtracting] = useState(false);

  const activeTake =
    nodeData.takes.find((t) => t.id === nodeData.activeTakeId) ??
    nodeData.takes[nodeData.takes.length - 1];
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

  return (
    <div
      className={`group relative w-80 overflow-hidden rounded-2xl border bg-[#131720] shadow-2xl transition-colors ${
        selected
          ? "border-violet-400/75 ring-1 ring-violet-400/30"
          : "border-white/10 hover:border-white/20"
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        id="videoIn"
        style={{ backgroundColor: PORT_COLORS.video }}
      />

      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/6 bg-white/[0.025] px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: PORT_COLORS.video }}
          />
          <input
            value={nodeData.label}
            onChange={(e) => updateNodeData(id, { label: e.target.value })}
            className="nodrag min-w-0 flex-1 truncate bg-transparent text-xs font-semibold text-white outline-none"
          />
        </div>

        <div className="flex items-center gap-1">
          {nodeData.takes.length > 0 && (
            <div className="flex items-center gap-0.5 rounded-md bg-[#0b0d12] p-0.5">
              {nodeData.takes.map((t, idx) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => updateNodeData(id, { activeTakeId: t.id })}
                  className={`nodrag rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    t.id === activeTake?.id
                      ? "bg-violet-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  #{idx + 1}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => deleteNode(id)}
            className="nodrag rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-red-500/20 hover:text-red-300 group-hover:opacity-100"
            title="删除"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Player */}
      <div className="relative aspect-video w-full bg-[#0b0d12]">
        {activeTake ? (
          <video
            key={activeTake.url}
            ref={videoRef}
            src={activeTake.url}
            controls
            loop
            playsInline
            className="nodrag h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-slate-600">
            等待生成
          </div>
        )}
      </div>

      {/* Footer Metadata + Quick Actions */}
      {activeTake && (
        <div className="space-y-2 border-t border-white/6 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-400">
            <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-violet-300">
              {activeTake.taskType.toUpperCase()}
            </span>
            <span className="rounded bg-white/5 px-1.5 py-0.5">
              {activeTake.width}×{activeTake.height}
            </span>
            <span className="rounded bg-white/5 px-1.5 py-0.5">
              {activeTake.frameCount}f
            </span>
            <span className="rounded bg-white/5 px-1.5 py-0.5">
              seed:{activeTake.seed}
            </span>
            {elapsedSec !== null && (
              <span
                className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-slate-300"
                title={`生成耗时 ${elapsedSec.toFixed(1)} 秒`}
              >
                <Clock className="h-2.5 w-2.5 text-slate-400" />
                {formatElapsed(elapsedSec)}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={extracting}
                onClick={() => void handleExtract("current")}
                className="nodrag flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-emerald-500/15 hover:text-emerald-300 disabled:opacity-50"
              >
                <Scissors className="h-3 w-3" />
                截当前帧
              </button>
              <button
                type="button"
                disabled={extracting}
                onClick={() => void handleExtract("last")}
                className="nodrag flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-emerald-500/15 hover:text-emerald-300 disabled:opacity-50"
              >
                <Scissors className="h-3 w-3" />
                截尾帧
              </button>
            </div>
            <a
              href={activeTake.url}
              download={`H3_${activeTake.taskType}_${activeTake.seed}.mp4`}
              className="nodrag flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <Download className="h-3 w-3" />
              下载
            </a>
          </div>
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        id="video"
        style={{ backgroundColor: PORT_COLORS.video }}
        title="串联至下游导演台"
      />
    </div>
  );
}
