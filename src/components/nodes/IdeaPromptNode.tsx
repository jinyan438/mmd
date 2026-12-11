import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Eraser, Lightbulb, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { IdeaPromptNodeData } from "../../types/canvas";
import { NodeShell, ToolbarButton, ToolbarDivider } from "./NodeShell";

export function IdeaPromptNode({ id, data, selected }: NodeProps) {
  const nodeData = data as IdeaPromptNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const storeText = useCanvasStore((s) => {
    const found = s.nodes.find((n) => n.id === id);
    return found?.type === "ideaPrompt"
      ? ((found.data as IdeaPromptNodeData).text ?? "")
      : "";
  });
  const [draftText, setDraftText] = useState(storeText);
  const isComposingRef = useRef(false);

  useEffect(() => {
    if (!isComposingRef.current && storeText !== draftText) {
      setDraftText(storeText);
    }
  }, [storeText]);

  return (
    <NodeShell
      widthClass="w-72"
      icon={<Lightbulb className="h-3.5 w-3.5 text-pink-300" />}
      label={nodeData.label}
      onLabelChange={(label) => updateNodeData(id, { label })}
      selected={selected}
      bodyClassName="border-pink-400/20"
      topToolbar={
        <>
          <ToolbarButton
            disabled={!nodeData.text}
            onClick={() => updateNodeData(id, { text: "" })}
            title="清空内容"
          >
            <Eraser className="h-3.5 w-3.5" />
            <span>清空</span>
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
          id="idea"
          style={{ borderColor: PORT_COLORS.idea }}
          title="AI 扩写想法输出（不直接拼入视频提示词）"
        />
      }
    >
      <div className="p-3">
        {selected ? (
          <textarea
            value={draftText}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              const val = e.currentTarget.value;
              setDraftText(val);
              updateNodeData(id, { text: val });
            }}
            onChange={(e) => {
              const val = e.target.value;
              setDraftText(val);
              if (!isComposingRef.current) {
                updateNodeData(id, { text: val });
              }
            }}
            placeholder="写下给 AI 扩写用的简短想法（不会直接进入视频生成提示词）..."
            rows={5}
            autoFocus
            className="nodrag nowheel w-full resize-none bg-transparent text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none"
          />
        ) : (
          <div className="line-clamp-3 min-h-[54px] text-xs leading-relaxed text-zinc-300">
            {nodeData.text ? (
              nodeData.text
            ) : (
              <span className="text-zinc-600">
                点击输入 AI 扩写想法（不进入视频生成）...
              </span>
            )}
          </div>
        )}
      </div>
    </NodeShell>
  );
}
