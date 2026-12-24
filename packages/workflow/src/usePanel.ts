import { useCallback, useState } from "react";
import { readPanel, writePanel, type PanelState } from "./lib/panel";

export interface Panel extends PanelState {
  set: (next: PanelState) => void;
  toggle: () => void;
  /** Back to the panel's own size. */
  reset: () => void;
}

/** A panel's size and whether it is open, remembered under `key`. */
export function usePanel(key: string): Panel {
  const [state, setState] = useState(() => readPanel(key));
  const set = useCallback(
    (next: PanelState) => {
      // A closed panel keeps the size it had, to open at it again, unless it
      // is told which size that is (a drag that closed it).
      setState((was) => {
        const merged = next.open ? next : { ...was, ...("size" in next ? { size: next.size } : {}), open: false };
        writePanel(key, merged);
        return merged;
      });
    },
    [key],
  );
  const toggle = useCallback(() => {
    setState((was) => {
      const next = { ...was, open: !was.open };
      writePanel(key, next);
      return next;
    });
  }, [key]);
  const reset = useCallback(() => set({ open: true }), [set]);
  return { ...state, set, toggle, reset };
}
