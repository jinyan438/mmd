import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Music, Pause, Play, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { probeFileMetadata } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { AudioAssetNodeData } from "../../types/canvas";

const BARS = [
  32, 56, 44, 82, 68, 94, 52, 76, 88, 46, 64, 90, 58, 72, 42, 60, 84, 50, 74,
  38,
];

export function AudioAssetNode({ id, data, selected }: NodeProps) {
  const nodeData = data as AudioAssetNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onEnded = () => setPlaying(false);
    const onPause = () => setPlaying(false);
    const onPlay = () => setPlaying(true);
    el.addEventListener("ended", onEnded);
    el.addEventListener("pause", onPause);
    el.addEventListener("play", onPlay);
    return () => {
      el.removeEventListener("ended", onEnded);
      el.removeEventListener("pause", onPause);
      el.removeEventListener("play", onPlay);
    };
  }, [nodeData.asset?.url]);

  const handleFile = async (file: File) => {
    const meta = await probeFileMetadata(file);
    const asset = await api.uploadAsset(file, meta);
    updateNodeData(id, { asset, label: asset.name });
    void refreshAssets();
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  };

  const asset = nodeData.asset;

  return (
    <div
      className={`group relative w-60 overflow-hidden rounded-xl border bg-[#131720] shadow-xl transition-colors ${
        selected
          ? "border-amber-400/70 ring-1 ring-amber-400/30"
          : "border-white/10 hover:border-white/20"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-white/6 bg-white/[0.02] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: PORT_COLORS.audio }}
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
            title="替换音频"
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

      <div className="p-2.5">
        {asset ? (
          <div className="flex items-center gap-2.5 rounded-lg bg-[#0b0d12] p-2">
            <button
              type="button"
              onClick={togglePlay}
              className="nodrag flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-300 hover:bg-amber-500/30"
            >
              {playing ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4 translate-x-0.5" />
              )}
            </button>
            <div className="flex h-7 flex-1 items-center gap-[3px]">
              {BARS.map((h, i) => (
                <span
                  key={i}
                  style={{ height: `${h}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    playing ? "animate-pulse bg-amber-400" : "bg-amber-500/40"
                  }`}
                />
              ))}
            </div>
            {asset.durationSec ? (
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {asset.durationSec.toFixed(1)}s
              </span>
            ) : null}
            <audio ref={audioRef} src={asset.url} className="hidden" />
          </div>
        ) : (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex h-14 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0b0d12] text-slate-500 hover:text-slate-300"
          >
            <Music className="h-4 w-4" />
            <span className="text-[11px]">点击上传音频</span>
          </div>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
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
        id="audio"
        style={{ backgroundColor: PORT_COLORS.audio }}
      />
    </div>
  );
}
