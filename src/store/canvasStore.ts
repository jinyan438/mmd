import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
  type Viewport,
} from "@xyflow/react";
import { create } from "zustand";
import { api } from "../lib/api";
import {
  getHandlePortKind,
  isValidCanvasConnection,
  PORT_COLORS,
  resolveDirectorInputs,
} from "../lib/graphResolver";
import type {
  AssetRecord,
  CanvasProject,
  CanvasProjectMeta,
  ComfyStatus,
  GenerationJob,
  TakeRecord,
} from "../shared/types";
import {
  DEFAULT_DIRECTOR_PARAMS,
  type CanvasEdge,
  type CanvasNode,
  type DirectorNodeData,
  type VideoOutputNodeData,
} from "../types/canvas";

const uid = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

function normalizeNodes(rawNodes: CanvasNode[]): CanvasNode[] {
  return (rawNodes || []).map((n) => {
    if (n.type !== "h3Director") return n;
    const d = n.data as DirectorNodeData;
    const p = d.params || ({} as DirectorNodeData["params"]);
    return {
      ...n,
      data: {
        ...d,
        takes: Array.isArray(d.takes) ? d.takes : [],
        activeTakeId: d.activeTakeId ?? null,
        params: {
          ...DEFAULT_DIRECTOR_PARAMS,
          ...p,
          baseResolution: p.baseResolution ?? DEFAULT_DIRECTOR_PARAMS.baseResolution,
          faceRefine: {
            ...DEFAULT_DIRECTOR_PARAMS.faceRefine,
            ...(p.faceRefine || {}),
          },
          refine: {
            ...DEFAULT_DIRECTOR_PARAMS.refine,
            ...(p.refine || {}),
          },
          selfLift: {
            ...DEFAULT_DIRECTOR_PARAMS.selfLift,
            ...(p.selfLift || {}),
          },
        },
      },
    } as CanvasNode;
  });
}

function mergeLegacyVideoOutputs(
  rawNodes: CanvasNode[],
  rawEdges: CanvasEdge[]
): { nodes: CanvasNode[]; edges: CanvasEdge[]; migrated: boolean } {
  const nodes = normalizeNodes(rawNodes);
  const edges = rawEdges || [];
  const directorMap = new Map<string, CanvasNode>();
  for (const n of nodes) {
    if (n.type === "h3Director") directorMap.set(n.id, n);
  }

  const outputToDirector = new Map<string, string>();
  for (const n of nodes) {
    if (n.type !== "videoOutput") continue;
    const d = n.data as VideoOutputNodeData;
    let parentId = d.directorNodeId;
    if (!parentId || !directorMap.has(parentId)) {
      const inEdge = edges.find(
        (e) => e.target === n.id && directorMap.has(e.source)
      );
      if (inEdge) parentId = inEdge.source;
    }
    if (parentId && directorMap.has(parentId)) {
      outputToDirector.set(n.id, parentId);
    }
  }

  if (outputToDirector.size === 0) {
    return { nodes, edges, migrated: false };
  }

  const mergedTakesByDirector = new Map<
    string,
    { takes: TakeRecord[]; activeTakeId: string | null }
  >();
  for (const [dirId, dirNode] of directorMap.entries()) {
    const d = dirNode.data as DirectorNodeData;
    mergedTakesByDirector.set(dirId, {
      takes: [...(d.takes || [])],
      activeTakeId: d.activeTakeId ?? null,
    });
  }

  for (const n of nodes) {
    if (n.type !== "videoOutput") continue;
    const parentId = outputToDirector.get(n.id);
    if (!parentId) continue;
    const outData = n.data as VideoOutputNodeData;
    const bucket = mergedTakesByDirector.get(parentId)!;
    for (const t of outData.takes || []) {
      if (!bucket.takes.some((x) => x.jobId === t.jobId || x.id === t.id)) {
        bucket.takes.push(t);
      }
    }
    if (outData.activeTakeId) {
      bucket.activeTakeId = outData.activeTakeId;
    } else if (!bucket.activeTakeId && bucket.takes.length > 0) {
      bucket.activeTakeId = bucket.takes[bucket.takes.length - 1].id;
    }
  }

  const nextNodes = nodes
    .filter((n) => !outputToDirector.has(n.id))
    .map((n) => {
      if (n.type !== "h3Director") return n;
      const bucket = mergedTakesByDirector.get(n.id);
      if (!bucket) return n;
      return {
        ...n,
        data: {
          ...(n.data as DirectorNodeData),
          takes: bucket.takes,
          activeTakeId: bucket.activeTakeId,
        },
      } as CanvasNode;
    });

  const nextEdges: CanvasEdge[] = [];
  for (const e of edges) {
    // Drop the old director -> videoOutput edge
    if (outputToDirector.has(e.target)) continue;
    // Rewire downstream edges coming from the merged videoOutput to its parent director
    if (outputToDirector.has(e.source)) {
      const parentId = outputToDirector.get(e.source)!;
      if (parentId === e.target) continue;
      nextEdges.push({
        ...e,
        source: parentId,
        sourceHandle: "video",
      });
      continue;
    }
    nextEdges.push(e);
  }

  return { nodes: nextNodes, edges: nextEdges, migrated: true };
}

