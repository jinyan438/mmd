import { useState, type ReactNode } from "react";

interface NodeShellProps {
  icon: ReactNode;
  label: string;
  onLabelChange: (label: string) => void;
  meta?: ReactNode;
  selected?: boolean;
  topToolbar?: ReactNode;
  bottomPanel?: ReactNode;
  handles?: ReactNode;
  widthClass?: string;
  bodyClassName?: string;
  children: ReactNode;
}

/**
 * Toonflow-inspired minimal infinite canvas node scaffold:
 * - Floating minimal header (icon + editable label + right meta) above the card
 * - Floating capsule action toolbar above header when selected
 * - Clean dark rounded media card body
 * - Floating expandable config panel below the card when selected/expanded
 */
export function NodeShell({
  icon,
  label,
  onLabelChange,
  meta,
  selected = false,
  topToolbar,
  bottomPanel,
  handles,
  widthClass = "w-72",
  bodyClassName = "",
  children,
}: NodeShellProps) {
  const [editingLabel, setEditingLabel] = useState(false);

  return (
    <div className={`group relative ${widthClass} select-none`}>
      {/* Floating Top Action Toolbar (visible when selected) */}
      {topToolbar && (
        <div
          className={`nodrag nopan absolute bottom-full left-1/2 z-30 mb-8 -translate-x-1/2 transition-all duration-150 ${
            selected
              ? "pointer-events-auto translate-y-0 opacity-100"
              : "pointer-events-none translate-y-1 opacity-0"
          }`}
        >
          <div className="flex items-center gap-0.5 whitespace-nowrap rounded-xl border border-white/[0.1] bg-[#1c1c21]/95 px-1.5 py-1 text-[11px] text-zinc-200 shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-md">
            {topToolbar}
          </div>
        </div>
      )}

      {/* Floating Minimal Header Above Card (draggable, double-click to rename) */}
      <div className="mb-1.5 flex cursor-grab items-center justify-between gap-2 px-0.5 active:cursor-grabbing">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 text-zinc-400">
          <span className="shrink-0 opacity-80">{icon}</span>
          {editingLabel ? (
            <input
              value={label}
              autoFocus
              onChange={(e) => onLabelChange(e.target.value)}
              onBlur={() => setEditingLabel(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  setEditingLabel(false);
                }
              }}
              className="nodrag min-w-0 flex-1 truncate rounded bg-white/[0.08] px-1 text-[12px] font-medium text-white outline-none"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingLabel(true);
              }}
              title="拖动移动节点，双击重命名"
              className="min-w-0 flex-1 truncate text-[12px] font-medium text-zinc-300 transition-colors hover:text-white"
            >
              {label}
            </span>
          )}
        </div>
        {meta && (
          <div className="shrink-0 font-mono text-[10px] text-zinc-500">
            {meta}
          </div>
        )}
      </div>

      {/* Main Card Surface */}
      <div
        className={`relative rounded-2xl border bg-[#161619] transition-all duration-150 ${
          selected
            ? "border-white/45 shadow-[0_0_0_1px_rgba(255,255,255,0.16),0_18px_42px_rgba(0,0,0,0.65)]"
            : "border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.45)] hover:border-white/[0.18]"
        } ${bodyClassName}`}
      >
        {children}
        {handles}
      </div>

      {/* Floating Bottom Config Panel (shown when expanded/selected) */}
      {bottomPanel && (
        <div
          className="nodrag nopan absolute top-full left-1/2 z-30 mt-3 -translate-x-1/2 animate-[tfFadeUp_150ms_ease-out]"
          onClick={(e) => e.stopPropagation()}
        >
          {bottomPanel}
        </div>
      )}
    </div>
  );
}

export function ToolbarButton({
  onClick,
  disabled,
  active,
  danger,
  title,
  children,
}: {
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={title}
      className={`nodrag flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
        danger
          ? "text-zinc-400 hover:bg-red-500/15 hover:text-red-300"
          : active
            ? "bg-white/14 text-white"
            : "text-zinc-300 hover:bg-white/[0.08] hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

export function ToolbarDivider() {
  return <span className="mx-0.5 h-3.5 w-px bg-white/[0.09]" />;
}
