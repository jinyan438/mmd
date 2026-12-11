import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
} from "@xyflow/react";
import { useCallback, useEffect, useState } from "react";
import { BottomDock } from "./components/BottomDock";
import { CanvasContextMenu } from "./components/CanvasContextMenu";
import { MediaLibraryDrawer } from "./components/MediaLibraryDrawer";
import { SettingsModal } from "./components/SettingsModal";
import { TopBar } from "./components/TopBar";
import { TypedEdge } from "./components/TypedEdge";
import { AudioAssetNode } from "./components/nodes/AudioAssetNode";
import { H3DirectorNode } from "./components/nodes/H3DirectorNode";
import { IdeaPromptNode } from "./components/nodes/IdeaPromptNode";
import { ImageAssetNode } from "./components/nodes/ImageAssetNode";
import { PromptNoteNode } from "./components/nodes/PromptNoteNode";
import { VideoAssetNode } from "./components/nodes/VideoAssetNode";
import { VideoOutputNode } from "./components/nodes/VideoOutputNode";
import { api, subscribeJobEvents } from "./lib/api";
import { probeFileMetadata } from "./lib/frameExtract";
import { isValidCanvasConnection, PORT_COLORS } from "./lib/graphResolver";
import { useCanvasStore } from "./store/canvasStore";

const nodeTypes = {
  imageAsset: ImageAssetNode,
  videoAsset: VideoAssetNode,
  audioAsset: AudioAssetNode,
  promptNote: PromptNoteNode,
  ideaPrompt: IdeaPromptNode,
  h3Director: H3DirectorNode,
  videoOutput: VideoOutputNode,
};

const edgeTypes = {
  typed: TypedEdge,
};

