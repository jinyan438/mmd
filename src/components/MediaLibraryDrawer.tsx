import { Film, Image, Music, RefreshCw, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { probeFileMetadata } from "../lib/frameExtract";
import type { AssetRecord, ComfyMediaItem, MediaKind } from "../shared/types";
import { useCanvasStore } from "../store/canvasStore";

interface MediaLibraryDrawerProps {
  onPlaceAsset: (asset: AssetRecord) => void;
}

export function MediaLibraryDrawer({ onPlaceAsset }: MediaLibraryDrawerProps) {
  const open = useCanvasStore((s) => s.libraryOpen);
  const setOpen = useCanvasStore((s) => s.setLibraryOpen);
  const assets = useCanvasStore((s) => s.assets);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);

  const [tab, setTab] = useState<"local" | "comfy">("local");
  const [kindFilter, setKindFilter] = useState<MediaKind>("image");
  const [comfyItems, setComfyItems] = useState<ComfyMediaItem[]>([]);
  const [loadingComfy, setLoadingComfy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || tab !== "comfy") return;
    let cancelled = false;
    setLoadingComfy(true);
    api
      .getComfyMedia(kindFilter)
      .then((res) => {
        if (!cancelled) setComfyItems(res.items);
      })
      .catch(() => {
        if (!cancelled) setComfyItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingComfy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, kindFilter]);

  if (!open) return null;

  const handleUploadFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      const meta = await probeFileMetadata(file);
      await api.uploadAsset(file, meta);
    }
    await refreshAssets();
  };

  const placeComfyItem = (item: ComfyMediaItem) => {
    const query = new URLSearchParams({
      filename: item.fileName,
      subfolder: item.subfolder || "",
      type: "input",
    });
    const asset: AssetRecord = {
      id: `comfy_${item.relPath}`,
      sha256: item.relPath,
      kind: item.mediaKind,
      name: item.name,
      filename: item.fileName,
      mimeType:
        item.mediaKind === "video"
          ? "video/mp4"
          : item.mediaKind === "audio"
            ? "audio/wav"
            : "image/png",
      size: 0,
      url: `/api/comfy/view?${query.toString()}`,
      width: item.width || undefined,
      height: item.height || undefined,
      createdAt: item.modified * 1000,
      comfyRelPath: item.relPath,
    };
    onPlaceAsset(asset);
  };

  return (
    <aside className="fixed top-16 right-3 bottom-3 z-30 flex w-80 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#131720]/95 shadow-2xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-white/8 px-3.5 py-2.5">
        <div className="flex items-center gap-1 rounded-lg bg-[#0b0d12] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTab("local")}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              tab === "local"
                ? "bg-white/12 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            本地素材
          </button>
          <button
            type="button"
            onClick={() => setTab("comfy")}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              tab === "comfy"
                ? "bg-white/12 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            ComfyUI 输入
          </button>
        </div>

        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-white/8 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {tab === "local" ? (
        <>
          <div className="border-b border-white/6 p-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-[#0b0d12] py-2 text-xs text-slate-300 hover:border-indigo-400/50 hover:text-white"
            >
              <Upload className="h-3.5 w-3.5" />
              上传图片 / 视频 / 音频
            </button>
          </div>
          <div className="grid flex-1 grid-cols-2 content-start gap-2 overflow-y-auto p-2.5">
            {assets.map((asset) => (
              <button
                key={asset.id}
                type="button"
                onClick={() => onPlaceAsset(asset)}
                className="group overflow-hidden rounded-xl border border-white/8 bg-[#0b0d12] text-left hover:border-indigo-400/50"
              >
                <div className="relative flex aspect-video w-full items-center justify-center bg-black/40">
                  {asset.kind === "image" ? (
                    <img
                      src={asset.url}
                      alt={asset.name}
                      className="h-full w-full object-cover"
                    />
                  ) : asset.kind === "video" ? (
                    <Film className="h-6 w-6 text-violet-400" />
                  ) : (
                    <Music className="h-6 w-6 text-amber-400" />
                  )}
                </div>
                <div className="truncate px-2 py-1 text-[11px] text-slate-300 group-hover:text-white">
                  {asset.name}
                </div>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between border-b border-white/6 px-2.5 py-2">
            <div className="flex items-center gap-1">
              {(["image", "video", "audio"] as MediaKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] ${
                    kindFilter === k
                      ? "bg-indigo-600 text-white"
                      : "bg-[#0b0d12] text-slate-400 hover:text-white"
                  }`}
                >
                  {k === "image" && <Image className="h-3 w-3" />}
                  {k === "video" && <Film className="h-3 w-3" />}
                  {k === "audio" && <Music className="h-3 w-3" />}
                  <span>
                    {k === "image" ? "图片" : k === "video" ? "视频" : "音频"}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setLoadingComfy(true);
                api
                  .getComfyMedia(kindFilter)
                  .then((r) => setComfyItems(r.items))
                  .finally(() => setLoadingComfy(false));
              }}
              className="rounded p-1 text-slate-400 hover:bg-white/8 hover:text-white"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingComfy ? "animate-spin" : ""}`}
              />
            </button>
          </div>
          <div className="grid flex-1 grid-cols-2 content-start gap-2 overflow-y-auto p-2.5">
            {comfyItems.map((item) => {
              const viewUrl = `/api/comfy/view?${new URLSearchParams({
                filename: item.fileName,
                subfolder: item.subfolder || "",
                type: "input",
              }).toString()}`;
              return (
                <button
                  key={item.relPath}
                  type="button"
                  onClick={() => placeComfyItem(item)}
                  className="group overflow-hidden rounded-xl border border-white/8 bg-[#0b0d12] text-left hover:border-indigo-400/50"
                >
                  <div className="flex aspect-video w-full items-center justify-center bg-black/40">
                    {item.mediaKind === "image" ? (
                      <img
                        src={viewUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    ) : item.mediaKind === "video" ? (
                      <Film className="h-6 w-6 text-violet-400" />
                    ) : (
                      <Music className="h-6 w-6 text-amber-400" />
                    )}
                  </div>
                  <div className="truncate px-2 py-1 text-[11px] text-slate-300 group-hover:text-white">
                    {item.name}
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </aside>
  );
}
