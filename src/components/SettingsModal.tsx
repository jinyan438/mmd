import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type {
  ComfyStatus,
  LlmSettings,
  LlmSkillStatus,
  WorkflowSummary,
} from "../shared/types";
import { useCanvasStore } from "../store/canvasStore";

const DEFAULT_LLM: LlmSettings = {
  baseUrl: "http://127.0.0.1:1234/v1",
  apiKey: "",
  model: "",
  enableVision: true,
  temperature: 0.5,
};

export function SettingsModal() {
  const open = useCanvasStore((s) => s.settingsOpen);
  const setOpen = useCanvasStore((s) => s.setSettingsOpen);
  const refreshStatus = useCanvasStore((s) => s.refreshStatus);

  const [comfyUrl, setComfyUrl] = useState("http://127.0.0.1:8188");
  const [testResult, setTestResult] = useState<ComfyStatus | null>(null);
  const [testing, setTesting] = useState(false);

  const [llm, setLlm] = useState<LlmSettings>({ ...DEFAULT_LLM });
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [savingLlm, setSavingLlm] = useState(false);
  const [llmMsg, setLlmMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [skillStatus, setSkillStatus] = useState<LlmSkillStatus | null>(null);

  const [summary, setSummary] = useState<WorkflowSummary | null>(null);
  const [workflowObj, setWorkflowObj] = useState<Record<string, unknown> | null>(
    null
  );
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMsg(null);
    setLlmMsg(null);
    void api.getSettings().then((s) => {
      setComfyUrl(s.comfyUrl);
      if (s.llm) {
        setLlm({ ...DEFAULT_LLM, ...s.llm });
      }
    });
    void api.getComfyStatus().then(setTestResult);
    void api.getLlmSkillStatus().then(setSkillStatus).catch(() => {});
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

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setLlmMsg(null);
    try {
      const res = await api.fetchLlmModels(llm);
      setModels(res.models);
      if (res.models.length > 0) {
        setLlmMsg({
          ok: true,
          text: `已拉取 ${res.models.length} 个模型`,
        });
        if (!llm.model) {
          setLlm((prev) => ({ ...prev, model: res.models[0] }));
        }
      } else {
        setLlmMsg({ ok: false, text: "未从接口获取到可用模型列表" });
      }
    } catch (err) {
      setLlmMsg({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSaveLlm = async () => {
    setSavingLlm(true);
    setLlmMsg(null);
    try {
      const saved = await api.saveSettings({ llm });
      if (saved.llm) setLlm(saved.llm);
      setLlmMsg({ ok: true, text: "第三方 LLM 配置已保存" });
    } catch (err) {
      setLlmMsg({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingLlm(false);
    }
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    setLlmMsg(null);
    try {
      const saved = await api.saveSettings({ llm });
      if (saved.llm) setLlm(saved.llm);
      const res = await api.testLlmConnection(saved.llm);
      setLlmMsg({ ok: res.ok, text: res.message });
    } catch (err) {
      setLlmMsg({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingLlm(false);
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
        className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border border-white/12 bg-[#131720] p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            系统设置 · ComfyUI 与第三方 LLM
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

        {/* Third-Party LLM for MiniMax H3 Chinese Prompt Skill */}
        <div className="space-y-3 rounded-xl border border-indigo-400/20 bg-[#0b0d12] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
              <span>第三方 LLM 大模型（H3 中文提示词 Skill）</span>
            </div>
            {skillStatus && (
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] ${
                  skillStatus.available
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-red-500/15 text-red-300"
                }`}
                title={skillStatus.skillDir}
              >
                {skillStatus.available
                  ? `H3 Skill 已加载 (${skillStatus.loadedFiles.length} 份规范)`
                  : "未检测到 H3 Skill"}
              </span>
            )}
          </div>

          <div className="space-y-2">
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                API 地址（OpenAI 兼容 Base URL）
              </label>
              <input
                value={llm.baseUrl}
                onChange={(e) =>
                  setLlm((prev) => ({ ...prev, baseUrl: e.target.value }))
                }
                placeholder="https://api.openai.com/v1 或 http://127.0.0.1:1234/v1"
                className="w-full rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-indigo-400"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                API Key（本地 LM Studio / Ollama 可留空）
              </label>
              <div className="relative flex items-center">
                <input
                  type={showKey ? "text" : "password"}
                  value={llm.apiKey}
                  onChange={(e) =>
                    setLlm((prev) => ({ ...prev, apiKey: e.target.value }))
                  }
                  placeholder="sk-..."
                  className="w-full rounded-lg border border-white/10 bg-[#131720] py-1.5 pr-8 pl-2.5 font-mono text-xs text-white outline-none focus:border-indigo-400"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 text-slate-400 hover:text-white"
                  title={showKey ? "隐藏 Key" : "显示 Key"}
                >
                  {showKey ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                模型名称（Model）
              </label>
              <div className="flex gap-2">
                <input
                  value={llm.model}
                  onChange={(e) =>
                    setLlm((prev) => ({ ...prev, model: e.target.value }))
                  }
                  placeholder="如 gpt-4o / claude-sonnet-4 / qwen2.5-vl-72b"
                  className="flex-1 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-indigo-400"
                />
                <button
                  type="button"
                  disabled={fetchingModels}
                  onClick={() => void handleFetchModels()}
                  className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/8 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${fetchingModels ? "animate-spin" : ""}`}
                  />
                  拉取模型
                </button>
              </div>

              {models.length > 0 && (
                <select
                  value={models.includes(llm.model) ? llm.model : ""}
                  onChange={(e) => {
                    if (e.target.value) {
                      setLlm((prev) => ({ ...prev, model: e.target.value }));
                    }
                  }}
                  className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#131720] px-2.5 py-1.5 font-mono text-xs text-slate-200 outline-none focus:border-indigo-400"
                >
                  <option value="">-- 从已拉取列表中选择 ({models.length}) --</option>
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#131720] px-2.5 py-2">
              <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={llm.enableVision}
                  onChange={(e) =>
                    setLlm((prev) => ({
                      ...prev,
                      enableVision: e.target.checked,
                    }))
                  }
                  className="mt-0.5 accent-indigo-500"
                />
                <div>
                  <div className="font-medium">启用识图（Vision 多模态参考）</div>
                  <div className="text-[10px] text-slate-400">
                    勾选后，镜头接入的图片素材会连同绑定提示词一并发送给大模型识图参考
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span>温度</span>
                <input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={llm.temperature ?? 0.5}
                  onChange={(e) =>
                    setLlm((prev) => ({
                      ...prev,
                      temperature: Number(e.target.value),
                    }))
                  }
                  className="w-14 rounded border border-white/10 bg-[#0b0d12] px-1.5 py-0.5 text-center font-mono text-xs text-white outline-none"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={savingLlm}
              onClick={() => void handleSaveLlm()}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {savingLlm ? "保存中..." : "保存 LLM 配置"}
            </button>
            <button
              type="button"
              disabled={testingLlm}
              onClick={() => void handleTestLlm()}
              className="rounded-lg border border-white/10 bg-[#131720] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/8 disabled:opacity-50"
            >
              {testingLlm ? "测试中..." : "保存并测试"}
            </button>
          </div>

          {llmMsg && (
            <div
              className={`flex items-center gap-1.5 text-[11px] ${
                llmMsg.ok ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {llmMsg.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="break-all">{llmMsg.text}</span>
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
