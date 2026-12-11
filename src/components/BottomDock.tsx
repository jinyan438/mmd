import {
  Clapperboard,
  FolderOpen,
  HelpCircle,
  Image as ImageIcon,
  LayoutGrid,
  Lightbulb,
  Maximize2,
  MessageSquareText,
  Music,
  Plus,
  Video,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCanvasStore } from "../store/canvasStore";

type SpawnNodeType =
  | "imageAsset"
  | "videoAsset"
  | "audioAsset"
  | "promptNote"
  | "ideaPrompt"
  | "h3Director";

interface BottomDockProps {
  onSpawnAtCenter: (type: SpawnNodeType) => void;
  onFitView: () => void;
}

const NODE_ITEMS: {
  type: SpawnNodeType;
  label: string;
  desc: string;
  icon: typeof ImageIcon;
}[] = [
  {
    type: "h3Director",
    label: "视频生成",
    desc: "MiniMax H3 导演台节点",
    icon: Clapperboard,
  },
  {
    type: "imageAsset",
    label: "图片",
    desc: "首帧 / 尾帧 / 角色参考图",
    icon: ImageIcon,
  },
  {
    type: "videoAsset",
    label: "视频",
    desc: "参考视频或续写源视频",
    icon: Video,
  },
  {
    type: "audioAsset",
    label: "音频",
    desc: "对白 / 配音 / 音乐参考",
    icon: Music,
  },
  {
    type: "promptNote",
    label: "提示词",
    desc: "会拼入最终视频生成提示词",
    icon: MessageSquareText,
  },
  {
    type: "ideaPrompt",
    label: "扩写想法",
    desc: "仅用于 AI 扩写，不拼入视频生成",
    icon: Lightbulb,
  },
];

export function BottomDock({ onSpawnAtCenter, onFitView }: BottomDockProps) {
  const autoLayout = useCanvasStore((s) => s.autoLayout);
  const libraryOpen = useCanvasStore((s) => s.libraryOpen);
  const setLibraryOpen = useCanvasStore((s) => s.setLibraryOpen);

  const [addOpen, setAddOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const dockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setAddOpen(false);
        setHelpOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div
      ref={dockRef}
      className="pointer-events-auto fixed bottom-5 left-1/2 z-30 -translate-x-1/2"
    >
      {/* Add Node Popover */}
      {addOpen && (
        <div className="mb-2.5 w-60 animate-[tfFadeUp_130ms_ease-out] rounded-2xl border border-white/[0.1] bg-[#18181c]/95 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-xl">
          <div className="px-2.5 py-1.5 text-[10px] font-medium tracking-wide text-zinc-500">
            添加节点到画布
          </div>
          {NODE_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => {
                  onSpawnAtCenter(item.type);
                  setAddOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08]"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-200">
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100">
                    {item.label}
                  </div>
                  <div className="truncate text-[10px] text-zinc-500">
                    {item.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Shortcuts Help Popover */}
      {helpOpen && (
        <div className="mb-2.5 w-64 animate-[tfFadeUp_130ms_ease-out] rounded-2xl border border-white/[0.1] bg-[#18181c]/95 p-3 text-[11px] text-zinc-300 shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-xl">
          <div className="mb-2 text-xs font-medium text-white">画布快捷操作</div>
          <div className="space-y-1.5 text-zinc-400">
            <div className="flex justify-between">
              <span>展开/隐藏节点配置</span>
              <span className="font-mono text-zinc-200">点击节点 / 空白处</span>
            </div>
            <div className="flex justify-between">
              <span>撤销 / 重做</span>
              <span className="font-mono text-zinc-200">Ctrl+Z / Ctrl+Y</span>
            </div>
            <div className="flex justify-between">
              <span>复制选中节点</span>
              <span className="font-mono text-zinc-200">Ctrl+D</span>
            </div>
            <div className="flex justify-between">
              <span>粘贴 / 拖入素材</span>
              <span className="font-mono text-zinc-200">Ctrl+V / 拖拽</span>
            </div>
            <div className="flex justify-between">
              <span>右键画布菜单</span>
              <span className="font-mono text-zinc-200">鼠标右键</span>
            </div>
          </div>
        </div>
      )}

      {/* Floating Capsule Bar (Toonflow style) */}
      <div className="flex items-center gap-1.5 rounded-2xl border border-white/[0.1] bg-[#18181c]/92 p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.7)] backdrop-blur-xl">
        <button
          type="button"
          onClick={() => {
            setHelpOpen(false);
            setAddOpen((v) => !v);
          }}
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-transform hover:scale-105 ${
            addOpen
              ? "bg-zinc-200 text-zinc-950"
              : "bg-white text-zinc-950"
          }`}
          title="添加节点"
        >
          <Plus
            className={`h-4 w-4 stroke-[2.5] transition-transform duration-150 ${
              addOpen ? "rotate-45" : ""
            }`}
          />
        </button>

        <div className="mx-0.5 h-5 w-px bg-white/[0.08]" />

        <button
          type="button"
          onClick={onFitView}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          title="适配画布视图"
        >
          <Maximize2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={autoLayout}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          title="自动整理节点布局"
        >
          <LayoutGrid className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setLibraryOpen(!libraryOpen)}
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
            libraryOpen
              ? "bg-white/12 text-white"
              : "text-zinc-400 hover:bg-white/[0.07] hover:text-white"
          }`}
          title="资产库"
        >
          <FolderOpen className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            setAddOpen(false);
            setHelpOpen((v) => !v);
          }}
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
            helpOpen
              ? "bg-white/12 text-white"
              : "text-zinc-400 hover:bg-white/[0.07] hover:text-white"
          }`}
          title="快捷操作说明"
        >
          <HelpCircle className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
