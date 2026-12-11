import { Handle, Position, type NodeProps } from "@xyflow/react";
import { BookmarkPlus, Check, Eraser, FileText, FolderOpen, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PORT_COLORS } from "../../lib/graphResolver";
import { useCanvasStore } from "../../store/canvasStore";
import type { PromptNoteNodeData } from "../../types/canvas";
import { NodeShell, ToolbarButton, ToolbarDivider } from "./NodeShell";

export function PromptNoteNode({ id, data, selected }: NodeProps) {
  const nodeData = data as PromptNoteNodeData;
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const deleteNode = useCanvasStore((s) => s.deleteNode);
  const createPromptAsset = useCanvasStore((s) => s.createPromptAsset);
  const setLibraryOpen = useCanvasStore((s) => s.setLibraryOpen);
  const storeText = useCanvasStore((s) => {
    const found = s.nodes.find((n) => n.id === id);
    return found?.type === "promptNote"
      ? ((found.data as PromptNoteNodeData).text ?? "")
      : "";
  });
  const [draftText, setDraftText] = useState(storeText);
  const isComposingRef = useRef(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!isComposingRef.current && storeText !== draftText) {
      setDraftText(storeText);
    }
  }, [storeText]);

  const handleSaveToLibrary = async () => {
    if (!nodeData.text?.trim()) return;
    await createPromptAsset(nodeData.label || "未命名提示词", nodeData.text);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1600);
  };

  return (
    <NodeShell
      widthClass="w-72"
      icon={<FileText className="h-3.5 w-3.5" />}
      label={nodeData.label}
      onLabelChange={(label) => updateNodeData(id, { label })}
      meta={nodeData.text ? `${nodeData.text.length} 字` : undefined}
      selected={selected}
      topToolbar={
        <>
          <ToolbarButton
            disabled={!nodeData.text?.trim()}
            onClick={() => void handleSaveToLibrary()}
            title="保存到提示词资产库"
          >
            {saved ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5" />
            )}
            <span>{saved ? "已入库" : "存为资产"}</span>
          </ToolbarButton>
          <ToolbarButton
            onClick={() => setLibraryOpen(true, "prompt")}
            title="打开提示词资产库"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>资产库</span>
          </ToolbarButton>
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
          id="prompt"
          style={{ borderColor: PORT_COLORS.prompt }}
          title="提示词输出"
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
            placeholder="输入场景、运镜或角色提示词..."
            rows={5}
            autoFocus
            className="nodrag nowheel w-full resize-none bg-transparent text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none"
          />
        ) : (
          <div className="line-clamp-3 min-h-[54px] text-xs leading-relaxed text-zinc-300">
            {nodeData.text ? (
              nodeData.text
            ) : (
              <span className="text-zinc-600">点击输入提示词...</span>
            )}
          </div>
        )}
      </div>
    </NodeShell>
  );
}
