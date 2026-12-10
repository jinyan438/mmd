import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  ASSETS_DIR,
  OUTPUTS_DIR,
  PROJECTS_DIR,
  ensureDataDirs,
} from "./config.ts";
import type {
  AssetRecord,
  CanvasProject,
  CanvasProjectMeta,
  MediaKind,
} from "../src/shared/types.ts";

const ASSETS_INDEX_PATH = path.join(ASSETS_DIR, "index.json");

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

function readAssetIndex(): Record<string, AssetRecord> {
  ensureDataDirs();
  if (!fs.existsSync(ASSETS_INDEX_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(ASSETS_INDEX_PATH, "utf-8"));
  } catch {
    return {};
  }
}

function writeAssetIndex(index: Record<string, AssetRecord>): void {
  ensureDataDirs();
  fs.writeFileSync(ASSETS_INDEX_PATH, JSON.stringify(index, null, 2), "utf-8");
}

function resolveExt(originalName: string, mimeType: string, kind: MediaKind): string {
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
  if ([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"].includes(ext)) return "video";
  if ([".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"].includes(ext)) return "audio";
  return "image";
}

export function saveUploadedAsset(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
  kind?: MediaKind,
  extra?: { width?: number; height?: number; durationSec?: number }
): AssetRecord {
  ensureDataDirs();
  const resolvedKind = kind ?? inferMediaKind(mimeType, originalName);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const index = readAssetIndex();
  const existing = Object.values(index).find(
    (item) => item.sha256 === sha256 && fs.existsSync(path.join(ASSETS_DIR, item.filename))
  );
  if (existing) {
    return existing;
  }

  const ext = resolveExt(originalName, mimeType, resolvedKind);
  const id = `ast_${sha256.slice(0, 16)}`;
  const filename = `${sha256.slice(0, 24)}${ext}`;
  const filePath = path.join(ASSETS_DIR, filename);
  fs.writeFileSync(filePath, buffer);

  const safeName =
    path.basename(originalName || `${resolvedKind}${ext}`).slice(0, 100) ||
    `${resolvedKind}${ext}`;

  const record: AssetRecord = {
    id,
    sha256,
    kind: resolvedKind,
    name: safeName,
    filename,
    mimeType: mimeType || "application/octet-stream",
    size: buffer.byteLength,
    url: `/media/assets/${encodeURIComponent(filename)}`,
    width: extra?.width,
    height: extra?.height,
    durationSec: extra?.durationSec,
    createdAt: Date.now(),
  };

  index[id] = record;
  writeAssetIndex(index);
  return record;
}

export function listAssets(): AssetRecord[] {
  const index = readAssetIndex();
  return Object.values(index)
    .filter((item) => fs.existsSync(path.join(ASSETS_DIR, item.filename)))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function getAssetById(id: string): AssetRecord | null {
  const index = readAssetIndex();
  const found = index[id];
  if (!found) return null;
  if (!fs.existsSync(path.join(ASSETS_DIR, found.filename))) return null;
  return found;
}

export function getAssetFilePath(asset: AssetRecord): string {
  return path.join(ASSETS_DIR, asset.filename);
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