function InfiniteCanvasWorkspace() {
  const { screenToFlowPosition, fitView } = useReactFlow();

  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const viewport = useCanvasStore((s) => s.viewport);

  const initWorkspace = useCanvasStore((s) => s.initWorkspace);
  const refreshStatus = useCanvasStore((s) => s.refreshStatus);
  const refreshAssets = useCanvasStore((s) => s.refreshAssets);
  const setViewport = useCanvasStore((s) => s.setViewport);
  const onNodesChange = useCanvasStore((s) => s.onNodesChange);
  const onEdgesChange = useCanvasStore((s) => s.onEdgesChange);
  const onConnect = useCanvasStore((s) => s.onConnect);
  const addNode = useCanvasStore((s) => s.addNode);
  const addAssetNode = useCanvasStore((s) => s.addAssetNode);
  const addPromptAssetNode = useCanvasStore((s) => s.addPromptAssetNode);
  const autoLayout = useCanvasStore((s) => s.autoLayout);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const duplicateSelected = useCanvasStore((s) => s.duplicateSelected);
  const handleJobsInit = useCanvasStore((s) => s.handleJobsInit);
  const handleJobUpdate = useCanvasStore((s) => s.handleJobUpdate);
  const applyLibrarySync = useCanvasStore((s) => s.applyLibrarySync);

  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    flowPos: { x: number; y: number };
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    void initWorkspace();
    const unsub = subscribeJobEvents(
      handleJobsInit,
      handleJobUpdate,
      applyLibrarySync
    );
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 10000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [
    initWorkspace,
    handleJobsInit,
    handleJobUpdate,
    applyLibrarySync,
    refreshStatus,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
      }
    };

    const onPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (inInput) return;
      const files = e.clipboardData?.files;
      if (!files?.length) return;
      e.preventDefault();
      const center = screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      });
      let offset = 0;
      for (const file of Array.from(files)) {
        const meta = await probeFileMetadata(file);
        const asset = await api.uploadAsset(file, meta);
        addAssetNode(asset, { x: center.x + offset, y: center.y + offset });
        offset += 36;
      }
      void refreshAssets();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
    };
  }, [
    undo,
    redo,
    duplicateSelected,
    screenToFlowPosition,
    addAssetNode,
    refreshAssets,
  ]);

  const isValidConnection = useCallback(
    (
      conn:
        | Connection
        | {
            source: string;
            target: string;
            sourceHandle?: string | null;
            targetHandle?: string | null;
          }
    ) => isValidCanvasConnection(conn as Connection, nodes, edges),
    [nodes, edges]
  );

  const handleSpawnAtCenter = (
    type:
      | "imageAsset"
      | "videoAsset"
      | "audioAsset"
      | "promptNote"
      | "ideaPrompt"
      | "h3Director"
  ) => {
    const jitter = (Math.random() - 0.5) * 80;
    const pos = screenToFlowPosition({
      x: window.innerWidth / 2 + jitter,
      y: window.innerHeight / 2 + jitter,
    });
    addNode(type, pos);
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = e.dataTransfer?.files;
    if (!files?.length) return;
    const basePos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    let offset = 0;
    for (const file of Array.from(files)) {
      const meta = await probeFileMetadata(file);
      const asset = await api.uploadAsset(file, meta);
      addAssetNode(asset, { x: basePos.x + offset, y: basePos.y + offset });
      offset += 42;
    }
    void refreshAssets();
  };

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[#0c0c0e]"
      onClick={() => menu && setMenu(null)}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes("Files")) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => void handleDropFiles(e)}
    >
      <TopBar />

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={viewport}
        onMoveEnd={(_evt, vp) => setViewport(vp)}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          setMenu({
            x: e.clientX,
            y: e.clientY,
            flowPos: screenToFlowPosition({ x: e.clientX, y: e.clientY }),
          });
        }}
        onPaneClick={() => menu && setMenu(null)}
        deleteKeyCode={["Delete", "Backspace"]}
        minZoom={0.15}
        maxZoom={2}
        colorMode="dark"
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1.25}
          color="#26262b"
        />
        <Controls position="bottom-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(n) => {
            if (n.type === "h3Director") return "#e4e4e7";
            if (n.type === "imageAsset") return PORT_COLORS.image;
            if (n.type === "videoAsset" || n.type === "videoOutput")
              return PORT_COLORS.video;
            if (n.type === "audioAsset") return PORT_COLORS.audio;
            if (n.type === "promptNote") return PORT_COLORS.prompt;
            if (n.type === "ideaPrompt") return PORT_COLORS.idea;
            return "#52525b";
          }}
          maskColor="rgba(12, 12, 14, 0.78)"
        />
      </ReactFlow>

      <BottomDock
        onSpawnAtCenter={handleSpawnAtCenter}
        onFitView={() => void fitView({ padding: 0.2, duration: 250 })}
      />

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center border-2 border-dashed border-white/40 bg-black/45 backdrop-blur-[2px]">
          <div className="rounded-2xl border border-white/15 bg-[#18181c] px-5 py-3 text-sm font-medium text-white shadow-2xl">
            松开以上传并放置到画布
          </div>
        </div>
      )}

      {menu && (
        <CanvasContextMenu
          x={menu.x}
          y={menu.y}
          flowPos={menu.flowPos}
          onClose={() => setMenu(null)}
          onAddNode={(type, pos) => addNode(type, pos)}
          onFitView={() => void fitView({ padding: 0.2, duration: 250 })}
          onAutoLayout={autoLayout}
        />
      )}

      <MediaLibraryDrawer
        onPlaceAsset={(asset) => {
          const center = screenToFlowPosition({
            x: window.innerWidth / 2 - 140,
            y: window.innerHeight / 2 - 60,
          });
          addAssetNode(asset, center);
        }}
        onPlacePromptAsset={(promptAsset) => {
          const center = screenToFlowPosition({
            x: window.innerWidth / 2 - 140,
            y: window.innerHeight / 2 - 60,
          });
          addPromptAssetNode(promptAsset, center);
        }}
      />

      <SettingsModal />
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <InfiniteCanvasWorkspace />
    </ReactFlowProvider>
  );
}