function createStarterNodes(): CanvasNode[] {
  return [
    {
      id: "director_1",
      type: "h3Director",
      position: { x: 420, y: 140 },
      data: {
        label: "镜头 01",
        taskMode: "auto",
        prompt: "",
        negativePrompt: "bad video",
        params: structuredClone(DEFAULT_DIRECTOR_PARAMS),
        refImageOrder: [],
        refVideoOrder: [],
        refAudioOrder: [],
        takes: [],
        activeTakeId: null,
      },
    },
  ];
}

interface Snapshot {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

interface CanvasState {
  projectId: string;
  projectName: string;
  projects: CanvasProjectMeta[];
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  viewport: Viewport;

  assets: AssetRecord[];
  comfyStatus: ComfyStatus | null;
  jobsByNodeId: Record<string, GenerationJob>;

  settingsOpen: boolean;
  libraryOpen: boolean;
  saving: boolean;
  initialized: boolean;

  historyPast: Snapshot[];
  historyFuture: Snapshot[];

  initWorkspace: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  refreshAssets: () => Promise<void>;
  refreshProjects: () => Promise<void>;

  setSettingsOpen: (open: boolean) => void;
  setLibraryOpen: (open: boolean) => void;

  setViewport: (vp: Viewport) => void;
  onNodesChange: (changes: NodeChange<CanvasNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<CanvasEdge>[]) => void;
  onConnect: (connection: Connection) => void;

  pushHistory: () => void;
  undo: () => void;
  redo: () => void;

  addNode: (
    type: CanvasNode["type"],
    position: { x: number; y: number },
    partialData?: Record<string, unknown>
  ) => string;
  addAssetNode: (
    asset: AssetRecord,
    position: { x: number; y: number }
  ) => string;
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void;
  deleteNode: (nodeId: string) => void;
  deleteEdge: (edgeId: string) => void;
  duplicateSelected: () => void;
  autoLayout: () => void;

  reorderDirectorRef: (
    directorId: string,
    slotKind: "refImageOrder" | "refVideoOrder" | "refAudioOrder",
    sourceNodeId: string,
    direction: -1 | 1,
    currentOrderedIds: string[]
  ) => void;

  spawnExtractedFrameNode: (sourceNodeId: string, asset: AssetRecord) => string;

  loadProject: (id: string) => Promise<void>;
  createProject: (name?: string) => Promise<void>;
  renameProject: (name: string) => void;
  deleteProject: (id: string) => Promise<void>;
  importProjectJson: (proj: CanvasProject) => Promise<void>;

  startGeneration: (directorId: string) => Promise<void>;
  cancelGeneration: (directorId: string) => Promise<void>;
  handleJobsInit: (jobs: GenerationJob[]) => void;
  handleJobUpdate: (job: GenerationJob) => void;
}

let saveTimer: number | null = null;
function scheduleProjectSave(get: () => CanvasState) {
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    const s = get();
    if (!s.initialized) return;
    setSavingSafe(true);
    try {
      await api.saveProject({
        id: s.projectId,
        name: s.projectName,
        nodes: s.nodes,
        edges: s.edges,
        viewport: s.viewport,
        updatedAt: Date.now(),
      });
      const res = await api.listProjects();
      useCanvasStore.setState({ projects: res.projects, saving: false });
    } catch {
      setSavingSafe(false);
    }
  }, 600);
}

