import { Check, Save, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AssetRecord } from "../../shared/types";
import { useCanvasStore } from "../../store/canvasStore";

interface AssetPromptPanelProps {
  nodeId: string;
  asset: AssetRecord | null;
  boundPrompt: string;
  tagHint: string;
}

export function AssetPromptPanel({
  nodeId,
  asset,
  boundPrompt,
  tagHint,
}: AssetPromptPanelProps) {
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const updateAssetMetadata = useCanvasStore((s) => s.updateAssetMetadata);
  const promptAssets = useCanvasStore((s) => s.promptAssets);
  const storeBoundPrompt = useCanvasStore((s) => {
    const found = s.nodes.find((n) => n.id === nodeId);
    const d = found?.data as { boundPrompt?: string } | undefined;
    return typeof d?.boundPrompt === "string" ? d.boundPrompt : boundPrompt;
  });
  const [draftBoundPrompt, setDraftBoundPrompt] = useState(storeBoundPrompt);
  const isComposingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    if (!isComposingRef.current && storeBoundPrompt !== draftBoundPrompt) {
      setDraftBoundPrompt(storeBoundPrompt);
    }
  }, [storeBoundPrompt]);

  const canSyncToLibrary = Boolean(asset && !asset.id.startsWith("comfy_"));
  const libraryPrompt = asset?.boundPrompt || "";
  const isDirtyVsLibrary =
    canSyncToLibrary && boundPrompt.trim() !== libraryPrompt.trim();

  const handleSyncToLibrary = async () => {
    if (!asset || !canSyncToLibrary || saving) return;
    setSaving(true);
    try {
      await updateAssetMetadata(asset.id, { boundPrompt });
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 1600);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-80 rounded-2xl border border-white/[0.1] bg-[#18181c]/95 p-3 shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-xl">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-indigo-300">
          <Sparkles className="h-3 w-3" />
          <span>绑定提示词</span>
        </div>
        {canSyncToLibrary && (
          <button
            type="button"
            disabled={saving || (!isDirtyVsLibrary && !savedToast)}
            onClick={() => void handleSyncToLibrary()}
            className={`nodrag flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] transition-colors ${
              savedToast
                ? "bg-emerald-500/20 text-emerald-300"
                : isDirtyVsLibrary
                  ? "bg-indigo-600 text-white hover:bg-indigo-500"
                  : "bg-white/[0.05] text-zinc-500"
            }`}
            title="将此绑定提示词同步保存到资产库"
          >
            {savedToast ? (
              <>
                <Check className="h-2.5 w-2.5" />
                <span>已同步</span>
              </>
            ) : (
              <>
                <Save className="h-2.5 w-2.5" />
                <span>{isDirtyVsLibrary ? "同步到资产库" : "已同步"}</span>
              </>
            )}
          </button>
        )}
      </div>

      <textarea
        value={draftBoundPrompt}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          isComposingRef.current = false;
          const val = e.currentTarget.value;
          setDraftBoundPrompt(val);
          updateNodeData(nodeId, { boundPrompt: val });
        }}
        onChange={(e) => {
          const val = e.target.value;
          setDraftBoundPrompt(val);
          if (!isComposingRef.current) {
            updateNodeData(nodeId, { boundPrompt: val });
          }
        }}
        placeholder={`输入该素材的绑定提示词（连入生成节点时自动前置为 ${tagHint}是...）`}
        rows={4}
        className="nodrag nowheel w-full resize-none rounded-lg border border-white/[0.08] bg-[#111114] px-2.5 py-2 text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none focus:border-indigo-400/50"
      />

      {promptAssets.length > 0 && (
        <div className="mt-2 flex items-center gap-1.5">
          <select
            defaultValue=""
            onChange={(e) => {
              const found = promptAssets.find((p) => p.id === e.target.value);
              if (found) {
                updateNodeData(nodeId, { boundPrompt: found.content });
              }
              e.target.value = "";
            }}
            className="nodrag w-full rounded-lg border border-white/[0.08] bg-[#111114] px-2 py-1 text-[11px] text-zinc-300 outline-none hover:border-white/20"
          >
            <option value="">从提示词资产库一键填入...</option>
            {promptAssets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
