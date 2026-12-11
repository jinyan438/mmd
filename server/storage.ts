import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ASSETS_DIR,
  DATA_DIR,
  OUTPUTS_DIR,
  PROJECTS_DIR,
  ensureDataDirs,
} from "./config.ts";
import type {
  AssetFolderRecord,
  AssetLibraryCategory,
  AssetRecord,
  CanvasProject,
  CanvasProjectMeta,
  MediaKind,
  PromptAssetRecord,
} from "../src/shared/types.ts";

export const CATEGORY_DIRS: Record<AssetLibraryCategory, string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
  prompt: "提示词",
};

const ASSETS_META_PATH = path.join(DATA_DIR, "assets_meta.json");
const LEGACY_INDEX_PATH = path.join(ASSETS_DIR, "index.json");
const LEGACY_PROMPTS_PATH = path.join(ASSETS_DIR, "prompts.json");
const LEGACY_FOLDERS_PATH = path.join(ASSETS_DIR, "folders.json");

const EXT_BY_MIME: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/bmp": ".bmp",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "video/x-matroska": ".mkv",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/mpeg": ".mp3",
  "audio/mp3": ".mp3",
  "audio/flac": ".flac",
  "audio/ogg": ".ogg",
  "audio/mp4": ".m4a",
  "audio/aac": ".aac",
};

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".m4v": "video/x-m4v",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
};

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);
const VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"]);
const AUDIO_EXTS = new Set([".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"]);
const PROMPT_EXTS = new Set([".txt", ".md"]);

interface StoredMediaMeta {
  id: string;
  sha256: string;
  size: number;
  mtimeMs: number;
  width?: number;
  height?: number;
  durationSec?: number;
  boundPrompt?: string;
  createdAt: number;
}

interface StoredPromptMeta {
  id: string;
  createdAt: number;
}

interface AssetsMetaStore {
  mediaByPath: Record<string, StoredMediaMeta>;
  mediaBySha: Record<string, StoredMediaMeta>;
  promptByPath: Record<string, StoredPromptMeta>;
}

export interface LibrarySnapshot {
  assets: AssetRecord[];
  promptAssets: PromptAssetRecord[];
  folders: AssetFolderRecord[];
  localPath: string;
}

function toPosix(p: string): string {
  return p.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
}

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = (raw || "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\.+$/g, "")
    .trim()
    .slice(0, 80);
  if (!cleaned || cleaned === "." || cleaned === "..") return fallback;
  return cleaned;
}

function sanitizeFilename(raw: string, fallbackExt: string): string {
  const base = path.basename(raw || "");
  const ext = path.extname(base);
  const stem = ext ? base.slice(0, -ext.length) : base;
  const safeStem = sanitizeSegment(stem, "asset");
  const safeExt =
    ext && /^\.[a-zA-Z0-9]{1,8}$/.test(ext) ? ext.toLowerCase() : fallbackExt;
  return `${safeStem}${safeExt}`;
}

