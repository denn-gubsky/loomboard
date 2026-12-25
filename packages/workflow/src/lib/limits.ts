import { stateKeys, type CanvasEdge, type CanvasModel, type CanvasNode, type Json, type JsonObject } from "./model";
import { isInputStarter } from "./validate";

// Loop limits (loomcycle 1.192): how often one walk may enter a state or take
// a transition, and where it goes when the number is used up.
//
// A state's keys sit beside its handler (`max_iterations`, `on_exhausted`); a
// transition's are in its own entry (`max_takes`, `on_exhausted`). Both are
// read from what a save would write, so an unsaved edit shows.
//
// Pure: no React, no network, no SDK.

export interface LoopLimit {
  /** 1 and up. Absent: the team's `max_iterations` for a state, no limit for
   *  a transition. */
  max?: number;
  /** The state the walk goes to when the number is used up. Absent: the walk
   *  ends there, or asks a person when it was started to. */
  onExhausted?: string;
}

function read(o: JsonObject, key: "max_iterations" | "max_takes"): LoopLimit {
  const max = o[key];
  const to = o.on_exhausted;
  return {
    ...(typeof max === "number" && max !== 0 ? { max } : {}),
    ...(typeof to === "string" && to ? { onExhausted: to } : {}),
  };
}

export function stateLimit(n: CanvasNode): LoopLimit {
  return read(stateKeys(n), "max_iterations");
}

export function edgeLimit(e: CanvasEdge): LoopLimit {
  return read(e.raw, "max_takes");
}

/** A state-level change: `undefined` removes the key. A value equal to the
 *  saved one drops out of the patch, so a node edited back is untouched. */
export function patchState(n: CanvasNode, fields: Record<string, Json | undefined>): CanvasNode {
  const next: JsonObject = { ...(n.statePatch ?? {}) };
  const removed = new Set(n.stateRemoved ?? []);
  for (const [k, v] of Object.entries(fields)) {
    delete next[k];
    removed.delete(k);
    if (v === undefined) {
      if (k in n.raw) removed.add(k);
    } else if (!(k in n.raw) || JSON.stringify(n.raw[k]) !== JSON.stringify(v)) next[k] = v;
  }
  return {
    ...n,
    statePatch: Object.keys(next).length ? next : undefined,
    stateRemoved: removed.size ? [...removed] : undefined,
  };
}

/** The same for a transition, whose entry is written as it stands. */
export function patchEdge(e: CanvasEdge, fields: Record<string, Json | undefined>): CanvasEdge {
  const raw: JsonObject = { ...e.raw };
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) delete raw[k];
    else raw[k] = v;
  }
  return { ...e, raw };
}

/** What a limit's fields become in the definition. A cleared number takes its
 *  route with it on a transition: the runtime refuses a route that is never
 *  used. */
export function limitPatch(key: "max_iterations" | "max_takes", limit: LoopLimit): Record<string, Json | undefined> {
  const max = limit.max && limit.max > 0 ? Math.floor(limit.max) : undefined;
  return {
    [key]: max,
    on_exhausted: key === "max_takes" && max === undefined ? undefined : limit.onExhausted || undefined,
  };
}

/** The states a used-up limit may lead to: any but a starter that reads the
 *  walk's input, which cannot be entered again, and the ones named in `not`
 *  (the state itself, or where the transition already goes). */
export function exhaustTargets(model: CanvasModel, not: readonly string[]): string[] {
  return model.nodes.filter((n) => n.id.trim() && !not.includes(n.id) && !isInputStarter(n)).map((n) => n.id);
}

/** Every reference to a state in a limit's route follows its rename. */
export function renameInRoutes(model: CanvasModel, from: string, to: string): CanvasModel {
  return {
    ...model,
    nodes: model.nodes.map((n) => (stateLimit(n).onExhausted === from ? patchState(n, { on_exhausted: to }) : n)),
    edges: model.edges.map((e) => (edgeLimit(e).onExhausted === from ? patchEdge(e, { on_exhausted: to }) : e)),
  };
}
