import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Trash2 } from "lucide-react";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { PromptNoteNodeData } from "../../types/canvas";

export function PromptNoteNode({ id, data, selected }: NodeProps) {
  const nodeData = data as PromptNoteNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);

  return (
    <div
      className={`group relative w-64 overflow-hidden rounded-xl border bg-[#131720] shadow-xl transition-colors ${
        selected
          ? "border-sky-400/70 ring-1 ring-sky-400/30"
          : "border-white/10 hover:border-white/20"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-white/6 bg-white/[0.02] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: PORT_COLORS.prompt }}
          />
          <input
            value={nodeData.label}
            onChange={(e) => updateNodeData(id, { label: e.target.value })}
            className="nodrag min-w-0 flex-1 truncate bg-transparent text-xs font-medium text-slate-200 outline-none focus:text-white"
          />
        </div>
        <button
          type="button"
          onClick={() => deleteNode(id)}
          className="nodrag rounded p-1 text-slate-400 opacity-0 transition-opacity hover:bg-red-500/20 hover:text-red-300 group-hover:opacity-100"
          title="删除"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="p-2">
        <textarea
          value={nodeData.text}
          onChange={(e) => updateNodeData(id, { text: e.target.value })}
          placeholder="输入场景、运镜或角色提示词..."
          rows={4}
          className="nodrag nowheel w-full resize-none rounded-lg border border-white/6 bg-[#0b0d12] p-2 text-xs leading-relaxed text-slate-200 placeholder-slate-600 outline-none focus:border-sky-500/50"
        />
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="prompt"
        style={{ backgroundColor: PORT_COLORS.prompt }}
      />
    </div>
  );
}
