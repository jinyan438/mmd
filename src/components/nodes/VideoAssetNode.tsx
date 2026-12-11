import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Film, FolderOpen, Scissors, Sparkles, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../../lib/api";
import { extractVideoFrame, probeFileMetadata } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { VideoAssetNodeData } from "../../types/canvas";
import { AssetPromptPanel } from "./AssetPromptPanel";
import { NodeShell, ToolbarButton, ToolbarDivider } from "./NodeShell";

export function VideoAssetNode({ id, data, selected }: NodeProps) {
  const nodeData = data as VideoAssetNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);
  const setLibraryOpen = useCanvasStore((s) => s.setLibraryOpen);
  const spawnExtractedFrameNode = useCanvasStore(
    (s) => s.spawnExtractedFrameNode
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [extracting, setExtracting] = useState(false);

  const handleFile = async (file: File) => {
    const meta = await probeFileMetadata(file);
    const asset = await api.uploadAsset(file, meta);
    updateNodeData(id, {
      asset,
      label: asset.name,
      boundPrompt: asset.boundPrompt || "",
    });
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
  const boundPrompt =
    typeof nodeData.boundPrompt === "string"
      ? nodeData.boundPrompt
      : asset?.boundPrompt || "";
  const hasBoundPrompt = Boolean(boundPrompt.trim());
  const metaText = asset
    ? [
        asset.width && asset.height ? `${asset.width}×${asset.height}` : "",
        asset.durationSec ? `${asset.durationSec.toFixed(1)}s` : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  return (
    <NodeShell
      widthClass="w-80"
      icon={<Film className="h-3.5 w-3.5" />}
      label={nodeData.label}
      onLabelChange={(label) => updateNodeData(id, { label })}
      meta={metaText}
      selected={selected}
      topToolbar={
        <>
          {asset && (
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
              <ToolbarDivider />
            </>
          )}
          <ToolbarButton
            onClick={() => fileInputRef.current?.click()}
            title="上传或替换视频"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{asset ? "替换视频" : "上传"}</span>
          </ToolbarButton>
          <ToolbarButton
            onClick={() => setLibraryOpen(true, "video")}
            title="打开视频资产库"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>资产库</span>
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
          <Handle
            type="source"
            position={Position.Right}
            id="video"
            style={{ top: "40%", borderColor: PORT_COLORS.video }}
            title="视频输出"
          />
          <Handle
            type="source"
            position={Position.Right}
            id="audio"
            style={{ top: "68%", borderColor: PORT_COLORS.audio }}
            title="音轨输出"
          />
        </>
      }
      bottomPanel={
        selected ? (
          <AssetPromptPanel
            nodeId={id}
            asset={asset}
            boundPrompt={boundPrompt}
            tagHint="<Video N>"
          />
        ) : undefined
      }
    >
      <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-[#131316]">
        {asset ? (
          <>
            <video
              ref={videoRef}
              src={asset.url}
              controls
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
            {hasBoundPrompt && (
              <div
                className="pointer-events-none absolute top-2 right-2 left-2 flex items-center gap-1 rounded-lg bg-black/75 px-2 py-1 text-[10px] text-indigo-200 backdrop-blur-sm"
                title={boundPrompt}
              >
                <Sparkles className="h-2.5 w-2.5 shrink-0 text-indigo-400" />
                <span className="truncate">{boundPrompt}</span>
              </div>
            )}
          </>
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
              onClick={() => setLibraryOpen(true, "video")}
              className="nodrag flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>从资产库选择</span>
            </button>
          </div>
        )}
      </div>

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
    </NodeShell>
  );
}
