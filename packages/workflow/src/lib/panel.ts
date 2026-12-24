// A panel's size and whether it is open, kept per browser.
//
// Pure but for localStorage, which can be missing or throw: then nothing is
// remembered and the panel still works for this canvas.

const KEY = "loomboard.workflow.panel.";

export interface PanelState {
  /** In px. Absent: the panel's own default size. */
  size?: number;
  open: boolean;
}

export interface PanelLimits {
  min: number;
  max: number;
}

export function clampSize(size: number, { min, max }: PanelLimits): number {
  return Math.round(Math.min(Math.max(size, min), Math.max(min, max)));
}

/** Dragged this far under its minimum, a panel closes. */
export const COLLAPSE_SLACK = 48;

/** What a drag to `size` does: closes the panel, or sets it within limits. */
export function dragTo(size: number, limits: PanelLimits): PanelState {
  if (size < limits.min - COLLAPSE_SLACK) return { open: false };
  return { open: true, size: clampSize(size, limits) };
}

export function readPanel(key: string, open = true): PanelState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY + key) ?? "null") as unknown;
    if (raw && typeof raw === "object") {
      const { size, open: o } = raw as { size?: unknown; open?: unknown };
      return {
        open: typeof o === "boolean" ? o : open,
        ...(typeof size === "number" && Number.isFinite(size) && size > 0 ? { size } : {}),
      };
    }
  } catch {
    // Unreadable: the default.
  }
  return { open };
}

export function writePanel(key: string, state: PanelState): void {
  try {
    localStorage.setItem(KEY + key, JSON.stringify(state));
  } catch {
    // Not remembered.
  }
}
