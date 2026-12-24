import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { clampSize, dragTo, type PanelLimits, type PanelState } from "./lib/panel";

export interface SplitterProps extends PanelLimits {
  /** `x`: a bar left of a panel on the right. `y`: a bar above a panel at the bottom. */
  axis: "x" | "y";
  label: string;
  /** The panel's size now, measured when it has none of its own yet. */
  size: () => number;
  /** The size the panel was given, if it was resized before. A drag that
   *  closes the panel hands it back, so the panel opens as it was. */
  held?: number | undefined;
  onChange: (next: PanelState) => void;
  /** Back to the panel's own size (a double click). */
  onReset: () => void;
}

const STEP = 16;

/** The bar between the graph and a panel. Dragged, it resizes the panel, and
 *  closes it when pulled well under its minimum; arrows move it by a step,
 *  Home and End take it to its limits, Enter closes the panel. */
export function Splitter({ axis, label, min, max, size, held, onChange, onReset }: SplitterProps) {
  const drag = useRef<{ at: number; size: number; held: number | undefined } | null>(null);
  const limits = { min, max };
  const point = (e: PointerEvent) => (axis === "x" ? e.clientX : e.clientY);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { at: point(e), size: size(), held };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // The panel is after the bar, so moving the bar back makes it larger.
    const next = dragTo(d.size - (point(e) - d.at), limits);
    if (next.open) return onChange(next);
    // Closed by the drag: the sizes it passed on the way are not kept.
    onChange({ open: false, size: d.held });
    drag.current = null;
  };
  const end = () => {
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const grow = axis === "x" ? "ArrowLeft" : "ArrowUp";
    const shrink = axis === "x" ? "ArrowRight" : "ArrowDown";
    const to = (n: number) => onChange({ open: true, size: clampSize(n, limits) });
    if (e.key === grow) to(size() + STEP);
    else if (e.key === shrink) to(size() - STEP);
    else if (e.key === "Home") to(min);
    else if (e.key === "End") to(max);
    else if (e.key === "Enter") onChange({ open: false });
    else return;
    e.preventDefault();
  };
  const now = clampSize(size(), limits);
  return (
    <div
      className={`lb-wf-splitter lb-wf-splitter--${axis}`}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={now}
      tabIndex={0}
      title={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
