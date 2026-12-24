import { useCallback, useState, type ReactNode, type Ref } from "react";
import { RunTrace, type RunTraceProps } from "./RunTrace";
import { useWorkflowI18n } from "./i18n";

// The run trace under the canvas's graph: a strip that opens and closes it.
// Whether it is open belongs to the canvas, which refits the graph and reads
// token counts by it.

const OPEN_KEY = "loomboard.workflow.trace.open";

// Per browser, and only a convenience: storage can be missing or throw.
function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeOpen(on: boolean) {
  try {
    localStorage.setItem(OPEN_KEY, on ? "on" : "off");
  } catch {
    // Not remembered; the toggle still works for this canvas.
  }
}

export function useTraceOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(readOpen);
  const toggle = useCallback(() => {
    setOpen(!open);
    writeOpen(!open);
  }, [open]);
  return [open, toggle];
}

export interface WalkTracePanelProps extends Pick<RunTraceProps, "view" | "selectedState" | "onSelect" | "usage"> {
  open: boolean;
  onToggle: () => void;
  /** The panel's height in px once it was resized; its content's height until then. */
  height?: number;
  /** The bar it is resized by, shown above it while it is open. */
  splitter?: ReactNode;
  panelRef?: Ref<HTMLDivElement>;
}

export function WalkTracePanel({ open, onToggle, height, splitter, panelRef, ...trace }: WalkTracePanelProps) {
  const { t } = useWorkflowI18n();
  return (
    <>
      {open && splitter}
      <div
        className={`lb-wf-trace-panel${open ? " is-open" : ""}`}
        data-testid="trace-panel"
        ref={panelRef}
        style={open && height !== undefined ? { height } : undefined}
      >
        <button type="button" className="lb-wf-trace-panel__toggle" aria-expanded={open} title={t.trace.toggleTitle} onClick={onToggle}>
          <span aria-hidden="true">{open ? "▾" : "▸"}</span> {t.trace.title}
        </button>
        {open && <RunTrace {...trace} />}
      </div>
    </>
  );
}
