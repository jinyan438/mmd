import {
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Music,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { probeFileMetadata } from "../lib/frameExtract";
import type {
  AssetFolderRecord,
  AssetLibraryCategory,
  AssetRecord,
  ComfyMediaItem,
  MediaKind,
  PromptAssetRecord,
} from "../shared/types";
import { useCanvasStore } from "../store/canvasStore";

interface MediaLibraryDrawerProps {
  onPlaceAsset: (asset: AssetRecord) => void;
  onPlacePromptAsset: (promptAsset: PromptAssetRecord) => void;
}

const DRAG_MIME = "application/x-mmd-asset";

type FolderFilter = "all" | "uncategorized" | string;

type DragPayload =
  | { kind: "media"; id: string }
  | { kind: "prompt"; id: string }
  | { kind: "folder"; id: string };

interface FolderTreeNode {
  folder: AssetFolderRecord;
  depth: number;
  children: FolderTreeNode[];
  pathLabel: string;
}

const CATEGORIES: {
  id: AssetLibraryCategory;
  label: string;
  shortLabel: string;
  accept?: string;
  icon: typeof ImageIcon;
}[] = [
  {
    id: "image",
    label: "图片资产库",
    shortLabel: "图片",
    accept: "image/*",
    icon: ImageIcon,
  },
  {
    id: "video",
    label: "视频资产库",
    shortLabel: "视频",
    accept: "video/*",
    icon: Film,
  },
  {
    id: "audio",
    label: "音频资产库",
    shortLabel: "音频",
    accept: "audio/*",
    icon: Music,
  },
  {
    id: "prompt",
    label: "提示词资产库",
    shortLabel: "提示词",
    icon: FileText,
  },
];

function buildFolderTree(folders: AssetFolderRecord[]): {
  roots: FolderTreeNode[];
  flat: FolderTreeNode[];
  subtreeIds: Map<string, Set<string>>;
  pathMap: Map<string, string>;
} {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const childrenByParent = new Map<string | null, AssetFolderRecord[]>();

  for (const f of folders) {
    const pid = f.parentId && byId.has(f.parentId) ? f.parentId : null;
    const list = childrenByParent.get(pid) ?? [];
    list.push(f);
    childrenByParent.set(pid, list);
  }

  const flat: FolderTreeNode[] = [];
  const subtreeIds = new Map<string, Set<string>>();
  const pathMap = new Map<string, string>();
  const visited = new Set<string>();

  const visit = (
    folder: AssetFolderRecord,
    depth: number,
    parentPath: string
  ): FolderTreeNode => {
    visited.add(folder.id);
    const pathLabel = parentPath ? `${parentPath} / ${folder.name}` : folder.name;
    pathMap.set(folder.id, pathLabel);

    const node: FolderTreeNode = {
      folder,
      depth,
      children: [],
      pathLabel,
    };
    flat.push(node);

    const ids = new Set<string>([folder.id]);
    const kids = childrenByParent.get(folder.id) ?? [];
    for (const child of kids) {
      if (visited.has(child.id)) continue;
      const childNode = visit(child, depth + 1, pathLabel);
      node.children.push(childNode);
      const childIds = subtreeIds.get(child.id);
      if (childIds) {
        for (const cid of childIds) ids.add(cid);
      }
    }
    subtreeIds.set(folder.id, ids);
    return node;
  };

  const roots = (childrenByParent.get(null) ?? []).map((f) => visit(f, 0, ""));

  return { roots, flat, subtreeIds, pathMap };
}

export function MediaLibraryDrawer({
  onPlaceAsset,
  onPlacePromptAsset,
}: MediaLibraryDrawerProps) {
  const open = useCanvasStore((s) => s.libraryOpen);
  const setOpen = useCanvasStore((s) => s.setLibraryOpen);
  const category = useCanvasStore((s) => s.libraryCategory);
  const setCategory = useCanvasStore((s) => s.setLibraryCategory);
  const assets = useCanvasStore((s) => s.assets);
  const promptAssets = useCanvasStore((s) => s.promptAssets);
  const assetFolders = useCanvasStore((s) => s.assetFolders);
  const localAssetsPath = useCanvasStore((s) => s.localAssetsPath);
  const refreshLibrary = useCanvasStore((s) => s.refreshLibrary);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);
  const updateAssetMetadata = useCanvasStore((s) => s.updateAssetMetadata);
  const deleteAsset = useCanvasStore((s) => s.deleteAsset);
  const createAssetFolder = useCanvasStore((s) => s.createAssetFolder);
  const updateAssetFolder = useCanvasStore((s) => s.updateAssetFolder);
  const deleteAssetFolder = useCanvasStore((s) => s.deleteAssetFolder);
  const createPromptAsset = useCanvasStore((s) => s.createPromptAsset);
  const updatePromptAsset = useCanvasStore((s) => s.updatePromptAsset);
  const deletePromptAsset = useCanvasStore((s) => s.deletePromptAsset);

  const [sourceTab, setSourceTab] = useState<"local" | "comfy">("local");
  const [comfyItems, setComfyItems] = useState<ComfyMediaItem[]>([]);
  const [loadingComfy, setLoadingComfy] = useState(false);
  const [refreshingLocal, setRefreshingLocal] = useState(false);

  // Per-category active folder filter
  const [folderByCat, setFolderByCat] = useState<
    Record<AssetLibraryCategory, FolderFilter>
  >({
    image: "all",
    video: "all",
    audio: "all",
    prompt: "all",
  });

  // Tree folder state: collapsed folder ids, inline creation (root or child), renaming, deletion, drag
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  /** null = not creating; "" = creating at root; folderId = creating subfolder under folderId */
  const [creatingParentId, setCreatingParentId] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingFolderName, setRenamingFolderName] = useState("");
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<
    string | null
  >(null);
  const [draggingItem, setDraggingItem] = useState<DragPayload | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  // Asset name & bound-prompt editing state
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [editingAssetName, setEditingAssetName] = useState("");
  const [editingAssetPrompt, setEditingAssetPrompt] = useState("");
  const [editingAssetFolderId, setEditingAssetFolderId] = useState<string>("");
  const [savingAsset, setSavingAsset] = useState(false);
  const [renamingAssetId, setRenamingAssetId] = useState<string | null>(null);
  const [renamingAssetName, setRenamingAssetName] = useState("");
  const [confirmDeleteAssetId, setConfirmDeleteAssetId] = useState<
    string | null
  >(null);

  // Prompt asset creation / editing state
  const [creatingPrompt, setCreatingPrompt] = useState(false);
  const [newPromptName, setNewPromptName] = useState("");
  const [newPromptContent, setNewPromptContent] = useState("");
  const [editingPromptId, setEditingPromptId] = useState<string | null>(null);
  const [editPromptName, setEditPromptName] = useState("");
  const [editPromptContent, setEditPromptContent] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const comfyKind: MediaKind = category === "prompt" ? "image" : category;

  useEffect(() => {
    if (!open || sourceTab !== "comfy") return;
    let cancelled = false;
    setLoadingComfy(true);
    api
      .getComfyMedia(comfyKind)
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
  }, [open, sourceTab, comfyKind]);

  const categoryFolders = useMemo(
    () => assetFolders.filter((f) => f.category === category),
    [assetFolders, category]
  );

  const folderTree = useMemo(
    () => buildFolderTree(categoryFolders),
    [categoryFolders]
  );

  if (!open) return null;

  const folderNameMap = new Map(categoryFolders.map((f) => [f.id, f.name]));

  const rawActiveFolder = folderByCat[category] ?? "all";
  const activeFolder: FolderFilter =
    rawActiveFolder === "all" ||
    rawActiveFolder === "uncategorized" ||
    categoryFolders.some((f) => f.id === rawActiveFolder)
      ? rawActiveFolder
      : "all";

  const setActiveFolder = (next: FolderFilter) => {
    setFolderByCat((prev) => ({ ...prev, [category]: next }));
  };

  const activeCustomFolderId =
    activeFolder !== "all" && activeFolder !== "uncategorized"
      ? activeFolder
      : undefined;

  const activeSubtreeIds = activeCustomFolderId
    ? folderTree.subtreeIds.get(activeCustomFolderId)
    : undefined;

  const categoryMediaAssets =
    category === "prompt" ? [] : assets.filter((a) => a.kind === category);

  const filteredAssets = categoryMediaAssets.filter((a) => {
    if (activeFolder === "all") return true;
    if (activeFolder === "uncategorized") return !a.folderId;
    return Boolean(a.folderId && activeSubtreeIds?.has(a.folderId));
  });

  const filteredPromptAssets = promptAssets.filter((p) => {
    if (activeFolder === "all") return true;
    if (activeFolder === "uncategorized") return !p.folderId;
    return Boolean(p.folderId && activeSubtreeIds?.has(p.folderId));
  });

  const currentCatMeta =
    CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  const getFolderItemCount = (target: FolderFilter) => {
    const list = category === "prompt" ? promptAssets : categoryMediaAssets;
    if (target === "all") return list.length;
    if (target === "uncategorized") {
      return list.filter((item) => !item.folderId).length;
    }
    const ids = folderTree.subtreeIds.get(target);
    if (!ids) return 0;
    return list.filter((item) => Boolean(item.folderId && ids.has(item.folderId)))
      .length;
  };

  const toggleCollapse = (folderId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const startCreateFolder = (parentId: string | null) => {
    setConfirmDeleteFolderId(null);
    setRenamingFolderId(null);
    if (parentId) {
      setCollapsedIds((prev) => ({ ...prev, [parentId]: false }));
    }
    setCreatingParentId(parentId ?? "");
    setNewFolderName("");
  };

  const handleCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    const targetParent = creatingParentId ? creatingParentId : null;
    setCreatingParentId(null);
    setNewFolderName("");
    if (!trimmed) return;
    const created = await createAssetFolder(category, trimmed, targetParent);
    setActiveFolder(created.id);
  };

  const commitFolderRename = async (folder: AssetFolderRecord) => {
    const trimmed = renamingFolderName.trim();
    setRenamingFolderId(null);
    if (!trimmed || trimmed === folder.name) return;
    await updateAssetFolder(folder.id, { name: trimmed });
  };

  const handleDeleteFolder = async (folderId: string) => {
    if (confirmDeleteFolderId !== folderId) {
      setConfirmDeleteFolderId(folderId);
      return;
    }
    const deletedSubtree = folderTree.subtreeIds.get(folderId);
    await deleteAssetFolder(folderId);
    setConfirmDeleteFolderId(null);
    if (
      activeFolder === folderId ||
      (deletedSubtree && deletedSubtree.has(activeFolder))
    ) {
      setActiveFolder("all");
    }
  };

  const handleUploadFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      const meta = await probeFileMetadata(file);
      await api.uploadAsset(file, {
        ...meta,
        ...(activeCustomFolderId ? { folderId: activeCustomFolderId } : {}),
      });
    }
    await refreshAssets();
  };

  const startDragItem = (e: React.DragEvent, payload: DragPayload) => {
    e.stopPropagation();
    setDraggingItem(payload);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
    e.dataTransfer.setData("text/plain", payload.id);
  };

  const endDragItem = () => {
    setDraggingItem(null);
    setDragOverTarget(null);
  };

  const canDropOnTarget = (
    payload: DragPayload | null,
    targetId: string
  ): boolean => {
    if (!payload) return true;
    if (payload.kind === "folder") {
      if (targetId === "uncategorized") return false;
      if (targetId === "root") return true;
      if (targetId === payload.id) return false;
      const draggedSubtree = folderTree.subtreeIds.get(payload.id);
      if (draggedSubtree?.has(targetId)) return false;
      return true;
    }
    // Media or prompt asset
    if (targetId === "root") return false;
    return true;
  };

  const handleFolderDragOver = (e: React.DragEvent, targetId: string) => {
    if (
      !draggingItem &&
      !Array.from(e.dataTransfer.types || []).includes(DRAG_MIME)
    ) {
      return;
    }
    if (!canDropOnTarget(draggingItem, targetId)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (dragOverTarget !== targetId) {
      setDragOverTarget(targetId);
    }
  };

  const handleFolderDrop = async (
    e: React.DragEvent,
    targetId: "root" | "uncategorized" | string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    let payload = draggingItem;
    if (!payload) {
      const raw = e.dataTransfer.getData(DRAG_MIME);
      if (raw) {
        try {
          payload = JSON.parse(raw) as DragPayload;
        } catch {
          // ignore
        }
      }
    }
    setDraggingItem(null);
    setDragOverTarget(null);
    if (!payload || !canDropOnTarget(payload, targetId)) return;

    if (payload.kind === "folder") {
      const nextParentId = targetId === "root" ? null : targetId;
      await updateAssetFolder(payload.id, { parentId: nextParentId });
      if (nextParentId) {
        setCollapsedIds((prev) => ({ ...prev, [nextParentId]: false }));
      }
      return;
    }

    const nextFolderId = targetId === "uncategorized" ? null : targetId;
    if (payload.kind === "media") {
      await updateAssetMetadata(payload.id, { folderId: nextFolderId });
    } else {
      await updatePromptAsset(payload.id, { folderId: nextFolderId });
    }
  };

  const openEditAssetPrompt = (asset: AssetRecord) => {
    setRenamingAssetId(null);
    setEditingAssetId(asset.id);
    setEditingAssetName(asset.name);
    setEditingAssetPrompt(asset.boundPrompt || "");
    setEditingAssetFolderId(asset.folderId || "");
  };

  const handleSaveAssetPrompt = async () => {
    if (!editingAssetId || savingAsset) return;
    setSavingAsset(true);
    try {
      const trimmedName = editingAssetName.trim();
      await updateAssetMetadata(editingAssetId, {
        ...(trimmedName ? { name: trimmedName } : {}),
        boundPrompt: editingAssetPrompt,
        folderId: editingAssetFolderId || null,
      });
      setEditingAssetId(null);
    } finally {
      setSavingAsset(false);
    }
  };

  const startInlineRename = (asset: AssetRecord) => {
    setConfirmDeleteAssetId(null);
    setRenamingAssetId(asset.id);
    setRenamingAssetName(asset.name);
  };

  const commitInlineRename = async (asset: AssetRecord) => {
    const nextName = renamingAssetName.trim();
    setRenamingAssetId(null);
    if (!nextName || nextName === asset.name) return;
    await updateAssetMetadata(asset.id, { name: nextName });
    if (editingAssetId === asset.id) {
      setEditingAssetName(nextName);
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    if (confirmDeleteAssetId !== assetId) {
      setConfirmDeleteAssetId(assetId);
      return;
    }
    await deleteAsset(assetId);
    setConfirmDeleteAssetId(null);
    if (editingAssetId === assetId) {
      setEditingAssetId(null);
    }
  };

  const handleCreatePrompt = async () => {
    if (!newPromptContent.trim() && !newPromptName.trim()) return;
    await createPromptAsset(
      newPromptName.trim() || "未命名提示词",
      newPromptContent,
      activeCustomFolderId ?? null
    );
    setNewPromptName("");
    setNewPromptContent("");
    setCreatingPrompt(false);
  };

  const handleSavePromptEdit = async () => {
    if (!editingPromptId) return;
    await updatePromptAsset(editingPromptId, {
      name: editPromptName.trim() || "未命名提示词",
      content: editPromptContent,
    });
    setEditingPromptId(null);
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

  const renderInlineFolderCreator = (depth: number) => (
    <div
      style={{ paddingLeft: `${depth * 14 + 8}px` }}
      className="flex items-center gap-1 py-1 pr-1.5"
    >
      <FolderPlus className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
      <input
        value={newFolderName}
        autoFocus
        onChange={(e) => setNewFolderName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void handleCreateFolder();
          else if (e.key === "Escape") {
            setCreatingParentId(null);
            setNewFolderName("");
          }
        }}
        placeholder={depth > 0 ? "输入子目录名称..." : "输入目录名称..."}
        className="min-w-0 flex-1 rounded-md border border-indigo-400/60 bg-[#0b0d12] px-1.5 py-0.5 text-[11px] text-white placeholder-slate-500 outline-none"
      />
      <button
        type="button"
        onClick={() => void handleCreateFolder()}
        className="rounded bg-indigo-600 p-0.5 text-white hover:bg-indigo-500"
        title="确认创建"
      >
        <Check className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={() => {
          setCreatingParentId(null);
          setNewFolderName("");
        }}
        className="rounded p-0.5 text-slate-400 hover:bg-white/8 hover:text-white"
        title="取消"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );

  const renderTreeNode = (node: FolderTreeNode) => {
    const { folder, depth, children } = node;
    const hasChildren =
      children.length > 0 || creatingParentId === folder.id;
    const isCollapsed = Boolean(collapsedIds[folder.id]);
    const isActive = activeFolder === folder.id;
    const isDragOver = dragOverTarget === folder.id;
    const isRenaming = renamingFolderId === folder.id;
    const isConfirmDelete = confirmDeleteFolderId === folder.id;
    const count = getFolderItemCount(folder.id);

    return (
      <div key={folder.id}>
        <div
          draggable={!isRenaming}
          onDragStart={(e) =>
            startDragItem(e, { kind: "folder", id: folder.id })
          }
          onDragEnd={endDragItem}
          onDragOver={(e) => handleFolderDragOver(e, folder.id)}
          onDragLeave={() => {
            if (dragOverTarget === folder.id) setDragOverTarget(null);
          }}
          onDrop={(e) => void handleFolderDrop(e, folder.id)}
          onMouseLeave={() => {
            if (isConfirmDelete) setConfirmDeleteFolderId(null);
          }}
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          className={`group/tree flex items-center gap-1 rounded-lg py-1 pr-1.5 text-[11px] transition-all ${
            draggingItem?.kind === "folder" && draggingItem.id === folder.id
              ? "opacity-45"
              : ""
          } ${
            isDragOver
              ? "bg-indigo-500/35 text-white ring-1 ring-indigo-400"
              : isActive
                ? "bg-indigo-500/20 text-white"
                : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
          }`}
        >
          {/* Expand / Collapse caret */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggleCollapse(folder.id);
            }}
            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-500 hover:text-white ${
              hasChildren ? "visible" : "invisible"
            }`}
            title={isCollapsed ? "展开子目录" : "收起子目录"}
          >
            {isCollapsed ? (
              <ChevronRight className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>

          {isRenaming ? (
            <input
              value={renamingFolderName}
              autoFocus
              onChange={(e) => setRenamingFolderName(e.target.value)}
              onBlur={() => void commitFolderRename(folder)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                else if (e.key === "Escape") setRenamingFolderId(null);
              }}
              onClick={(e) => e.stopPropagation()}
              className="min-w-0 flex-1 rounded border border-indigo-400/60 bg-[#0b0d12] px-1.5 py-0.5 text-[11px] text-white outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setActiveFolder(folder.id)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setRenamingFolderId(folder.id);
                setRenamingFolderName(folder.name);
              }}
              title={`${node.pathLabel}（单击查看，双击重命名，可拖入素材或移动目录）`}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              {isActive || isDragOver ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
              <span className="truncate">{folder.name}</span>
              <span className="shrink-0 font-mono text-[9px] text-slate-500">
                {count}
              </span>
            </button>
          )}

          {/* Row Actions: New Subfolder + Delete */}
          {!isRenaming && (
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  startCreateFolder(folder.id);
                }}
                className="rounded p-0.5 text-slate-400 opacity-0 transition-opacity group-hover/tree:opacity-100 hover:bg-indigo-500/25 hover:text-indigo-200"
                title="在此目录下新建子目录"
              >
                <FolderPlus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDeleteFolder(folder.id);
                }}
                className={`rounded p-0.5 transition-all ${
                  isConfirmDelete
                    ? "bg-red-600 text-white opacity-100"
                    : "text-slate-500 opacity-0 group-hover/tree:opacity-100 hover:bg-red-500/20 hover:text-red-300"
                }`}
                title={
                  isConfirmDelete
                    ? "再次点击确认删除此目录及子目录（素材将回到上级）"
                    : "删除目录"
                }
              >
                {isConfirmDelete ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
              </button>
            </div>
          )}
        </div>

        {/* Subtree children & inline child creator */}
        {!isCollapsed && (children.length > 0 || creatingParentId === folder.id) && (
          <div className="relative">
            {creatingParentId === folder.id &&
              renderInlineFolderCreator(depth + 1)}
            {children.map((child) => renderTreeNode(child))}
          </div>
        )}
      </div>
    );
  };

  const editingAsset = editingAssetId
    ? assets.find((a) => a.id === editingAssetId) ?? null
    : null;

  return (
    <aside className="fixed top-16 right-3 bottom-3 z-30 flex w-[352px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#131720]/95 shadow-2xl backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/8 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-white">资产库</span>
          <div className="flex items-center gap-0.5 rounded-lg bg-[#0b0d12] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setSourceTab("local")}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                sourceTab === "local"
                  ? "bg-white/12 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              本地资产
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab("comfy");
                if (category === "prompt") setCategory("image");
              }}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                sourceTab === "comfy"
                  ? "bg-white/12 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              ComfyUI
            </button>
          </div>
        </div>

        <div className="flex items-center gap-0.5">
          {sourceTab === "local" && (
            <>
              <button
                type="button"
                onClick={() => void api.openLocalAssetsFolder(category)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/8 hover:text-white"
                title={
                  localAssetsPath
                    ? `在资源管理器中打开本地目录 (${localAssetsPath})`
                    : "在资源管理器中打开本地资产目录"
                }
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setRefreshingLocal(true);
                  void refreshLibrary().finally(() =>
                    setRefreshingLocal(false)
                  );
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/8 hover:text-white"
                title="重新扫描本地资产目录"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshingLocal ? "animate-spin" : ""}`}
                />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/8 hover:text-white"
            title="关闭资产库"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="grid grid-cols-4 gap-1 border-b border-white/6 px-2.5 py-2">
        {CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const disabled = sourceTab === "comfy" && cat.id === "prompt";
          const active = category === cat.id && !disabled;
          const count =
            cat.id === "prompt"
              ? promptAssets.length
              : assets.filter((a) => a.kind === cat.id).length;
          return (
            <button
              key={cat.id}
              type="button"
              disabled={disabled}
              onClick={() => {
                setCategory(cat.id);
                setEditingAssetId(null);
                setCreatingParentId(null);
                setConfirmDeleteFolderId(null);
              }}
              title={cat.label}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-30 ${
                active
                  ? "bg-indigo-600/90 text-white shadow-sm"
                  : "bg-[#0b0d12] text-slate-400 hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              <div className="flex items-center gap-1">
                <Icon className="h-3 w-3" />
                <span>{cat.shortLabel}</span>
              </div>
              {sourceTab === "local" && (
                <span
                  className={`font-mono text-[9px] ${
                    active ? "text-indigo-100/80" : "text-slate-500"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {sourceTab === "local" ? (
        <>
          {/* Tree Folder Directory Panel */}
          <div className="border-b border-white/6 bg-[#0e1118]/80 px-2 py-2">
            {/* Top Row: All / Uncategorized / New Root Folder */}
            <div className="flex items-center justify-between gap-1 px-0.5 pb-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveFolder("all")}
                  onDragOver={(e) => handleFolderDragOver(e, "root")}
                  onDragLeave={() => {
                    if (dragOverTarget === "root") setDragOverTarget(null);
                  }}
                  onDrop={(e) => void handleFolderDrop(e, "root")}
                  title={
                    draggingItem?.kind === "folder"
                      ? "拖到此处将目录移回顶层"
                      : "查看全部资产"
                  }
                  className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] transition-all ${
                    dragOverTarget === "root"
                      ? "bg-indigo-500/35 text-white ring-1 ring-indigo-400"
                      : activeFolder === "all"
                        ? "bg-indigo-500/20 text-white"
                        : "text-slate-400 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <span>全部</span>
                  <span className="font-mono text-[9px] opacity-70">
                    {getFolderItemCount("all")}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveFolder("uncategorized")}
                  onDragOver={(e) => handleFolderDragOver(e, "uncategorized")}
                  onDragLeave={() => {
                    if (dragOverTarget === "uncategorized") {
                      setDragOverTarget(null);
                    }
                  }}
                  onDrop={(e) => void handleFolderDrop(e, "uncategorized")}
                  title="查看未分类资产，或将资产拖到此处移出目录"
                  className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] transition-all ${
                    dragOverTarget === "uncategorized"
                      ? "bg-amber-500/25 text-amber-100 ring-1 ring-amber-400"
                      : activeFolder === "uncategorized"
                        ? "bg-indigo-500/20 text-white"
                        : "text-slate-400 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <span>未分类</span>
                  <span className="font-mono text-[9px] opacity-70">
                    {getFolderItemCount("uncategorized")}
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => startCreateFolder(null)}
                className="flex items-center gap-1 rounded-lg border border-dashed border-white/15 px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-indigo-400/50 hover:bg-white/[0.04] hover:text-white"
                title={`在${currentCatMeta.label}根目录新建目录`}
              >
                <FolderPlus className="h-3 w-3" />
                <span>新建目录</span>
              </button>
            </div>

            {/* Tree Nodes */}
            {(folderTree.roots.length > 0 || creatingParentId === "") && (
              <div className="max-h-44 space-y-0.5 overflow-y-auto pr-0.5">
                {creatingParentId === "" && renderInlineFolderCreator(0)}
                {folderTree.roots.map((node) => renderTreeNode(node))}
              </div>
            )}

            {draggingItem && (
              <div className="mt-1.5 rounded-md bg-indigo-500/15 px-2 py-1 text-[10px] text-indigo-200">
                {draggingItem.kind === "folder"
                  ? "拖到目标目录可设为子目录，拖到「全部」移回顶层"
                  : "拖到树状目录中即可归类，拖到「未分类」移出目录"}
              </div>
            )}
          </div>

          {category === "prompt" ? (
            /* Prompt Asset Library */
            <>
              <div className="border-b border-white/6 p-2.5">
                {creatingPrompt ? (
                  <div className="space-y-2 rounded-xl border border-indigo-400/30 bg-[#0b0d12] p-2.5">
                    <input
                      value={newPromptName}
                      onChange={(e) => setNewPromptName(e.target.value)}
                      placeholder="提示词名称（如：清纯校园少女）"
                      className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400/60"
                    />
                    <textarea
                      value={newPromptContent}
                      onChange={(e) => setNewPromptContent(e.target.value)}
                      placeholder="输入提示词内容..."
                      rows={4}
                      className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs leading-relaxed text-white placeholder-slate-500 outline-none focus:border-indigo-400/60"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingPrompt(false);
                          setNewPromptName("");
                          setNewPromptContent("");
                        }}
                        className="rounded-lg px-2.5 py-1 text-[11px] text-slate-400 hover:bg-white/8 hover:text-white"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCreatePrompt()}
                        className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
                      >
                        <Check className="h-3 w-3" />
                        保存
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCreatingPrompt(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-[#0b0d12] py-2 text-xs text-slate-300 hover:border-indigo-400/50 hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {activeCustomFolderId
                      ? `在「${folderNameMap.get(activeCustomFolderId) || "当前目录"}」新建提示词`
                      : "新建提示词资产"}
                  </button>
                )}
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
                {filteredPromptAssets.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    {activeFolder === "all"
                      ? "暂无提示词资产，点击上方按钮新建"
                      : "当前目录为空，可拖入提示词到此目录"}
                  </div>
                ) : (
                  filteredPromptAssets.map((item) => {
                    const isEditing = editingPromptId === item.id;
                    const folderLabel = item.folderId
                      ? folderNameMap.get(item.folderId)
                      : undefined;
                    const showFolderBadge =
                      folderLabel && item.folderId !== activeCustomFolderId;
                    if (isEditing) {
                      return (
                        <div
                          key={item.id}
                          className="space-y-2 rounded-xl border border-indigo-400/40 bg-[#0b0d12] p-2.5"
                        >
                          <input
                            value={editPromptName}
                            onChange={(e) => setEditPromptName(e.target.value)}
                            className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-white outline-none focus:border-indigo-400/60"
                          />
                          <textarea
                            value={editPromptContent}
                            onChange={(e) =>
                              setEditPromptContent(e.target.value)
                            }
                            rows={4}
                            className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs leading-relaxed text-white outline-none focus:border-indigo-400/60"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingPromptId(null)}
                              className="rounded-lg px-2 py-1 text-[11px] text-slate-400 hover:bg-white/8 hover:text-white"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSavePromptEdit()}
                              className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
                            >
                              <Check className="h-3 w-3" />
                              保存
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) =>
                          startDragItem(e, { kind: "prompt", id: item.id })
                        }
                        onDragEnd={endDragItem}
                        className={`group cursor-grab rounded-xl border border-white/8 bg-[#0b0d12] p-2.5 transition-all hover:border-sky-400/40 active:cursor-grabbing ${
                          draggingItem?.kind === "prompt" &&
                          draggingItem.id === item.id
                            ? "opacity-45"
                            : ""
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onPlacePromptAsset(item)}
                              className="min-w-0 truncate text-left text-xs font-medium text-sky-300 hover:text-sky-200"
                              title="点击添加到画布，拖动可归类到目录"
                            >
                              {item.name}
                            </button>
                            {showFolderBadge && (
                              <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 text-[9px] text-slate-400">
                                {folderLabel}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPromptId(item.id);
                                setEditPromptName(item.name);
                                setEditPromptContent(item.content);
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-white/8 hover:text-white"
                              title="编辑提示词"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deletePromptAsset(item.id)}
                              className="rounded p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-300"
                              title="删除提示词"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onPlacePromptAsset(item)}
                          className="line-clamp-3 w-full text-left text-[11px] leading-relaxed text-slate-400 hover:text-slate-200"
                          title="点击添加到画布，拖动可归类到目录"
                        >
                          {item.content || "（空内容）"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            /* Media Asset Libraries: Image / Video / Audio */
            <>
              <div className="border-b border-white/6 p-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-[#0b0d12] py-2 text-xs text-slate-300 hover:border-indigo-400/50 hover:text-white"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {activeCustomFolderId
                    ? `上传到「${folderNameMap.get(activeCustomFolderId) || "当前目录"}」`
                    : `上传到${currentCatMeta.label}`}
                </button>
              </div>

              {/* Asset Name, Folder & Bound Prompt Editor Panel */}
              {editingAsset && (
                <div className="border-b border-indigo-400/25 bg-[#0e121a] p-2.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-indigo-300">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      <span className="truncate">编辑资产信息</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingAssetId(null)}
                      className="rounded p-0.5 text-slate-400 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <input
                      value={editingAssetName}
                      onChange={(e) => setEditingAssetName(e.target.value)}
                      placeholder="输入素材名称..."
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0b0d12] px-2 py-1 text-xs text-white placeholder-slate-500 outline-none focus:border-indigo-400/60"
                    />
                    {folderTree.flat.length > 0 && (
                      <select
                        value={editingAssetFolderId}
                        onChange={(e) =>
                          setEditingAssetFolderId(e.target.value)
                        }
                        className="max-w-[125px] rounded-lg border border-white/10 bg-[#0b0d12] px-1.5 py-1 text-[11px] text-slate-300 outline-none focus:border-indigo-400/60"
                        title="所属目录"
                      >
                        <option value="">未分类</option>
                        {folderTree.flat.map((n) => (
                          <option key={n.folder.id} value={n.folder.id}>
                            {n.pathLabel}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <textarea
                    value={editingAssetPrompt}
                    onChange={(e) => setEditingAssetPrompt(e.target.value)}
                    placeholder="输入该素材的绑定提示词（连入生成节点时将自动前置为 <Picture N>是...）"
                    rows={4}
                    className="w-full resize-none rounded-lg border border-white/10 bg-[#0b0d12] px-2 py-1.5 text-xs leading-relaxed text-white placeholder-slate-500 outline-none focus:border-indigo-400/60"
                  />
                  {promptAssets.length > 0 && (
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const found = promptAssets.find(
                            (p) => p.id === e.target.value
                          );
                          if (found) setEditingAssetPrompt(found.content);
                          e.target.value = "";
                        }}
                        className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0b0d12] px-2 py-1 text-[11px] text-slate-300 outline-none"
                      >
                        <option value="">从提示词资产库导入...</option>
                        {promptAssets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="mt-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingAssetId(null)}
                      className="rounded-lg px-2 py-1 text-[11px] text-slate-400 hover:bg-white/8 hover:text-white"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={savingAsset}
                      onClick={() => void handleSaveAssetPrompt()}
                      className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" />
                      保存修改
                    </button>
                  </div>
                </div>
              )}

              <div className="grid flex-1 grid-cols-2 content-start gap-2 overflow-y-auto p-2.5">
                {filteredAssets.length === 0 ? (
                  <div className="col-span-2 py-10 text-center text-xs text-slate-500">
                    {activeFolder === "all"
                      ? `当前${currentCatMeta.label}为空`
                      : "当前目录为空，可将素材拖到上方目录中"}
                  </div>
                ) : (
                  filteredAssets.map((asset) => {
                    const hasPrompt = Boolean(asset.boundPrompt?.trim());
                    const folderLabel = asset.folderId
                      ? folderNameMap.get(asset.folderId)
                      : undefined;
                    const showFolderBadge =
                      folderLabel && asset.folderId !== activeCustomFolderId;
                    return (
                      <div
                        key={asset.id}
                        draggable={renamingAssetId !== asset.id}
                        onDragStart={(e) =>
                          startDragItem(e, { kind: "media", id: asset.id })
                        }
                        onDragEnd={endDragItem}
                        className={`group relative overflow-hidden rounded-xl border bg-[#0b0d12] transition-all ${
                          draggingItem?.kind === "media" &&
                          draggingItem.id === asset.id
                            ? "opacity-45"
                            : ""
                        } ${
                          editingAssetId === asset.id
                            ? "border-indigo-400/70"
                            : "border-white/8 hover:border-indigo-400/50"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onPlaceAsset(asset)}
                          className="block w-full cursor-grab text-left active:cursor-grabbing"
                          title={
                            hasPrompt
                              ? `点击添加到画布，拖动可归类（绑定提示词：${asset.boundPrompt}）`
                              : "点击添加到画布，拖动可归类到目录"
                          }
                        >
                          <div className="relative flex aspect-video w-full items-center justify-center bg-black/40">
                            {asset.kind === "image" ? (
                              <img
                                src={asset.url}
                                alt={asset.name}
                                draggable={false}
                                className="h-full w-full object-cover"
                              />
                            ) : asset.kind === "video" ? (
                              <Film className="h-6 w-6 text-violet-400" />
                            ) : (
                              <Music className="h-6 w-6 text-amber-400" />
                            )}
                            <div className="absolute right-1 bottom-1 left-1 flex items-center justify-between gap-1">
                              {hasPrompt ? (
                                <span className="flex items-center gap-0.5 rounded bg-indigo-600/90 px-1.5 py-0.5 text-[9px] font-medium text-white shadow">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  提示词
                                </span>
                              ) : (
                                <span />
                              )}
                              {showFolderBadge && (
                                <span
                                  className="flex max-w-[82px] items-center gap-0.5 truncate rounded bg-black/75 px-1.5 py-0.5 text-[9px] text-slate-200 backdrop-blur-sm"
                                  title={
                                    asset.folderId
                                      ? folderTree.pathMap.get(asset.folderId)
                                      : undefined
                                  }
                                >
                                  <Folder className="h-2.5 w-2.5 shrink-0 text-indigo-300" />
                                  <span className="truncate">{folderLabel}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </button>

                        <div className="px-2 pt-1 pb-1">
                          {renamingAssetId === asset.id ? (
                            <input
                              value={renamingAssetName}
                              autoFocus
                              onChange={(e) =>
                                setRenamingAssetName(e.target.value)
                              }
                              onBlur={() => void commitInlineRename(asset)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.currentTarget.blur();
                                } else if (e.key === "Escape") {
                                  setRenamingAssetId(null);
                                }
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="w-full rounded border border-indigo-400/60 bg-white/[0.06] px-1 py-0.5 text-[11px] text-white outline-none"
                            />
                          ) : (
                            <div
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                startInlineRename(asset);
                              }}
                              title="双击重命名"
                              className="cursor-text truncate rounded px-0.5 text-[11px] text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white"
                            >
                              {asset.name}
                            </div>
                          )}
                          {hasPrompt && (
                            <div
                              onClick={() => onPlaceAsset(asset)}
                              className="cursor-pointer truncate px-0.5 text-[10px] text-slate-500"
                            >
                              {asset.boundPrompt}
                            </div>
                          )}
                        </div>

                        <div className="absolute top-1 right-1 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteAssetId(null);
                              openEditAssetPrompt(asset);
                            }}
                            className={`flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] backdrop-blur-sm transition-opacity ${
                              hasPrompt
                                ? "bg-black/75 text-indigo-300 opacity-90 hover:bg-indigo-600 hover:text-white"
                                : "bg-black/70 text-slate-300 opacity-0 group-hover:opacity-100 hover:bg-indigo-600 hover:text-white"
                            }`}
                            title="编辑素材名称、目录与绑定提示词"
                          >
                            <Pencil className="h-2.5 w-2.5" />
                            <span>编辑</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteAsset(asset.id);
                            }}
                            onMouseLeave={() => {
                              if (confirmDeleteAssetId === asset.id) {
                                setConfirmDeleteAssetId(null);
                              }
                            }}
                            className={`flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] backdrop-blur-sm transition-all ${
                              confirmDeleteAssetId === asset.id
                                ? "bg-red-600 text-white opacity-100"
                                : "bg-black/70 text-slate-300 opacity-0 group-hover:opacity-100 hover:bg-red-600 hover:text-white"
                            }`}
                            title={
                              confirmDeleteAssetId === asset.id
                                ? "再次点击确认删除该资产"
                                : "删除该资产"
                            }
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                            {confirmDeleteAssetId === asset.id && (
                              <span>确认</span>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </>
      ) : (
        /* ComfyUI Input Media */
        <>
          <div className="flex items-center justify-between border-b border-white/6 px-2.5 py-2">
            <span className="text-[11px] text-slate-400">
              ComfyUI 输入目录 · {currentCatMeta.shortLabel}
            </span>
            <button
              type="button"
              onClick={() => {
                setLoadingComfy(true);
                api
                  .getComfyMedia(comfyKind)
                  .then((r) => setComfyItems(r.items))
                  .finally(() => setLoadingComfy(false));
              }}
              className="rounded p-1 text-slate-400 hover:bg-white/8 hover:text-white"
              title="刷新 ComfyUI 目录"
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
        accept={currentCatMeta.accept || "image/*,video/*,audio/*"}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </aside>
  );
}