function makeAssetUrl(relPosixPath: string): string {
  const encoded = relPosixPath
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/media/assets/${encoded}`;
}

function ensureUniqueFilePath(dirAbs: string, desiredFilename: string): string {
  fs.mkdirSync(dirAbs, { recursive: true });
  const ext = path.extname(desiredFilename);
  const stem = ext ? desiredFilename.slice(0, -ext.length) : desiredFilename;
  let candidate = path.join(dirAbs, desiredFilename);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dirAbs, `${stem} (${counter})${ext}`);
    counter++;
  }
  return candidate;
}

function ensureUniqueDirPath(parentAbs: string, desiredName: string): string {
  fs.mkdirSync(parentAbs, { recursive: true });
  let candidate = path.join(parentAbs, desiredName);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(parentAbs, `${desiredName} (${counter})`);
    counter++;
  }
  return candidate;
}

function isInsideDir(targetPath: string, rootDir: string): boolean {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  return (
    resolvedTarget === resolvedRoot ||
    resolvedTarget.startsWith(resolvedRoot + path.sep)
  );
}

function getCategoryRootDir(category: AssetLibraryCategory): string {
  return path.join(ASSETS_DIR, CATEGORY_DIRS[category]);
}

function parseFolderId(
  folderId: string | null | undefined
): { category: AssetLibraryCategory; relDir: string } | null {
  if (!folderId || typeof folderId !== "string") return null;
  const colonIdx = folderId.indexOf(":");
  if (colonIdx === -1) return null;
  const category = folderId.slice(0, colonIdx) as AssetLibraryCategory;
  if (!["image", "video", "audio", "prompt"].includes(category)) return null;
  const relDir = toPosix(folderId.slice(colonIdx + 1));
  if (!relDir) return null;
  const parts = relDir.split("/");
  if (parts.some((p) => !p || p === "." || p === "..")) return null;
  return { category, relDir };
}

function folderIdToAbsDir(
  category: AssetLibraryCategory,
  folderId?: string | null
): string {
  const catRoot = getCategoryRootDir(category);
  const parsed = parseFolderId(folderId);
  if (!parsed || parsed.category !== category) return catRoot;
  const target = path.resolve(catRoot, ...parsed.relDir.split("/"));
  return isInsideDir(target, catRoot) ? target : catRoot;
}

function readMetaStore(): AssetsMetaStore {
  ensureDataDirs();
  if (!fs.existsSync(ASSETS_META_PATH)) {
    return { mediaByPath: {}, mediaBySha: {}, promptByPath: {} };
  }
  try {
    const parsed = JSON.parse(
      fs.readFileSync(ASSETS_META_PATH, "utf-8")
    ) as Partial<AssetsMetaStore>;
    return {
      mediaByPath: parsed.mediaByPath ?? {},
      mediaBySha: parsed.mediaBySha ?? {},
      promptByPath: parsed.promptByPath ?? {},
    };
  } catch {
    return { mediaByPath: {}, mediaBySha: {}, promptByPath: {} };
  }
}

function writeMetaStore(meta: AssetsMetaStore): void {
  ensureDataDirs();
  fs.writeFileSync(ASSETS_META_PATH, JSON.stringify(meta, null, 2), "utf-8");
}

function resolveExt(
  originalName: string,
  mimeType: string,
  kind: MediaKind
): string {
  const fromName = path.extname(originalName || "").toLowerCase();
  if (fromName && /^\.[a-z0-9]{1,8}$/.test(fromName)) {
    return fromName === ".jpeg" ? ".jpg" : fromName;
  }
  if (EXT_BY_MIME[mimeType.toLowerCase()]) {
    return EXT_BY_MIME[mimeType.toLowerCase()];
  }
  if (kind === "video") return ".mp4";
  if (kind === "audio") return ".wav";
  return ".png";
}

export function inferMediaKind(mimeType: string, filename: string): MediaKind {
  const lowerMime = (mimeType || "").toLowerCase();
  if (lowerMime.startsWith("video/")) return "video";
  if (lowerMime.startsWith("audio/")) return "audio";
  if (lowerMime.startsWith("image/")) return "image";
  const ext = path.extname(filename || "").toLowerCase();
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return "image";
}

function isMediaExtForKind(ext: string, kind: MediaKind): boolean {
  if (kind === "image") return IMAGE_EXTS.has(ext);
  if (kind === "video") return VIDEO_EXTS.has(ext);
  return AUDIO_EXTS.has(ext);
}

let initializedLibrary = false;

export function ensureAssetLibraryReady(): void {
  ensureDataDirs();
  for (const cat of Object.keys(CATEGORY_DIRS) as AssetLibraryCategory[]) {
    fs.mkdirSync(getCategoryRootDir(cat), { recursive: true });
  }
  if (initializedLibrary) return;
  initializedLibrary = true;
  migrateLegacyAssetsIfNeeded();
}

function migrateLegacyAssetsIfNeeded(): void {
  const hasLegacy =
    fs.existsSync(LEGACY_INDEX_PATH) ||
    fs.existsSync(LEGACY_FOLDERS_PATH) ||
    fs.existsSync(LEGACY_PROMPTS_PATH);
  if (!hasLegacy) return;

  const meta = readMetaStore();

  // 1. Migrate legacy virtual folders to real directories
  const legacyFolderPathMap = new Map<
    string,
    { category: AssetLibraryCategory; relDir: string }
  >();

  if (fs.existsSync(LEGACY_FOLDERS_PATH)) {
    try {
      const legacyFolders = JSON.parse(
        fs.readFileSync(LEGACY_FOLDERS_PATH, "utf-8")
      ) as Record<string, AssetFolderRecord>;

      const resolveLegacyFolderRel = (
        fid: string,
        visited = new Set<string>()
      ): string => {
        const f = legacyFolders[fid];
        if (!f || visited.has(fid)) return "";
        visited.add(fid);
        const safeName = sanitizeSegment(f.name, "文件夹");
        if (f.parentId && legacyFolders[f.parentId]) {
          const parentRel = resolveLegacyFolderRel(f.parentId, visited);
          return parentRel ? `${parentRel}/${safeName}` : safeName;
        }
        return safeName;
      };

      for (const f of Object.values(legacyFolders)) {
        if (!["image", "video", "audio", "prompt"].includes(f.category)) {
          continue;
        }
        const relDir = resolveLegacyFolderRel(f.id);
        if (!relDir) continue;
        legacyFolderPathMap.set(f.id, { category: f.category, relDir });
        const absDir = path.join(
          getCategoryRootDir(f.category),
          ...relDir.split("/")
        );
        fs.mkdirSync(absDir, { recursive: true });
      }
    } catch {
      // ignore corrupt legacy folders
    }
  }

  // 2. Migrate legacy hashed media files to human-readable paths inside category dirs
  if (fs.existsSync(LEGACY_INDEX_PATH)) {
    try {
      const legacyIndex = JSON.parse(
        fs.readFileSync(LEGACY_INDEX_PATH, "utf-8")
      ) as Record<string, AssetRecord>;

      for (const rec of Object.values(legacyIndex)) {
        const oldPath = path.join(ASSETS_DIR, rec.filename);
        if (!fs.existsSync(oldPath)) continue;
        const kind: MediaKind =
          rec.kind === "video" || rec.kind === "audio" ? rec.kind : "image";
        const folderInfo = rec.folderId
          ? legacyFolderPathMap.get(rec.folderId)
          : undefined;
        const targetDir =
          folderInfo && folderInfo.category === kind
            ? path.join(
                getCategoryRootDir(kind),
                ...folderInfo.relDir.split("/")
              )
            : getCategoryRootDir(kind);
        const fallbackExt =
          path.extname(rec.filename).toLowerCase() ||
          resolveExt(rec.name, rec.mimeType, kind);
        const desiredName = sanitizeFilename(rec.name || rec.filename, fallbackExt);
        const destPath = ensureUniqueFilePath(targetDir, desiredName);

        try {
          fs.renameSync(oldPath, destPath);
        } catch {
          fs.copyFileSync(oldPath, destPath);
          fs.unlinkSync(oldPath);
        }

        const stat = fs.statSync(destPath);
        const relPosix = toPosix(path.relative(ASSETS_DIR, destPath));
        const stored: StoredMediaMeta = {
          id: rec.id,
          sha256: rec.sha256,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          width: rec.width,
          height: rec.height,
          durationSec: rec.durationSec,
          boundPrompt: rec.boundPrompt,
          createdAt: rec.createdAt || Math.round(stat.birthtimeMs || stat.mtimeMs),
        };
        meta.mediaByPath[relPosix] = stored;
        meta.mediaBySha[rec.sha256] = stored;
      }
    } catch {
      // ignore corrupt legacy index
    }
  }

  // 3. Migrate legacy prompt assets to real .txt files inside 提示词/
  if (fs.existsSync(LEGACY_PROMPTS_PATH)) {
    try {
      const legacyPrompts = JSON.parse(
        fs.readFileSync(LEGACY_PROMPTS_PATH, "utf-8")
      ) as Record<string, PromptAssetRecord>;

      for (const p of Object.values(legacyPrompts)) {
        const folderInfo = p.folderId
          ? legacyFolderPathMap.get(p.folderId)
          : undefined;
        const targetDir =
          folderInfo && folderInfo.category === "prompt"
            ? path.join(
                getCategoryRootDir("prompt"),
                ...folderInfo.relDir.split("/")
              )
            : getCategoryRootDir("prompt");
        const safeName = sanitizeSegment(p.name, "未命名提示词");
        const destPath = ensureUniqueFilePath(targetDir, `${safeName}.txt`);
        fs.writeFileSync(destPath, p.content || "", "utf-8");
        const relPosix = toPosix(path.relative(ASSETS_DIR, destPath));
        meta.promptByPath[relPosix] = {
          id: p.id,
          createdAt: p.createdAt || Date.now(),
        };
      }
    } catch {
      // ignore corrupt legacy prompts
    }
  }

  writeMetaStore(meta);

  for (const legacyFile of [
    LEGACY_INDEX_PATH,
    LEGACY_PROMPTS_PATH,
    LEGACY_FOLDERS_PATH,
  ]) {
    if (fs.existsSync(legacyFile)) {
      try {
        fs.unlinkSync(legacyFile);
      } catch {
        // ignore
      }
    }
  }
}

function hashFileSha256(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function shouldSkipEntry(name: string): boolean {
  if (!name) return true;
  if (name.startsWith(".") || name.startsWith("~")) return true;
  const lower = name.toLowerCase();
  if (lower === "thumbs.db" || lower === "desktop.ini") return true;
  return false;
}

let cachedSnapshot: LibrarySnapshot | null = null;

export function syncLibraryFromDisk(): LibrarySnapshot {
  ensureAssetLibraryReady();
  const meta = readMetaStore();
  let metaDirty = false;

  const folders: AssetFolderRecord[] = [];
  const assets: AssetRecord[] = [];
  const promptAssets: PromptAssetRecord[] = [];

  const nextMediaByPath: Record<string, StoredMediaMeta> = {};
  const nextPromptByPath: Record<string, StoredPromptMeta> = {};
  const usedAssetIds = new Set<string>();
  const usedPromptIds = new Set<string>();

  const walkCategory = (
    category: AssetLibraryCategory,
    dirAbs: string,
    relDir: string
  ) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (shouldSkipEntry(entry.name)) continue;
      const entryAbs = path.join(dirAbs, entry.name);

      if (entry.isDirectory()) {
        const subRelDir = relDir ? `${relDir}/${entry.name}` : entry.name;
        let stat: fs.Stats;
        try {
          stat = fs.statSync(entryAbs);
        } catch {
          continue;
        }
        folders.push({
          id: `${category}:${subRelDir}`,
          category,
          name: entry.name,
          parentId: relDir ? `${category}:${relDir}` : null,
          createdAt: Math.round(stat.birthtimeMs || stat.mtimeMs),
        });
        walkCategory(category, entryAbs, subRelDir);
        continue;
      }

      if (!entry.isFile()) continue;

      const ext = path.extname(entry.name).toLowerCase();
      let stat: fs.Stats;
      try {
        stat = fs.statSync(entryAbs);
      } catch {
        continue;
      }

      const relFromAssets = toPosix(path.relative(ASSETS_DIR, entryAbs));
      const folderId = relDir ? `${category}:${relDir}` : null;

      if (category === "prompt") {
        if (!PROMPT_EXTS.has(ext)) continue;
        let content = "";
        try {
          content = fs.readFileSync(entryAbs, "utf-8");
        } catch {
          continue;
        }
        const existingMeta = meta.promptByPath[relFromAssets];
        let id = existingMeta?.id;
        if (!id || usedPromptIds.has(id)) {
          const pathHash = crypto
            .createHash("sha1")
            .update(relFromAssets)
            .digest("hex")
            .slice(0, 12);
          id = `prm_${pathHash}`;
          metaDirty = true;
        }
        usedPromptIds.add(id);

        const createdAt =
          existingMeta?.createdAt ?? Math.round(stat.birthtimeMs || stat.mtimeMs);
        nextPromptByPath[relFromAssets] = { id, createdAt };

        const displayName = entry.name.replace(/\.(txt|md)$/i, "");
        promptAssets.push({
          id,
          name: displayName || entry.name,
          content,
          folderId,
          createdAt,
          updatedAt: Math.round(stat.mtimeMs),
        });
      } else {
        if (!isMediaExtForKind(ext, category)) continue;
        const cached = meta.mediaByPath[relFromAssets];
        let stored: StoredMediaMeta;

        if (
          cached &&
          cached.size === stat.size &&
          Math.abs(cached.mtimeMs - stat.mtimeMs) < 1500
        ) {
          stored = cached;
        } else {
          let sha256: string;
          try {
            sha256 = hashFileSha256(entryAbs);
          } catch {
            continue;
          }
          const bySha = meta.mediaBySha[sha256];
          const baseId =
            (cached?.id && !usedAssetIds.has(cached.id) ? cached.id : null) ??
            (bySha?.id && !usedAssetIds.has(bySha.id) ? bySha.id : null) ??
            `ast_${sha256.slice(0, 16)}`;

          let finalId = baseId;
          if (usedAssetIds.has(finalId)) {
            const pathSuffix = crypto
              .createHash("sha1")
              .update(relFromAssets)
              .digest("hex")
              .slice(0, 6);
            finalId = `ast_${sha256.slice(0, 10)}_${pathSuffix}`;
          }

          stored = {
            id: finalId,
            sha256,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            width: cached?.width ?? bySha?.width,
            height: cached?.height ?? bySha?.height,
            durationSec: cached?.durationSec ?? bySha?.durationSec,
            boundPrompt: cached?.boundPrompt ?? bySha?.boundPrompt,
            createdAt:
              cached?.createdAt ??
              bySha?.createdAt ??
              Math.round(stat.birthtimeMs || stat.mtimeMs),
          };
          metaDirty = true;
        }

        if (usedAssetIds.has(stored.id)) {
          const pathSuffix = crypto
            .createHash("sha1")
            .update(relFromAssets)
            .digest("hex")
            .slice(0, 6);
          stored = { ...stored, id: `ast_${stored.sha256.slice(0, 10)}_${pathSuffix}` };
          metaDirty = true;
        }
        usedAssetIds.add(stored.id);

        nextMediaByPath[relFromAssets] = stored;
        meta.mediaBySha[stored.sha256] = stored;

        assets.push({
          id: stored.id,
          sha256: stored.sha256,
          kind: category,
          name: entry.name,
          filename: relFromAssets,
          mimeType: MIME_BY_EXT[ext] || "application/octet-stream",
          size: stat.size,
          url: makeAssetUrl(relFromAssets),
          width: stored.width,
          height: stored.height,
          durationSec: stored.durationSec,
          boundPrompt: stored.boundPrompt,
          folderId,
          createdAt: stored.createdAt,
        });
      }
    }
  };

  for (const cat of Object.keys(CATEGORY_DIRS) as AssetLibraryCategory[]) {
    walkCategory(cat, getCategoryRootDir(cat), "");
  }

  if (
    metaDirty ||
    Object.keys(meta.mediaByPath).length !==
      Object.keys(nextMediaByPath).length ||
    Object.keys(meta.promptByPath).length !==
      Object.keys(nextPromptByPath).length
  ) {
    meta.mediaByPath = nextMediaByPath;
    meta.promptByPath = nextPromptByPath;
    writeMetaStore(meta);
  }

  folders.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  assets.sort((a, b) => b.createdAt - a.createdAt);
  promptAssets.sort((a, b) => b.updatedAt - a.updatedAt);

  cachedSnapshot = {
    assets,
    promptAssets,
    folders,
    localPath: ASSETS_DIR,
  };
  return cachedSnapshot;
}

export function getLibrarySnapshot(forceRescan = true): LibrarySnapshot {
  if (!forceRescan && cachedSnapshot) return cachedSnapshot;
  return syncLibraryFromDisk();
}

export function listAssets(): AssetRecord[] {
  return syncLibraryFromDisk().assets;
}

export function getAssetById(id: string): AssetRecord | null {
  const snap = syncLibraryFromDisk();
  return snap.assets.find((a) => a.id === id) ?? null;
}

export function getAssetFilePath(asset: AssetRecord): string {
  const target = path.resolve(ASSETS_DIR, ...asset.filename.split("/"));
  return target;
}

export function saveUploadedAsset(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  kind?: MediaKind,
  extra?: {
    width?: number;
    height?: number;
    durationSec?: number;
    folderId?: string;
  }
): AssetRecord {
  ensureAssetLibraryReady();
  const resolvedKind = kind ?? inferMediaKind(mimeType, originalName);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const snap = syncLibraryFromDisk();

  const targetDir = folderIdToAbsDir(resolvedKind, extra?.folderId);
  const existing = snap.assets.find((a) => a.sha256 === sha256);
  if (existing) {
    if (extra?.folderId && existing.folderId !== extra.folderId) {
      const moved = updateAsset(existing.id, { folderId: extra.folderId });
      if (moved) return moved;
    }
    return existing;
  }

  const ext = resolveExt(originalName, mimeType, resolvedKind);
  const desiredName = sanitizeFilename(
    originalName || `${resolvedKind}${ext}`,
    ext
  );
  const destPath = ensureUniqueFilePath(targetDir, desiredName);
  fs.writeFileSync(destPath, buffer);

  const stat = fs.statSync(destPath);
  const relPosix = toPosix(path.relative(ASSETS_DIR, destPath));
  const id = `ast_${sha256.slice(0, 16)}`;

  const meta = readMetaStore();
  const stored: StoredMediaMeta = {
    id,
    sha256,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    width: extra?.width,
    height: extra?.height,
    durationSec: extra?.durationSec,
    createdAt: Date.now(),
  };
  meta.mediaByPath[relPosix] = stored;
  meta.mediaBySha[sha256] = stored;
  writeMetaStore(meta);

  const refreshed = syncLibraryFromDisk();
  return (
    refreshed.assets.find((a) => a.filename === relPosix) ??
    refreshed.assets.find((a) => a.id === id)!
  );
}

export function updateAsset(
  id: string,
  patch: { name?: string; boundPrompt?: string; folderId?: string | null }
): AssetRecord | null {
  const snap = syncLibraryFromDisk();
  const found = snap.assets.find((a) => a.id === id);
  if (!found) return null;

  const oldAbs = getAssetFilePath(found);
  if (!fs.existsSync(oldAbs)) return null;

  const meta = readMetaStore();
  const oldRel = found.filename;
  const oldExt = path.extname(oldAbs).toLowerCase();

  let targetDir = path.dirname(oldAbs);
  if (patch.folderId !== undefined) {
    targetDir = folderIdToAbsDir(found.kind, patch.folderId);
  }

  let targetName = path.basename(oldAbs);
  if (typeof patch.name === "string" && patch.name.trim()) {
    const rawTrimmed = patch.name.trim();
    const hasExt = path.extname(rawTrimmed);
    const desired = hasExt ? rawTrimmed : `${rawTrimmed}${oldExt}`;
    targetName = sanitizeFilename(desired, oldExt);
  }

  let finalAbs = oldAbs;
  const desiredAbs = path.join(targetDir, targetName);
  if (path.resolve(desiredAbs) !== path.resolve(oldAbs)) {
    fs.mkdirSync(targetDir, { recursive: true });
    finalAbs = fs.existsSync(desiredAbs)
      ? ensureUniqueFilePath(targetDir, targetName)
      : desiredAbs;
    fs.renameSync(oldAbs, finalAbs);
  }

  const newRel = toPosix(path.relative(ASSETS_DIR, finalAbs));
  const stat = fs.statSync(finalAbs);
  const existingMeta = meta.mediaByPath[oldRel] ?? meta.mediaBySha[found.sha256];
  const nextMeta: StoredMediaMeta = {
    id: found.id,
    sha256: found.sha256,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    width: existingMeta?.width ?? found.width,
    height: existingMeta?.height ?? found.height,
    durationSec: existingMeta?.durationSec ?? found.durationSec,
    boundPrompt:
      typeof patch.boundPrompt === "string"
        ? patch.boundPrompt
        : existingMeta?.boundPrompt ?? found.boundPrompt,
    createdAt: existingMeta?.createdAt ?? found.createdAt,
  };

  if (oldRel !== newRel) {
    delete meta.mediaByPath[oldRel];
  }
  meta.mediaByPath[newRel] = nextMeta;
  meta.mediaBySha[found.sha256] = nextMeta;
  writeMetaStore(meta);

  const refreshed = syncLibraryFromDisk();
  return refreshed.assets.find((a) => a.filename === newRel) ?? null;
}

export function deleteAsset(id: string): boolean {
  const snap = syncLibraryFromDisk();
  const found = snap.assets.find((a) => a.id === id);
  if (!found) return false;

  const absPath = getAssetFilePath(found);
  if (fs.existsSync(absPath)) {
    try {
      fs.unlinkSync(absPath);
    } catch {
      return false;
    }
  }

  const meta = readMetaStore();
  delete meta.mediaByPath[found.filename];
  writeMetaStore(meta);
  syncLibraryFromDisk();
  return true;
}

export function listPromptAssets(): PromptAssetRecord[] {
  return syncLibraryFromDisk().promptAssets;
}

export function createPromptAsset(
  name: string,
  content: string,
  folderId?: string | null
): PromptAssetRecord {
  ensureAssetLibraryReady();
  const targetDir = folderIdToAbsDir("prompt", folderId);
  const safeName = sanitizeSegment(name || "未命名提示词", "未命名提示词");
  const destPath = ensureUniqueFilePath(targetDir, `${safeName}.txt`);
  fs.writeFileSync(destPath, content || "", "utf-8");

  const relPosix = toPosix(path.relative(ASSETS_DIR, destPath));
  const now = Date.now();
  const id = `prm_${now.toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const meta = readMetaStore();
  meta.promptByPath[relPosix] = { id, createdAt: now };
  writeMetaStore(meta);

  const refreshed = syncLibraryFromDisk();
  return refreshed.promptAssets.find((p) => p.id === id)!;
}

export function updatePromptAsset(
  id: string,
  patch: { name?: string; content?: string; folderId?: string | null }
): PromptAssetRecord | null {
  const snap = syncLibraryFromDisk();
  const found = snap.promptAssets.find((p) => p.id === id);
  if (!found) return null;

  const meta = readMetaStore();
  const oldRelEntry = Object.entries(meta.promptByPath).find(
    ([, v]) => v.id === id
  );
  if (!oldRelEntry) return null;
  const oldRel = oldRelEntry[0];
  const oldAbs = path.resolve(ASSETS_DIR, ...oldRel.split("/"));
  if (!fs.existsSync(oldAbs)) return null;

  const oldExt = path.extname(oldAbs).toLowerCase() || ".txt";
  let targetDir = path.dirname(oldAbs);
  if (patch.folderId !== undefined) {
    targetDir = folderIdToAbsDir("prompt", patch.folderId);
  }

  let targetName = path.basename(oldAbs);
  if (typeof patch.name === "string" && patch.name.trim()) {
    const safeStem = sanitizeSegment(patch.name.trim(), "未命名提示词");
    targetName = `${safeStem}${oldExt}`;
  }

  let finalAbs = oldAbs;
  const desiredAbs = path.join(targetDir, targetName);
  if (path.resolve(desiredAbs) !== path.resolve(oldAbs)) {
    fs.mkdirSync(targetDir, { recursive: true });
    finalAbs = fs.existsSync(desiredAbs)
      ? ensureUniqueFilePath(targetDir, targetName)
      : desiredAbs;
    fs.renameSync(oldAbs, finalAbs);
  }

  if (typeof patch.content === "string") {
    fs.writeFileSync(finalAbs, patch.content, "utf-8");
  }

  const newRel = toPosix(path.relative(ASSETS_DIR, finalAbs));
  if (newRel !== oldRel) {
    delete meta.promptByPath[oldRel];
    meta.promptByPath[newRel] = { id: found.id, createdAt: found.createdAt };
    writeMetaStore(meta);
  }

  const refreshed = syncLibraryFromDisk();
  return refreshed.promptAssets.find((p) => p.id === id) ?? null;
}

export function deletePromptAsset(id: string): boolean {
  const snap = syncLibraryFromDisk();
  const found = snap.promptAssets.find((p) => p.id === id);
  if (!found) return false;

  const meta = readMetaStore();
  const entry = Object.entries(meta.promptByPath).find(([, v]) => v.id === id);
  if (!entry) return false;

  const [relPosix] = entry;
  const absPath = path.resolve(ASSETS_DIR, ...relPosix.split("/"));
  if (fs.existsSync(absPath)) {
    try {
      fs.unlinkSync(absPath);
    } catch {
      return false;
    }
  }
  delete meta.promptByPath[relPosix];
  writeMetaStore(meta);
  syncLibraryFromDisk();
  return true;
}

export function listAssetFolders(): AssetFolderRecord[] {
  return syncLibraryFromDisk().folders;
}

export function createAssetFolder(
  category: AssetLibraryCategory,
  name: string,
  parentId?: string | null
): AssetFolderRecord {
  ensureAssetLibraryReady();
  const parentAbs = folderIdToAbsDir(category, parentId);
  const safeName = sanitizeSegment(name || "新建文件夹", "新建文件夹");
  const destAbs = ensureUniqueDirPath(parentAbs, safeName);
  fs.mkdirSync(destAbs, { recursive: true });

  const relDir = toPosix(path.relative(getCategoryRootDir(category), destAbs));
  const id = `${category}:${relDir}`;
  const refreshed = syncLibraryFromDisk();
  return refreshed.folders.find((f) => f.id === id)!;
}

export function updateAssetFolder(
  id: string,
  patch: { name?: string; parentId?: string | null }
): AssetFolderRecord | null {
  ensureAssetLibraryReady();
  const parsed = parseFolderId(id);
  if (!parsed) return null;

  const { category, relDir } = parsed;
  const catRoot = getCategoryRootDir(category);
  const oldAbs = path.resolve(catRoot, ...relDir.split("/"));
  if (!isInsideDir(oldAbs, catRoot) || !fs.existsSync(oldAbs)) return null;

  let targetParentAbs = path.dirname(oldAbs);
  if (patch.parentId !== undefined) {
    if (patch.parentId === null || patch.parentId === "") {
      targetParentAbs = catRoot;
    } else {
      const targetParent = folderIdToAbsDir(category, patch.parentId);
      // Prevent moving a folder into itself or its own descendant
      if (isInsideDir(targetParent, oldAbs)) {
        return null;
      }
      targetParentAbs = targetParent;
    }
  }

  const desiredName =
    typeof patch.name === "string" && patch.name.trim()
      ? sanitizeSegment(patch.name.trim(), path.basename(oldAbs))
      : path.basename(oldAbs);

  const desiredAbs = path.join(targetParentAbs, desiredName);
  let finalAbs = oldAbs;
  if (path.resolve(desiredAbs) !== path.resolve(oldAbs)) {
    fs.mkdirSync(targetParentAbs, { recursive: true });
    finalAbs = fs.existsSync(desiredAbs)
      ? ensureUniqueDirPath(targetParentAbs, desiredName)
      : desiredAbs;
    fs.renameSync(oldAbs, finalAbs);

    // Update meta paths for files inside the renamed/moved directory
    const oldPrefix = toPosix(path.relative(ASSETS_DIR, oldAbs)) + "/";
    const newPrefix = toPosix(path.relative(ASSETS_DIR, finalAbs)) + "/";
    const meta = readMetaStore();
    let changed = false;

    const nextMediaByPath: Record<string, StoredMediaMeta> = {};
    for (const [k, v] of Object.entries(meta.mediaByPath)) {
      if (k.startsWith(oldPrefix)) {
        nextMediaByPath[newPrefix + k.slice(oldPrefix.length)] = v;
        changed = true;
      } else {
        nextMediaByPath[k] = v;
      }
    }
    const nextPromptByPath: Record<string, StoredPromptMeta> = {};
    for (const [k, v] of Object.entries(meta.promptByPath)) {
      if (k.startsWith(oldPrefix)) {
        nextPromptByPath[newPrefix + k.slice(oldPrefix.length)] = v;
        changed = true;
      } else {
        nextPromptByPath[k] = v;
      }
    }
    if (changed) {
      meta.mediaByPath = nextMediaByPath;
      meta.promptByPath = nextPromptByPath;
      writeMetaStore(meta);
    }
  }

  const newRelDir = toPosix(path.relative(catRoot, finalAbs));
  const newId = `${category}:${newRelDir}`;
  const refreshed = syncLibraryFromDisk();
  return refreshed.folders.find((f) => f.id === newId) ?? null;
}

export function deleteAssetFolder(id: string): boolean {
  ensureAssetLibraryReady();
  const parsed = parseFolderId(id);
  if (!parsed) return false;

  const { category, relDir } = parsed;
  const catRoot = getCategoryRootDir(category);
  const targetAbs = path.resolve(catRoot, ...relDir.split("/"));
  if (
    targetAbs === path.resolve(catRoot) ||
    !isInsideDir(targetAbs, catRoot) ||
    !fs.existsSync(targetAbs)
  ) {
    return false;
  }

  // Safely rescue all files inside this folder (and subfolders) into the parent directory
  const parentAbs = path.dirname(targetAbs);
  const meta = readMetaStore();
  let metaChanged = false;

  const rescueFiles = (dirAbs: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dirAbs, entry.name);
      if (entry.isDirectory()) {
        rescueFiles(fullPath);
      } else if (entry.isFile() && !shouldSkipEntry(entry.name)) {
        const oldRel = toPosix(path.relative(ASSETS_DIR, fullPath));
        const destAbs = ensureUniqueFilePath(parentAbs, entry.name);
        fs.renameSync(fullPath, destAbs);
        const newRel = toPosix(path.relative(ASSETS_DIR, destAbs));
        if (meta.mediaByPath[oldRel]) {
          meta.mediaByPath[newRel] = meta.mediaByPath[oldRel];
          delete meta.mediaByPath[oldRel];
          metaChanged = true;
        }
        if (meta.promptByPath[oldRel]) {
          meta.promptByPath[newRel] = meta.promptByPath[oldRel];
          delete meta.promptByPath[oldRel];
          metaChanged = true;
        }
      }
    }
  };

  rescueFiles(targetAbs);
  if (metaChanged) {
    writeMetaStore(meta);
  }

  fs.rmSync(targetAbs, { recursive: true, force: true });
  syncLibraryFromDisk();
  return true;
}

