import {
  Clapperboard,
  Image,
  LayoutGrid,
  Lightbulb,
  Maximize2,
  MessageSquareText,
  Music,
  Video,
} from "lucide-react";

interface CanvasContextMenuProps {
  x: number;
  y: number;
  flowPos: { x: number; y: number };
  onClose: () => void;
  onAddNode: (
    type:
      | "imageAsset"
      | "videoAsset"
      | "audioAsset"
      | "promptNote"
      | "ideaPrompt"
      | "h3Director",
    pos: { x: number; y: number }
  ) => void;
  onFitView: () => void;
  onAutoLayout: () => void;
}

export function CanvasContextMenu({
  x,
  y,
  flowPos,
  onClose,
  onAddNode,
  onFitView,
  onAutoLayout,
}: CanvasContextMenuProps) {
  return (
    <div
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-50 w-44 overflow-hidden rounded-xl border border-white/12 bg-[#131720]/95 p-1 shadow-2xl backdrop-blur-md"
    >
      <button
        type="button"
        onClick={() => {
          onAddNode("h3Director", flowPos);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-white hover:bg-indigo-500/20"
      >
        <Clapperboard className="h-3.5 w-3.5 text-indigo-400" />
        新建 H3 导演台
      </button>
      <button
        type="button"
        onClick={() => {
          onAddNode("imageAsset", flowPos);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-white/8"
      >
        <Image className="h-3.5 w-3.5 text-emerald-400" />
        新建图片资产
      </button>
      <button
        type="button"
        onClick={() => {
          onAddNode("videoAsset", flowPos);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-white/8"
      >
        <Video className="h-3.5 w-3.5 text-violet-400" />
        新建视频资产
      </button>
      <button
        type="button"
        onClick={() => {
          onAddNode("audioAsset", flowPos);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-white/8"
      >
        <Music className="h-3.5 w-3.5 text-amber-400" />
        新建音频资产
      </button>
      <button
        type="button"
        onClick={() => {
          onAddNode("promptNote", flowPos);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-white/8"
      >
        <MessageSquareText className="h-3.5 w-3.5 text-sky-400" />
        新建提示词便签
      </button>
      <button
        type="button"
        onClick={() => {
          onAddNode("ideaPrompt", flowPos);
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-white/8"
      >
        <Lightbulb className="h-3.5 w-3.5 text-pink-400" />
        新建 AI 扩写想法
      </button>
      <div className="my-1 h-px bg-white/8" />
      <button
        type="button"
        onClick={() => {
          onFitView();
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-300 hover:bg-white/8"
      >
        <Maximize2 className="h-3.5 w-3.5" />
        适配画布视图
      </button>
      <button
        type="button"
        onClick={() => {
          onAutoLayout();
          onClose();
        }}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-300 hover:bg-white/8"
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        自动整理排列
      </button>
    </div>
  );
}
