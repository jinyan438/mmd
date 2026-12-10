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
  const color = (data?.color as string) || "#64748b";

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
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        className="cursor-pointer"
      />
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: color,
          strokeWidth: selected || hovered ? 3 : 2,
          opacity: selected || hovered ? 1 : 0.78,
          filter: selected ? `drop-shadow(0 0 6px ${color})` : undefined,
        }}
      />
      {(hovered || selected) && (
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
            className="nodrag nopan absolute flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-[#131720] text-slate-300 shadow-md hover:border-red-400/50 hover:bg-red-500/20 hover:text-red-300"
            title="断开连线"
          >
            <X className="h-3 w-3" />
          </button>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
