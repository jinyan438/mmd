import { CheckCircle2, Download, RotateCcw, Upload, X, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { ComfyStatus, WorkflowSummary } from "../shared/types";
import { useCanvasStore } from "../store/canvasStore";

export function SettingsModal() {
  const open = useCanvasStore((s) => s.settingsOpen);
  const setOpen = useCanvasStore((s) => s.setSettingsOpen);
  const refreshStatus = useCanvasStore((s) => s.refreshStatus);

  const [comfyUrl, setComfyUrl] = useState("http://127.0.0.1:8188");
  const [testResult, setTestResult] = useState<ComfyStatus | null>(null);
  const [testing, setTesting] = useState(false);
  const [summary, setSummary] = useState<WorkflowSummary | null>(null);
  const [workflowObj, setWorkflowObj] = useState<Record<string, unknown> | null>(
    null
  );
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMsg(null);
    void api.getSettings().then((s) => setComfyUrl(s.comfyUrl));
    void api.getComfyStatus().then(setTestResult);
    void api.getWorkflow().then((w) => {
      setSummary(w.summary);
      setWorkflowObj(w.workflow);
    });
  }, [open]);

  if (!open) return null;

  const handleTestAndSave = async () => {
    setTesting(true);
    setMsg(null);
    try {
      const saved = await api.saveSettings({ comfyUrl });
      setComfyUrl(saved.comfyUrl);
      const status = await api.getComfyStatus(saved.comfyUrl);
      setTestResult(status);
      await refreshStatus();
    } finally {
      setTesting(false);
    }
  };

  const handleImportWorkflow = async (file: File) => {
    setMsg(null);
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      const res = await api.saveWorkflow(parsed);
      setSummary(res.summary);
      setWorkflowObj(res.workflow);
      setMsg("已切换为自定义工作流");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleResetWorkflow = async () => {
    const res = await api.resetWorkflow();
    setSummary(res.summary);
    setWorkflowObj(res.workflow);
    setMsg("已恢复默认 H3Workflow.json");
  };

  const handleExportWorkflow = () => {
    if (!workflowObj) return;
    const blob = new Blob([JSON.stringify(workflowObj, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "H3Workflow.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg space-y-4 rounded-2xl border border-white/12 bg-[#131720] p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            ComfyUI 桥接与工作流
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/8 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* ComfyUI Address */}
        <div className="space-y-2 rounded-xl border border-white/8 bg-[#0b0d12] p-3">
          <div className="text-xs font-medium text-slate-300">ComfyUI 地址</div>
          <div className="flex gap-2">
            <input
              value={comfyUrl}
              onChange={(e) => setComfyUrl(e.target.value)}
              placeholder="http://127.0.0.1:8188"
              className="flex-1 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-indigo-400"
            />
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTestAndSave()}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {testing ? "检测中..." : "保存并检测"}
            </button>
          </div>

          {testResult && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
              {testResult.connected ? (
                <span className="flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  已连接
                </span>
              ) : (
                <span className="flex items-center gap-1 text-red-400">
                  <XCircle className="h-3.5 w-3.5" />
                  {testResult.error || "连接失败"}
                </span>
              )}
              {testResult.connected && (
                <>
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      testResult.directorNodeAvailable
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    ComfyMiniMaxH3Director:{" "}
                    {testResult.directorNodeAvailable ? "可用" : "未检测到"}
                  </span>
                  {testResult.gpuName && (
                    <span className="font-mono text-slate-400">
                      {testResult.gpuName.replace(/^cuda:\d+\s*/i, "").split(":")[0]}
                    </span>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Workflow Summary */}
        <div className="space-y-2.5 rounded-xl border border-white/8 bg-[#0b0d12] p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              复用工作流模板
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] ${
                summary?.isCustom
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-indigo-500/15 text-indigo-300"
              }`}
            >
              {summary?.isCustom ? "自定义 JSON" : "默认 H3Workflow.json"}
            </span>
          </div>

          {summary && (
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-slate-400">
              {summary.directorNodeId && (
                <div className="truncate rounded bg-[#131720] px-2 py-1">
                  Director #{summary.directorNodeId}
                </div>
              )}
              {summary.videoCombineNodeId && (
                <div className="truncate rounded bg-[#131720] px-2 py-1">
                  Combine #{summary.videoCombineNodeId}
                </div>
              )}
              {summary.refineNodeId && (
                <div className="truncate rounded bg-[#131720] px-2 py-1 text-indigo-300">
                  Refine #{summary.refineNodeId}
                </div>
              )}
              {summary.selfLiftNodeId && (
                <div className="truncate rounded bg-[#131720] px-2 py-1 text-emerald-300">
                  SelfLift #{summary.selfLiftNodeId}
                </div>
              )}
              {summary.unetName && (
                <div className="col-span-2 truncate rounded bg-[#131720] px-2 py-1 text-slate-300">
                  UNET: {summary.unetName}
                </div>
              )}
              {summary.latentUpscalerName && (
                <div className="col-span-2 truncate rounded bg-[#131720] px-2 py-1 text-indigo-200">
                  3D Upscaler: {summary.latentUpscalerName}
                </div>
              )}
              {summary.clipName && (
                <div className="col-span-2 truncate rounded bg-[#131720] px-2 py-1 text-slate-300">
                  CLIP: {summary.clipName}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/8"
            >
              <Upload className="h-3.5 w-3.5" />
              导入 API JSON
            </button>
            <button
              type="button"
              onClick={handleExportWorkflow}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/8"
            >
              <Download className="h-3.5 w-3.5" />
              导出
            </button>
            {summary?.isCustom && (
              <button
                type="button"
                onClick={() => void handleResetWorkflow()}
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 text-xs text-amber-300 hover:bg-amber-500/15"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </button>
            )}
          </div>

          {msg && (
            <div className="text-[11px] text-indigo-300">{msg}</div>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleImportWorkflow(f);
            e.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
