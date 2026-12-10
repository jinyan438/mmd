import {
  Clapperboard,
  Download,
  FilePlus2,
  FolderOpen,
  Image,
  LayoutGrid,
  MessageSquareText,
  Music,
  Settings,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import { useRef } from "react";
import { api } from "../lib/api";
import type { CanvasProject } from "../shared/types";
import { useCanvasStore } from "../store/canvasStore";

interface TopBarProps {
  onSpawnAtCenter: (
    type:
      | "imageAsset"
      | "videoAsset"
      | "audioAsset"
      | "promptNote"
      | "h3Director"
  ) => void;
}

export function TopBar({ onSpawnAtCenter }: TopBarProps) {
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
  const autoLayout = useCanvasStore((s) => s.autoLayout);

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
    <header className="pointer-events-none fixed top-3 right-3 left-3 z-30 flex items-center justify-between gap-2">
      {/* Left: Brand & Project Selector */}
      <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/10 bg-[#131720]/90 px-2.5 py-1.5 shadow-xl backdrop-blur-md">
        <div className="flex items-center gap-1.5 pr-1 text-sm font-semibold tracking-tight text-white">
          <Clapperboard className="h-4 w-4 text-indigo-400" />
          <span>H3 导演台</span>
        </div>

        <div className="h-4 w-px bg-white/10" />

        <select
          value={projectId}
          onChange={(e) => void loadProject(e.target.value)}
          className="rounded-lg bg-[#0b0d12] px-2 py-1 text-xs text-slate-200 outline-none"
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
          className="w-28 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs text-slate-300 outline-none focus:border-white/15 focus:bg-[#0b0d12]"
          title="重命名项目"
        />

        <button
          type="button"
          onClick={() => void createProject()}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/8 hover:text-white"
          title="新建画布"
        >
          <FilePlus2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleExportProject()}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/8 hover:text-white"
          title="导出项目 JSON"
        >
          <Download className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/8 hover:text-white"
          title="导入项目 JSON"
        >
          <Upload className="h-3.5 w-3.5" />
        </button>

        {projects.length > 1 && (
          <button
            type="button"
            onClick={() => void deleteProject(projectId)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-500/20 hover:text-red-300"
            title="删除当前项目"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}

        {saving && (
          <span className="text-[10px] text-slate-500">保存中...</span>
        )}
      </div>

      {/* Center: Quick Add Palette */}
      <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/10 bg-[#131720]/90 p-1 shadow-xl backdrop-blur-md">
        <button
          type="button"
          onClick={() => onSpawnAtCenter("imageAsset")}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 hover:bg-emerald-500/15 hover:text-emerald-300"
        >
          <Image className="h-3.5 w-3.5 text-emerald-400" />
          <span>图片</span>
        </button>
        <button
          type="button"
          onClick={() => onSpawnAtCenter("videoAsset")}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 hover:bg-violet-500/15 hover:text-violet-300"
        >
          <Video className="h-3.5 w-3.5 text-violet-400" />
          <span>视频</span>
        </button>
        <button
          type="button"
          onClick={() => onSpawnAtCenter("audioAsset")}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 hover:bg-amber-500/15 hover:text-amber-300"
        >
          <Music className="h-3.5 w-3.5 text-amber-400" />
          <span>音频</span>
        </button>
        <button
          type="button"
          onClick={() => onSpawnAtCenter("promptNote")}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 hover:bg-sky-500/15 hover:text-sky-300"
        >
          <MessageSquareText className="h-3.5 w-3.5 text-sky-400" />
          <span>提示词</span>
        </button>
        <div className="mx-0.5 h-4 w-px bg-white/10" />
        <button
          type="button"
          onClick={() => onSpawnAtCenter("h3Director")}
          className="flex items-center gap-1.5 rounded-lg bg-indigo-600/90 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
        >
          <Clapperboard className="h-3.5 w-3.5" />
          <span>+ 导演台</span>
        </button>
        <button
          type="button"
          onClick={autoLayout}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/8 hover:text-white"
          title="自动整理布局"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Right: Library & ComfyUI Status */}
      <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-white/10 bg-[#131720]/90 p-1 shadow-xl backdrop-blur-md">
        <button
          type="button"
          onClick={() => setLibraryOpen(!libraryOpen)}
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
            libraryOpen
              ? "bg-white/12 text-white"
              : "text-slate-300 hover:bg-white/8 hover:text-white"
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>素材库</span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex items-center gap-2 rounded-lg bg-[#0b0d12] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/8"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connected
                ? comfyStatus?.directorNodeAvailable
                  ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                  : "bg-amber-400"
                : "bg-red-400"
            }`}
          />
          <span className="font-mono text-[11px]">
            {connected
              ? gpuShort || comfyStatus?.comfyUrl.replace(/^https?:\/\//, "")
              : "ComfyUI 未连接"}
          </span>
          <Settings className="h-3.5 w-3.5 text-slate-400" />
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
