import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import cors from "cors";
import express from "express";
import multer from "multer";
import { WebSocketServer } from "ws";
import {
  ASSETS_DIR,
  DIST_DIR,
  OUTPUTS_DIR,
  ensureDataDirs,
  getActiveWorkflow,
  getSettings,
  resetCustomWorkflow,
  saveCustomWorkflow,
  saveSettings,
  summarizeWorkflow,
  type ComfyApiGraph,
} from "./config.ts";
import {
  checkComfyStatus,
  jobManager,
  listComfyInputMedia,
} from "./comfyBridge.ts";
import {
  deleteProject,
  getProject,
  inferMediaKind,
  listAssets,
  listProjects,
  saveProject,
  saveUploadedAsset,
} from "./storage.ts";
import type {
  CanvasProject,
  GenerateJobPayload,
  MediaKind,
} from "../src/shared/types.ts";

ensureDataDirs();

const app = express();
app.use(cors());
app.use(express.json({ limit: "20mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 },
});

app.use("/media/assets", express.static(ASSETS_DIR));
app.use("/media/outputs", express.static(OUTPUTS_DIR));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/settings", (_req, res) => {
  res.json(getSettings());
});

app.put("/api/settings", (req, res) => {
  const saved = saveSettings({ comfyUrl: req.body?.comfyUrl });
  res.json(saved);
});

app.get("/api/workflow", (_req, res) => {
  const workflow = getActiveWorkflow();
  res.json({
    workflow,
    summary: summarizeWorkflow(workflow),
  });
});

app.put("/api/workflow", (req, res) => {
  const candidate = req.body?.workflow as ComfyApiGraph | undefined;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    res.status(400).json({ error: "无效的 ComfyUI API Workflow JSON" });
    return;
  }
  const summary = summarizeWorkflow(candidate);
  if (!summary.directorNodeId || !summary.videoCombineNodeId) {
    res.status(400).json({
      error:
        "工作流必须包含 ComfyMiniMaxH3Director 和 VHS_VideoCombine 节点（请导出 API Format JSON）",
    });
    return;
  }
  saveCustomWorkflow(candidate);
  res.json({ workflow: candidate, summary });
});

app.post("/api/workflow/reset", (_req, res) => {
  resetCustomWorkflow();
  const workflow = getActiveWorkflow();
  res.json({
    workflow,
    summary: summarizeWorkflow(workflow),
  });
});

app.get("/api/comfy/status", async (req, res) => {
  const overrideUrl =
    typeof req.query.url === "string" ? req.query.url : undefined;
  const status = await checkComfyStatus(overrideUrl);
  res.json(status);
});

app.get("/api/comfy/media", async (req, res) => {
  const kind = String(req.query.kind || "image") as MediaKind;
  if (!["image", "video", "audio"].includes(kind)) {
    res.status(400).json({ error: "Invalid kind" });
    return;
  }
  try {
    const items = await listComfyInputMedia(kind);
    res.json({ items });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : String(err),
      items: [],
    });
  }
});

app.get("/api/comfy/view", async (req, res) => {
  const filename = String(req.query.filename || "");
  if (!filename) {
    res.status(400).send("Missing filename");
    return;
  }
  const comfyUrl = getSettings().comfyUrl;
  const query = new URLSearchParams({
    filename,
    subfolder: String(req.query.subfolder || ""),
    type: String(req.query.type || "output"),
  });
  try {
    const upstream = await fetch(`${comfyUrl}/view?${query.toString()}`);
    if (!upstream.ok) {
      res.status(upstream.status).send("ComfyUI view failed");
      return;
    }
    const contentType = upstream.headers.get("content-type");
    if (contentType) res.setHeader("Content-Type", contentType);
    const len = upstream.headers.get("content-length");
    if (len) res.setHeader("Content-Length", len);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    res.status(502).send(err instanceof Error ? err.message : String(err));
  }
});

app.get("/api/assets", (_req, res) => {
  res.json({ assets: listAssets() });
});

app.post("/api/assets/upload", upload.single("file"), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "未接收到文件" });
    return;
  }
  const kind = inferMediaKind(req.file.mimetype, req.file.originalname);
  const width = req.body?.width ? Number(req.body.width) : undefined;
  const height = req.body?.height ? Number(req.body.height) : undefined;
  const durationSec = req.body?.durationSec
    ? Number(req.body.durationSec)
    : undefined;
  const originalName = Buffer.from(req.file.originalname, "latin1").toString(
    "utf8"
  );
  const record = saveUploadedAsset(
    req.file.buffer,
    originalName,
    req.file.mimetype,
    kind,
    { width, height, durationSec }
  );
  res.json({ asset: record });
});

app.post("/api/assets/from-dataurl", (req, res) => {
  const dataUrl = String(req.body?.dataUrl || "");
  const name = String(req.body?.name || "frame.png");
  const match = /^data:([^;,]+);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) {
    res.status(400).json({ error: "无效的 DataURL" });
    return;
  }
  const mimeType = match[1] || "image/png";
  const buffer = Buffer.from(match[2], "base64");
  const record = saveUploadedAsset(buffer, name, mimeType, "image", {
    width: req.body?.width ? Number(req.body.width) : undefined,
    height: req.body?.height ? Number(req.body.height) : undefined,
  });
  res.json({ asset: record });
});

app.get("/api/projects", (_req, res) => {
  res.json({ projects: listProjects() });
});

app.get("/api/projects/:id", (req, res) => {
  const project = getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "项目不存在" });
    return;
  }
  res.json({ project });
});

app.put("/api/projects/:id", (req, res) => {
  const body = req.body as Partial<CanvasProject>;
  const saved = saveProject({
    id: req.params.id,
    name: body.name || "未命名画布",
    nodes: Array.isArray(body.nodes) ? body.nodes : [],
    edges: Array.isArray(body.edges) ? body.edges : [],
    viewport: body.viewport ?? { x: 0, y: 0, zoom: 1 },
    updatedAt: Date.now(),
  });
  res.json({ project: saved });
});

app.delete("/api/projects/:id", (req, res) => {
  const ok = deleteProject(req.params.id);
  res.json({ ok });
});

app.get("/api/jobs", (_req, res) => {
  res.json({ jobs: jobManager.listJobs() });
});

app.get("/api/jobs/:id", (req, res) => {
  const job = jobManager.getJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: "任务不存在" });
    return;
  }
  res.json({ job });
});

app.post("/api/jobs/generate", async (req, res) => {
  const payload = req.body as GenerateJobPayload;
  if (!payload || !payload.nodeId || !payload.taskMode) {
    res.status(400).json({ error: "请求参数不完整" });
    return;
  }
  const job = await jobManager.startGeneration(payload);
  res.json({ job });
});

app.post("/api/jobs/:id/cancel", async (req, res) => {
  const job = await jobManager.cancelJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: "任务不存在" });
    return;
  }
  res.json({ job });
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(DIST_DIR, "index.html"));
  });
}

const PORT = Number(process.env.PORT || 3456);
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  ws.send(JSON.stringify({ type: "jobs:init", jobs: jobManager.listJobs() }));
});

jobManager.subscribe((job) => {
  const payload = JSON.stringify({ type: "job:update", job });
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) {
      client.send(payload);
    }
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[H3 Director] Server listening on http://127.0.0.1:${PORT}`);
});
