import { Handle, Position, type NodeProps } from "@xyflow/react";
import { ImagePlus, Trash2, Upload } from "lucide-react";
import { useRef } from "react";
import { api } from "../../lib/api";
import { probeFileMetadata } from "../../lib/frameExtract";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { ImageAssetNodeData } from "../../types/canvas";

export function ImageAssetNode({ id, data, selected }: NodeProps) {
  const nodeData = data as ImageAssetNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    const meta = await probeFileMetadata(file);
    const asset = await api.uploadAsset(file, meta);
    updateNodeData(id, { asset, label: asset.name });
    void refreshAssets();
  };

  const asset = nodeData.asset;

  return (
    <div
      className={`group relative w-56 overflow-hidden rounded-xl border bg-[#131720] shadow-xl transition-colors ${
        selected
          ? "border-emerald-400/70 ring-1 ring-emerald-400/30"
          : "border-white/10 hover:border-white/20"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-white/6 bg-white/[0.02] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: PORT_COLORS.image }}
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
            onClick={() => inputRef.current?.click()}
            className="nodrag rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
            title="替换图片"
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
        onClick={() => !asset && inputRef.current?.click()}
        className="relative flex aspect-video w-full cursor-pointer items-center justify-center bg-[#0b0d12]"
      >
        {asset ? (
          <>
            <img
              src={asset.url}
              alt={nodeData.label}
              className="h-full w-full object-cover"
              draggable={false}
            />
            {asset.width && asset.height ? (
              <span className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 backdrop-blur">
                {asset.width}×{asset.height}
              </span>
            ) : null}
          </>
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-slate-500">
            <ImagePlus className="h-6 w-6" />
            <span className="text-[11px]">点击上传图片</span>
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

      <Handle
        type="source"
        position={Position.Right}
        id="image"
        style={{ backgroundColor: PORT_COLORS.image }}
      />
    </div>
  );
}
