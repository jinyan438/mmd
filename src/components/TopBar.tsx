import {
  Clapperboard,
  Download,
  FilePlus2,
  FolderOpen,
  Settings,
  Trash2,
  Upload,
} from "lucide-react";
import { useRef } from "react";
import { api } from "../lib/api";
import type { CanvasProject } from "../shared/types";
import { useCanvasStore } from "../store/canvasStore";

export function TopBar() {
  const projectId = useCanvasStore((s) => s.projectId);
  const projectName = useCanvasStore((s) => s.projectName);
  const projects = useCanvasStore((s) => s.projects);
  const comfyStatus = useCanvasStore((s) => s.comfyStatus);
  const saving = useCanvasStore((s) => s.saving);
  const libraryOpen = useCanvasStore((s) => s.libraryOpen);

  const loadProject = useCanvasStore((s) => s.loadProject);
  const createProject = useCanvasStore((s) => s.createProject);
  const renameProject = useCanvasStore((s) => s.renameProject);
  const deleteProject = useCanvasStore((s) => s.deleteProject);
  const importProjectJson = useCanvasStore((s) => s.importProjectJson);
  const setLibraryOpen = useCanvasStore((s) => s.setLibraryOpen);
  const setSettingsOpen = useCanvasStore((s) => s.setSettingsOpen);

  const importInputRef = useRef<HTMLInputElement>(null);

  const handleExportProject = async () => {
    const res = await api.getProject(projectId);
    const blob = new Blob([JSON.stringify(res.project, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${projectName || "h3_canvas"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    const text = await file.text();
    const parsed = JSON.parse(text) as CanvasProject;
    await importProjectJson(parsed);
  };

  const connected = Boolean(comfyStatus?.connected);
  const gpuShort = comfyStatus?.gpuName
    ? comfyStatus.gpuName.replace(/^cuda:\d+\s*/i, "").split(":")[0].trim()
    : "";

  return (
    <header className="pointer-events-none fixed top-3.5 right-4 left-4 z-30 flex items-center justify-between gap-3">
      {/* Left: Minimal Brand & Project Switcher */}
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#16161a]/88 px-2.5 py-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.45)] backdrop-blur-md">
        <div className="flex items-center gap-1.5 pr-1 text-[13px] font-semibold tracking-tight text-white">
          <Clapperboard className="h-4 w-4 text-zinc-200" />
          <span>H3 导演台</span>
        </div>

        <div className="h-3.5 w-px bg-white/[0.09]" />

        <select
          value={projectId}
          onChange={(e) => void loadProject(e.target.value)}
          className="rounded-lg bg-white/[0.04] px-2 py-1 text-xs text-zinc-200 outline-none hover:bg-white/[0.08]"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <input
          value={projectName}
          onChange={(e) => renameProject(e.target.value)}
          className="w-24 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs text-zinc-400 outline-none transition-colors hover:text-zinc-200 focus:border-white/15 focus:bg-[#0e0e11] focus:text-white"
          title="重命名项目"
        />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => void createProject()}
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-white"
            title="新建画布"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleExportProject()}
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-white"
            title="导出项目 JSON"
          >
            <Download className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-white"
            title="导入项目 JSON"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>

          {projects.length > 1 && (
            <button
              type="button"
              onClick={() => void deleteProject(projectId)}
              className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-red-500/15 hover:text-red-300"
              title="删除当前项目"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {saving && (
          <span className="pl-0.5 text-[10px] text-zinc-500">保存中</span>
        )}
      </div>

      {/* Right: Library & ComfyUI Status */}
      <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#16161a]/88 p-1 shadow-[0_10px_28px_rgba(0,0,0,0.45)] backdrop-blur-md">
        <button
          type="button"
          onClick={() => setLibraryOpen(!libraryOpen)}
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
            libraryOpen
              ? "bg-white text-zinc-950 font-medium"
              : "text-zinc-300 hover:bg-white/[0.07] hover:text-white"
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>素材库</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs text-zinc-200 transition-colors hover:bg-white/[0.09]"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connected
                ? comfyStatus?.directorNodeAvailable
                  ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
                  : "bg-amber-400"
                : "bg-red-400"
            }`}
          />
          <span className="font-mono text-[11px] text-zinc-300">
            {connected
              ? gpuShort || comfyStatus?.comfyUrl.replace(/^https?:\/\//, "")
              : "ComfyUI 未连接"}
          </span>
          <Settings className="h-3.5 w-3.5 text-zinc-400" />
        </button>
      </div>

      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportFile(f);
          e.target.value = "";
        }}
      />
    </header>
  );
}