export function watchAssetLibrary(
  onChange: (snapshot: LibrarySnapshot) => void
): () => void {
  ensureAssetLibraryReady();
  let timer: NodeJS.Timeout | null = null;
  let lastSig = "";

  const computeSig = (snap: LibrarySnapshot) =>
    JSON.stringify({
      f: snap.folders.map((x) => `${x.id}|${x.parentId ?? ""}`),
      a: snap.assets.map(
        (x) =>
          `${x.id}|${x.filename}|${x.size}|${x.boundPrompt ?? ""}|${x.folderId ?? ""}`
      ),
      p: snap.promptAssets.map(
        (x) => `${x.id}|${x.name}|${x.folderId ?? ""}|${x.updatedAt}|${x.content.length}`
      ),
    });

  lastSig = computeSig(syncLibraryFromDisk());

  const scheduleSync = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      try {
        const snap = syncLibraryFromDisk();
        const sig = computeSig(snap);
        if (sig !== lastSig) {
          lastSig = sig;
          onChange(snap);
        }
      } catch {
        // ignore transient fs lock errors while user is copying files
      }
    }, 350);
  };

  let watcher: fs.FSWatcher | null = null;
  try {
    watcher = fs.watch(ASSETS_DIR, { recursive: true }, (_event, filename) => {
      if (filename && shouldSkipEntry(path.basename(String(filename)))) return;
      scheduleSync();
    });
  } catch {
    // Fallback if recursive watch is unsupported on platform
  }

  return () => {
    if (timer) clearTimeout(timer);
    watcher?.close();
  };
}

