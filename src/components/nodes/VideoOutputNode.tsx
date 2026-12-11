import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  Clock,
  Download,
  Film,
  Info,
  Scissors,
  Trash2,
} from "lucide-react";
import { useRef, useState } from "react";
import { extractVideoFrame } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import type { TakeRecord } from "../../shared/types";
import { useCanvasStore } from "../../store/canvasStore";
import type { VideoOutputNodeData } from "../../types/canvas";
import { NodeShell, ToolbarButton, ToolbarDivider } from "./NodeShell";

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
  const [infoOpen, setInfoOpen] = useState(false);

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
    <NodeShell
      widthClass="w-[340px]"
      icon={<Film className="h-3.5 w-3.5" />}
      label={nodeData.label}
      onLabelChange={(label) => updateNodeData(id, { label })}
      meta={
        activeTake
          ? `${activeTake.width}×${activeTake.height}`
          : undefined
      }
      selected={selected}
      topToolbar={
        <>
          {nodeData.takes.length > 1 && (
            <>
              <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
                {nodeData.takes.map((t, idx) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => updateNodeData(id, { activeTakeId: t.id })}
                    className={`nodrag rounded-md px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                      t.id === activeTake?.id
                        ? "bg-white text-zinc-950 font-semibold"
                        : "text-zinc-400 hover:text-white"
                    }`}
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
                title="截取尾帧为图片节点"
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>截尾帧</span>
              </ToolbarButton>
              <a
                href={activeTake.url}
                download={`H3_${activeTake.taskType}_${activeTake.seed}.mp4`}
                className="nodrag flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                title="下载视频"
              >
                <Download className="h-3.5 w-3.5" />
                <span>下载</span>
              </a>
              <ToolbarButton
                active={infoOpen}
                onClick={() => setInfoOpen((v) => !v)}
                title="查看生成参数"
              >
                <Info className="h-3.5 w-3.5" />
              </ToolbarButton>
              <ToolbarDivider />
            </>
          )}
          <ToolbarButton
            danger
            onClick={() => deleteNode(id)}
            title="删除节点"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </ToolbarButton>
        </>
      }
      bottomPanel={
        selected && infoOpen && activeTake ? (
          <div className="w-[340px] rounded-xl border border-white/[0.1] bg-[#18181c]/95 px-3 py-2 text-[11px] text-zinc-400 shadow-2xl backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
              <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-zinc-200">
                {activeTake.taskType.toUpperCase()}
              </span>
              <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5">
                {activeTake.width}×{activeTake.height}
              </span>
              <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5">
                {activeTake.frameCount}f
              </span>
              <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5">
                seed:{activeTake.seed}
              </span>
              {elapsedSec !== null && (
                <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.05] px-1.5 py-0.5 text-zinc-300">
                  <Clock className="h-2.5 w-2.5 text-zinc-400" />
                  {formatElapsed(elapsedSec)}
                </span>
              )}
            </div>
          </div>
        ) : undefined
      }
      handles={
        <>
          <Handle
            type="target"
            position={Position.Left}
            id="videoIn"
            style={{ borderColor: PORT_COLORS.video }}
          />
          <Handle
            type="source"
            position={Position.Right}
            id="video"
            style={{ borderColor: PORT_COLORS.video }}
            title="串联至下游导演台"
          />
        </>
      }
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-[#131316]">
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
            className="h-full w-full cursor-grab object-contain active:cursor-grabbing"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-600">
            等待生成
          </div>
        )}
      </div>
    </NodeShell>
  );
}
