import { Handle, Position, type NodeProps } from "@xyflow/react";
import { FolderOpen, Image as ImageIcon, Trash2, Upload } from "lucide-react";
import { useRef } from "react";
import { api } from "../../lib/api";
import { probeFileMetadata } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { ImageAssetNodeData } from "../../types/canvas";
import { NodeShell, ToolbarButton, ToolbarDivider } from "./NodeShell";

export function ImageAssetNode({ id, data, selected }: NodeProps) {
  const nodeData = data as ImageAssetNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);
  const setLibraryOpen = useCanvasStore((s) => s.setLibraryOpen);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    const meta = await probeFileMetadata(file);
    const asset = await api.uploadAsset(file, meta);
    updateNodeData(id, { asset, label: asset.name });
    void refreshAssets();
  };

  const asset = nodeData.asset;

  return (
    <NodeShell
      widthClass="w-72"
      icon={<ImageIcon className="h-3.5 w-3.5" />}
      label={nodeData.label}
      onLabelChange={(label) => updateNodeData(id, { label })}
      meta={
        asset?.width && asset?.height
          ? `${asset.width}×${asset.height}`
          : undefined
      }
      selected={selected}
      topToolbar={
        <>
          <ToolbarButton
            onClick={() => inputRef.current?.click()}
            title="上传或替换图片"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{asset ? "替换图片" : "上传"}</span>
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
          id="image"
          style={{ borderColor: PORT_COLORS.image }}
          title="图片输出"
        />
      }
    >
      <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl bg-[#131316]">
        {asset ? (
          <img
            src={asset.url}
            alt={nodeData.label}
            className="h-full w-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="flex items-center gap-4 text-xs text-zinc-400">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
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
        ref={inputRef}
        type="file"
        accept="image/*"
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
