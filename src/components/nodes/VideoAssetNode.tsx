import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Film, Scissors, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../../lib/api";
import { extractVideoFrame, probeFileMetadata } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { VideoAssetNodeData } from "../../types/canvas";

export function VideoAssetNode({ id, data, selected }: NodeProps) {
  const nodeData = data as VideoAssetNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);
  const spawnExtractedFrameNode = useCanvasStore(
    (s) => s.spawnExtractedFrameNode
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [extracting, setExtracting] = useState(false);

  const handleFile = async (file: File) => {
    const meta = await probeFileMetadata(file);
    const asset = await api.uploadAsset(file, meta);
    updateNodeData(id, { asset, label: asset.name });
    void refreshAssets();
  };

  const handleExtract = async (mode: "current" | "last") => {
    const vid = videoRef.current;
    if (!vid || extracting) return;
    setExtracting(true);
    try {
      const target =
        mode === "last"
          ? Math.max(0, (vid.duration || 0) - 0.05)
          : vid.currentTime;
      const asset = await extractVideoFrame(
        vid,
        target,
        `${nodeData.label.replace(/\.[^.]+$/, "")}_${mode}`
      );
      spawnExtractedFrameNode(id, asset);
    } finally {
      setExtracting(false);
    }
  };

  const asset = nodeData.asset;

  return (
    <div
      className={`group relative w-64 overflow-hidden rounded-xl border bg-[#131720] shadow-xl transition-colors ${
        selected
          ? "border-violet-400/70 ring-1 ring-violet-400/30"
          : "border-white/10 hover:border-white/20"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-white/6 bg-white/[0.02] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: PORT_COLORS.video }}
          />
          <input
            value={nodeData.label}
            onChange={(e) => updateNodeData(id, { label: e.target.value })}
            className="nodrag min-w-0 flex-1 truncate bg-transparent text-xs font-medium text-slate-200 outline-none focus:text-white"
          />
        </div>
        <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="nodrag rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            title="替换视频"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteNode(id)}
            className="nodrag rounded p-1 text-slate-400 hover:bg-red-500/20 hover:text-red-300"
            title="删除"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        onClick={() => !asset && fileInputRef.current?.click()}
        className="relative flex aspect-video w-full items-center justify-center bg-[#0b0d12]"
      >
        {asset ? (
          <video
            ref={videoRef}
            src={asset.url}
            controls
            playsInline
            className="nodrag h-full w-full object-contain"
          />
        ) : (
          <div className="flex cursor-pointer flex-col items-center gap-1.5 text-slate-500">
            <Film className="h-6 w-6" />
            <span className="text-[11px]">点击上传视频</span>
          </div>
        )}
      </div>

      {asset && (
        <div className="flex items-center justify-between gap-1.5 border-t border-white/6 px-2.5 py-1.5">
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
          {asset.durationSec ? (
            <span className="font-mono text-[10px] text-slate-400">
              {asset.durationSec.toFixed(1)}s
            </span>
          ) : null}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = "";
        }}
      />

      <Handle
        type="source"
        position={Position.Right}
        id="video"
        style={{ top: "42%", backgroundColor: PORT_COLORS.video }}
        title="视频输出"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="audio"
        style={{ top: "72%", backgroundColor: PORT_COLORS.audio }}
        title="音轨输出"
      />
    </div>
  );
}
