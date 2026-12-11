import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
} from "@xyflow/react";
import { X } from "lucide-react";
import { useState } from "react";
import { useCanvasStore } from "../store/canvasStore";

export function TypedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps) {
  const [hovered, setHovered] = useState(false);
  const deleteEdge = useCanvasStore((s) => s.deleteEdge);
  const accentColor = (data?.color as string) || "#a1a1aa";
  const active = Boolean(selected || hovered);

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <g
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Wide invisible hit area for easy hovering/clicking */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        className="cursor-pointer"
      />

      {/* Base subtle rail */}
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: active ? `${accentColor}55` : "rgba(255, 255, 255, 0.08)",
          strokeWidth: active ? 2.5 : 1.5,
          transition: "stroke 140ms ease, stroke-width 140ms ease",
        }}
      />

      {/* Animated flowing dashes from source -> target */}
      <path
        d={edgePath}
        fill="none"
        stroke={active ? accentColor : "rgba(255, 255, 255, 0.34)"}
        strokeWidth={active ? 2.2 : 1.5}
        strokeLinecap="round"
        strokeDasharray={active ? "8 10" : "6 6"}
        className={`pointer-events-none ${
          active ? "tf-edge-flow-fast" : "tf-edge-flow"
        }`}
        style={{
          transition: "stroke 140ms ease, stroke-width 140ms ease",
          filter: active ? `drop-shadow(0 0 6px ${accentColor}aa)` : undefined,
        }}
      />

      {active && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteEdge(id);
            }}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
            }}
            className="nodrag nopan absolute flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-[#1b1b20] text-zinc-300 shadow-lg transition-colors hover:border-red-400/50 hover:bg-red-500/20 hover:text-red-300"
            title="断开连线"
          >
            <X className="h-3 w-3" />
          </button>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
