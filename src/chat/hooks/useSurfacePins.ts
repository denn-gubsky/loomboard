import { createContext, useContext } from "react";
import type { SurfaceItem } from "../lib/eventReducer";

/** The host's pins for workspace pages (workspace apps plan, D2). */
export interface SurfacePins {
  /** Exposure ids the host has pinned. */
  pinned: ReadonlySet<string>;
  /** Pin (`true`) or unpin (`false`) a page. */
  toggle: (surface: SurfaceItem, pin: boolean) => void;
}

// Provided by <Chat> when its host keeps pins; null otherwise, and a page
// card then has no pin control.
export const SurfacePinsContext = createContext<SurfacePins | null>(null);

export function useSurfacePins(): SurfacePins | null {
  return useContext(SurfacePinsContext);
}
