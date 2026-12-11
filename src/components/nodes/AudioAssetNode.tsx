import { Handle, Position, type NodeProps } from "@xyflow/react";
import { FolderOpen, Music, Pause, Play, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { probeFileMetadata } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { AudioAssetNodeData } from "../../types/canvas";
import { NodeShell, ToolbarButton, ToolbarDivider } from "./NodeShell";

const BARS = [
  28, 52, 38, 78, 64, 92, 48, 74, 86, 42, 62, 88, 54, 70, 38, 58, 82, 46, 72,
  36, 56, 40,
];

export function AudioAssetNode({ id, data, selected }: NodeProps) {
  const nodeData = data as AudioAssetNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);
  const setLibraryOpen = useCanvasStore((s) => s.setLibraryOpen);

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
    <NodeShell
      widthClass="w-72"
      icon={<Music className="h-3.5 w-3.5" />}
      label={nodeData.label}
      onLabelChange={(label) => updateNodeData(id, { label })}
      meta={asset?.durationSec ? `${asset.durationSec.toFixed(1)}s` : undefined}
      selected={selected}
      topToolbar={
        <>
          <ToolbarButton
            onClick={() => fileInputRef.current?.click()}
            title="上传或替换音频"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{asset ? "替换音频" : "上传"}</span>
          </ToolbarButton>
          <ToolbarButton
            onClick={() => setLibraryOpen(true)}
            title="打开素材库"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>素材库</span>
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
        <Handle
          type="source"
          position={Position.Right}
          id="audio"
          style={{ borderColor: PORT_COLORS.audio }}
          title="音频输出"
        />
      }
    >
      <div className="flex h-28 items-center justify-center rounded-2xl bg-[#131316] px-4">
        {asset ? (
          <div className="flex w-full items-center gap-3">
            <button
              type="button"
              onClick={togglePlay}
              className="nodrag flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-zinc-950 transition-transform hover:scale-105"
              title={playing ? "暂停" : "播放"}
            >
              {playing ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-0.5 fill-current" />
              )}
            </button>
            <div className="flex h-9 flex-1 items-center gap-[3px]">
              {BARS.map((h, i) => (
                <span
                  key={i}
                  style={{ height: `${h}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    playing
                      ? "animate-pulse bg-amber-400"
                      : "bg-zinc-600/70"
                  }`}
                />
              ))}
            </div>
            <audio ref={audioRef} src={asset.url} className="hidden" />
          </div>
        ) : (
          <div className="flex items-center gap-4 text-xs text-zinc-400">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="nodrag flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>上传</span>
            </button>
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              className="nodrag flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>从素材库选择</span>
            </button>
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
    </NodeShell>
  );
}