export function getOutputFilePath(filename: string): string {
  ensureDataDirs();
  return path.join(OUTPUTS_DIR, path.basename(filename));
}

function safeProjectId(id: string): string {
  const cleaned = (id || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || "default";
}

export function listProjects(): CanvasProjectMeta[] {
  ensureDataDirs();
  const files = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith(".json"));
  const list: CanvasProjectMeta[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(PROJECTS_DIR, file), "utf-8")
      ) as CanvasProject;
      list.push({
        id: parsed.id,
        name: parsed.name || "Untitled",
        updatedAt: parsed.updatedAt || 0,
        nodeCount: Array.isArray(parsed.nodes) ? parsed.nodes.length : 0,
      });
    } catch {
      // Ignore corrupt project JSON
    }
  }
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getProject(id: string): CanvasProject | null {
  ensureDataDirs();
  const pid = safeProjectId(id);
  const filePath = path.join(PROJECTS_DIR, `${pid}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as CanvasProject;
  } catch {
    return null;
  }
}

export function saveProject(project: CanvasProject): CanvasProject {
  ensureDataDirs();
  const pid = safeProjectId(project.id);
  const saved: CanvasProject = {
    id: pid,
    name: (project.name || "新项目").trim().slice(0, 80) || "新项目",
    nodes: Array.isArray(project.nodes) ? project.nodes : [],
    edges: Array.isArray(project.edges) ? project.edges : [],
    viewport: project.viewport ?? { x: 0, y: 0, zoom: 1 },
    updatedAt: Date.now(),
  };
  fs.writeFileSync(
    path.join(PROJECTS_DIR, `${pid}.json`),
    JSON.stringify(saved, null, 2),
    "utf-8"
  );
  return saved;
}

export function deleteProject(id: string): boolean {
  ensureDataDirs();
  const pid = safeProjectId(id);
  const filePath = path.join(PROJECTS_DIR, `${pid}.json`);
  if (!fs.existsSync(filePath)) return false;
  fs.unlinkSync(filePath);
  return true;
}