function setSavingSafe(saving: boolean) {
  useCanvasStore.setState({ saving });
}

function appendTakeToDirectorNode(
  nodes: CanvasNode[],
  directorId: string,
  take: TakeRecord
): CanvasNode[] {
  return nodes.map((n) => {
    if (n.id !== directorId || n.type !== "h3Director") return n;
    const d = n.data as DirectorNodeData;
    const prevTakes = d.takes || [];
    if (prevTakes.some((t) => t.jobId === take.jobId)) return n;
    return {
      ...n,
      data: {
        ...d,
        takes: [...prevTakes, take],
        activeTakeId: take.id,
      },
    } as CanvasNode;
  });
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  projectId: "default",
  projectName: "默认导演台",
  projects: [],
  nodes: createStarterNodes(),
  edges: [],
  viewport: { x: 80, y: 60, zoom: 0.9 },

  assets: [],
  comfyStatus: null,
  jobsByNodeId: {},

  settingsOpen: false,
  libraryOpen: false,
  saving: false,
  initialized: false,

  historyPast: [],
  historyFuture: [],

  initWorkspace: async () => {
    try {
      const [projRes, assetRes, status] = await Promise.all([
        api.listProjects(),
        api.listAssets(),
        api.getComfyStatus(),
      ]);

      let activeProject: CanvasProject | null = null;
      if (projRes.projects.length > 0) {
        const latest = projRes.projects[0];
        const loaded = await api.getProject(latest.id).catch(() => null);
        if (loaded) activeProject = loaded.project;
      }

      if (!activeProject) {
        const starter = createStarterNodes();
        const saved = await api.saveProject({
          id: "default",
          name: "默认导演台",
          nodes: starter,
          edges: [],
          viewport: { x: 80, y: 60, zoom: 0.9 },
          updatedAt: Date.now(),
        });
        activeProject = saved.project;
      }

      const nextList = (await api.listProjects()).projects;
      const merged = mergeLegacyVideoOutputs(
        (activeProject.nodes as CanvasNode[]) || createStarterNodes(),
        (activeProject.edges as CanvasEdge[]) || []
      );
      set({
        projectId: activeProject.id,
        projectName: activeProject.name,
        projects: nextList,
        nodes: merged.nodes,
        edges: merged.edges,
        viewport: activeProject.viewport ?? { x: 80, y: 60, zoom: 0.9 },
        assets: assetRes.assets,
        comfyStatus: status,
        initialized: true,
      });
      if (merged.migrated) {
        scheduleProjectSave(get);
      }
    } catch {
      set({ initialized: true });
    }
  },

  refreshStatus: async () => {
    const status = await api.getComfyStatus();
    set({ comfyStatus: status });
  },

  refreshAssets: async () => {
    const res = await api.listAssets();
    set({ assets: res.assets });
  },

  refreshProjects: async () => {
    const res = await api.listProjects();
    set({ projects: res.projects });
  },

  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setLibraryOpen: (open) => set({ libraryOpen: open }),

  setViewport: (viewport) => {
    set({ viewport });
    scheduleProjectSave(get);
  },

  pushHistory: () => {
    const { nodes, edges, historyPast } = get();
    const snap: Snapshot = {
      nodes: structuredClone(nodes),
      edges: structuredClone(edges),
    };
    set({
      historyPast: [...historyPast.slice(-29), snap],
      historyFuture: [],
    });
  },

  undo: () => {
    const { historyPast, historyFuture, nodes, edges } = get();
    if (!historyPast.length) return;
    const prev = historyPast[historyPast.length - 1];
    set({
      nodes: prev.nodes,
      edges: prev.edges,
      historyPast: historyPast.slice(0, -1),
      historyFuture: [
        { nodes: structuredClone(nodes), edges: structuredClone(edges) },
        ...historyFuture.slice(0, 29),
      ],
    });
    scheduleProjectSave(get);
  },

  redo: () => {
    const { historyPast, historyFuture, nodes, edges } = get();
    if (!historyFuture.length) return;
    const next = historyFuture[0];
    set({
      nodes: next.nodes,
      edges: next.edges,
      historyPast: [
        ...historyPast.slice(-29),
        { nodes: structuredClone(nodes), edges: structuredClone(edges) },
      ],
      historyFuture: historyFuture.slice(1),
    });
    scheduleProjectSave(get);
  },

  onNodesChange: (changes) => {
    const hasRemove = changes.some((c) => c.type === "remove");
    if (hasRemove) get().pushHistory();
    set((state) => ({
      nodes: applyNodeChanges(changes, state.nodes) as CanvasNode[],
    }));
    scheduleProjectSave(get);
  },

  onEdgesChange: (changes) => {
    const hasRemove = changes.some((c) => c.type === "remove");
    if (hasRemove) get().pushHistory();
    set((state) => ({
      edges: applyEdgeChanges(changes, state.edges),
    }));
    scheduleProjectSave(get);
  },

  onConnect: (connection) => {
    const { nodes, edges } = get();
    if (!isValidCanvasConnection(connection, nodes, edges)) return;
    get().pushHistory();
    const sourceNode = nodes.find((n) => n.id === connection.source);
    const kind = getHandlePortKind(
      sourceNode?.type,
      connection.sourceHandle,
      "source"
    );
    const color = kind ? PORT_COLORS[kind] : "#94a3b8";

    set((state) => ({
      edges: addEdge(
        {
          ...connection,
          type: "typed",
          data: { color, kind },
        },
        state.edges
      ),
    }));
    scheduleProjectSave(get);
  },

  addNode: (type, position, partialData) => {
    get().pushHistory();
    const id = uid(type ?? "node");
    let data: Record<string, unknown>;

    if (type === "imageAsset") {
      data = { label: "图片素材", asset: null, ...partialData };
    } else if (type === "videoAsset") {
      data = { label: "视频素材", asset: null, ...partialData };
    } else if (type === "audioAsset") {
      data = { label: "音频素材", asset: null, ...partialData };
    } else if (type === "promptNote") {
      data = { label: "提示词", text: "", ...partialData };
    } else if (type === "videoOutput") {
      data = {
        label: "成片输出",
        directorNodeId: "",
        takes: [],
        activeTakeId: null,
        ...partialData,
      };
    } else {
      const count =
        get().nodes.filter((n) => n.type === "h3Director").length + 1;
      data = {
        label: `镜头 ${String(count).padStart(2, "0")}`,
        taskMode: "auto",
        prompt: "",
        negativePrompt: "bad video",
        params: structuredClone(DEFAULT_DIRECTOR_PARAMS),
        refImageOrder: [],
        refVideoOrder: [],
        refAudioOrder: [],
        takes: [],
        activeTakeId: null,
        ...partialData,
      };
    }

    const newNode = {
      id,
      type,
      position,
      data,
    } as CanvasNode;

    set((state) => ({
      nodes: [...state.nodes, newNode],
    }));
    scheduleProjectSave(get);
    return id;
  },

  addAssetNode: (asset, position) => {
    const type =
      asset.kind === "video"
        ? "videoAsset"
        : asset.kind === "audio"
          ? "audioAsset"
          : "imageAsset";
    return get().addNode(type, position, {
      label: asset.name,
      asset,
    });
  },

  updateNodeData: (nodeId, patch) => {
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId ? ({ ...n, data: { ...n.data, ...patch } } as CanvasNode) : n
      ),
    }));
    scheduleProjectSave(get);
  },

  deleteNode: (nodeId) => {
    get().pushHistory();
    set((state) => ({
      nodes: state.nodes.filter((n) => n.id !== nodeId),
      edges: state.edges.filter(
        (e) => e.source !== nodeId && e.target !== nodeId
      ),
    }));
    scheduleProjectSave(get);
  },

  deleteEdge: (edgeId) => {
    get().pushHistory();
    set((state) => ({
      edges: state.edges.filter((e) => e.id !== edgeId),
    }));
    scheduleProjectSave(get);
  },

  duplicateSelected: () => {
    const { nodes } = get();
    const selected = nodes.filter((n) => n.selected && n.type !== "videoOutput");
    if (!selected.length) return;
    get().pushHistory();
    const clones = selected.map((n) => {
      const cloned = structuredClone(n);
      if (cloned.type === "h3Director") {
        (cloned.data as DirectorNodeData).takes = [];
        (cloned.data as DirectorNodeData).activeTakeId = null;
      }
      return {
        ...cloned,
        id: uid(n.type ?? "node"),
        position: { x: n.position.x + 40, y: n.position.y + 40 },
        selected: false,
      };
    }) as CanvasNode[];
    set((state) => ({
      nodes: [...state.nodes, ...clones],
    }));
    scheduleProjectSave(get);
  },

  autoLayout: () => {
    const { nodes } = get();
    get().pushHistory();
    const cols: Record<string, CanvasNode[]> = {
      inputs: [],
      directors: [],
      outputs: [],
    };
    for (const node of nodes) {
      if (node.type === "h3Director") cols.directors.push(node);
      else if (node.type === "videoOutput") cols.outputs.push(node);
      else cols.inputs.push(node);
    }

    const placed = new Map<string, { x: number; y: number }>();
    let y = 80;
    for (const n of cols.inputs) {
      placed.set(n.id, { x: 60, y });
      y += n.type === "promptNote" ? 210 : 280;
    }
    y = 100;
    for (const n of cols.directors) {
      placed.set(n.id, { x: 460, y });
      y += 520;
    }
    y = 100;
    for (const n of cols.outputs) {
      placed.set(n.id, { x: 960, y });
      y += 380;
    }

    set((state) => ({
      nodes: state.nodes.map((n) => ({
        ...n,
        position: placed.get(n.id) ?? n.position,
      })),
    }));
    scheduleProjectSave(get);
  },

  reorderDirectorRef: (
    directorId,
    slotKind,
    sourceNodeId,
    direction,
    currentOrderedIds
  ) => {
    const idx = currentOrderedIds.indexOf(sourceNodeId);
    if (idx === -1) return;
    const swapIdx = idx + direction;
    if (swapIdx < 0 || swapIdx >= currentOrderedIds.length) return;
    const next = [...currentOrderedIds];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    get().updateNodeData(directorId, { [slotKind]: next });
  },

  spawnExtractedFrameNode: (sourceNodeId, asset) => {
    const src = get().nodes.find((n) => n.id === sourceNodeId);
    const pos = src
      ? { x: src.position.x + 360, y: src.position.y }
      : { x: 300, y: 200 };
    const id = get().addAssetNode(asset, pos);
    void get().refreshAssets();
    return id;
  },

  loadProject: async (id) => {
    const res = await api.getProject(id);
    const merged = mergeLegacyVideoOutputs(
      (res.project.nodes as CanvasNode[]) || [],
      (res.project.edges as CanvasEdge[]) || []
    );
    set({
      projectId: res.project.id,
      projectName: res.project.name,
      nodes: merged.nodes,
      edges: merged.edges,
      viewport: res.project.viewport ?? { x: 80, y: 60, zoom: 0.9 },
      historyPast: [],
      historyFuture: [],
    });
    if (merged.migrated) {
      scheduleProjectSave(get);
    }
  },

  createProject: async (name) => {
    const id = uid("proj");
    const starter = createStarterNodes();
    const res = await api.saveProject({
      id,
      name: name || `项目 ${get().projects.length + 1}`,
      nodes: starter,
      edges: [],
      viewport: { x: 80, y: 60, zoom: 0.9 },
      updatedAt: Date.now(),
    });
    const list = await api.listProjects();
    set({
      projectId: res.project.id,
      projectName: res.project.name,
      projects: list.projects,
      nodes: starter,
      edges: [],
      viewport: { x: 80, y: 60, zoom: 0.9 },
      historyPast: [],
      historyFuture: [],
    });
  },

  renameProject: (name) => {
    set({ projectName: name });
    scheduleProjectSave(get);
  },

  deleteProject: async (id) => {
    await api.deleteProject(id);
    const list = await api.listProjects();
    if (list.projects.length > 0) {
      await get().loadProject(list.projects[0].id);
      set({ projects: list.projects });
    } else {
      set({ projects: [] });
      await get().createProject("默认导演台");
    }
  },

  importProjectJson: async (proj) => {
    const id = uid("proj");
    const res = await api.saveProject({
      id,
      name: proj.name || "导入画布",
      nodes: proj.nodes || [],
      edges: proj.edges || [],
      viewport: proj.viewport ?? { x: 80, y: 60, zoom: 0.9 },
      updatedAt: Date.now(),
    });
    const list = await api.listProjects();
    const merged = mergeLegacyVideoOutputs(
      (res.project.nodes as CanvasNode[]) || [],
      (res.project.edges as CanvasEdge[]) || []
    );
    set({
      projectId: res.project.id,
      projectName: res.project.name,
      projects: list.projects,
      nodes: merged.nodes,
      edges: merged.edges,
      viewport: res.project.viewport ?? { x: 80, y: 60, zoom: 0.9 },
      historyPast: [],
      historyFuture: [],
    });
    if (merged.migrated) {
      scheduleProjectSave(get);
    }
  },

  startGeneration: async (directorId) => {
    const { nodes, edges, projectId } = get();
    const director = nodes.find(
      (n) => n.id === directorId && n.type === "h3Director"
    );
    if (!director) return;

    const d = director.data as DirectorNodeData;
    const resolved = resolveDirectorInputs(director, nodes, edges);

    if (resolved.startFramePending || resolved.endFramePending) {
      throw new Error("上游视频尚未生成完成，请先生成上一段视频后再续写");
    }

    const isVideoEdit =
      resolved.resolvedMode === "v2v" || resolved.resolvedMode === "rv2v";
    const sourceVideo = isVideoEdit
      ? resolved.refVideos[0]?.descriptor
      : undefined;

    const { job } = await api.generate({
      nodeId: directorId,
      projectId,
      taskMode: resolved.resolvedMode,
      prompt: resolved.combinedPrompt,
      negativePrompt: d.negativePrompt,
      params: d.params,
      startFrame: resolved.startFrame?.descriptor,
      endFrame: resolved.endFrame?.descriptor,
      sourceVideo,
      refImages: resolved.refImages.map((r) => r.descriptor),
      refVideos: isVideoEdit
        ? []
        : resolved.refVideos.map((r) => r.descriptor),
      refAudios: resolved.refAudios.map((r) => r.descriptor),
    });

    set((state) => ({
      jobsByNodeId: {
        ...state.jobsByNodeId,
        [directorId]: job,
      },
    }));
  },

  cancelGeneration: async (directorId) => {
    const job = get().jobsByNodeId[directorId];
    if (!job) return;
    const res = await api.cancelJob(job.id);
    set((state) => ({
      jobsByNodeId: {
        ...state.jobsByNodeId,
        [directorId]: res.job,
      },
    }));
  },

  handleJobsInit: (jobs) => {
    const byNode: Record<string, GenerationJob> = {};
    for (const job of jobs) {
      const existing = byNode[job.nodeId];
      if (!existing || job.createdAt > existing.createdAt) {
        byNode[job.nodeId] = job;
      }
    }
    set({ jobsByNodeId: byNode });
  },

  handleJobUpdate: (job) => {
    const prev = get().jobsByNodeId[job.nodeId];
    set((state) => ({
      jobsByNodeId: {
        ...state.jobsByNodeId,
        [job.nodeId]: job,
      },
    }));

    if (
      job.status === "completed" &&
      job.outputUrl &&
      prev?.status !== "completed"
    ) {
      const director = get().nodes.find((n) => n.id === job.nodeId);
      const directorData = director?.data as DirectorNodeData | undefined;
      const elapsedSec =
        typeof job.elapsedSec === "number" && Number.isFinite(job.elapsedSec)
          ? job.elapsedSec
          : Math.max(
              0.1,
              Number(
                ((Date.now() - (job.startedAt ?? job.createdAt)) / 1000).toFixed(
                  1
                )
              )
            );
      const take: TakeRecord = {
        id: uid("take"),
        jobId: job.id,
        outputAssetId: job.outputAssetId,
        url: job.outputUrl,
        taskType: job.taskType,
        seed: job.seed,
        durationSec: job.durationSec,
        elapsedSec,
        frameCount: job.frameCount,
        width: job.width,
        height: job.height,
        prompt: directorData?.prompt || "",
        createdAt: Date.now(),
      };
      const nextNodes = appendTakeToDirectorNode(
        get().nodes,
        job.nodeId,
        take
      );
      set({ nodes: nextNodes });
      scheduleProjectSave(get);
      void get().refreshAssets();
    }
  },
}));
