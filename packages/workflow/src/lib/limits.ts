import { stateKeys, type CanvasEdge, type CanvasModel, type CanvasNode, type Json, type JsonObject } from "./model";
import type { RunLimits } from "../types";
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

// ---- other numbers for one walk (`limits` on a start) ----

export const MAX_LIMIT = 1000;
const TEAM_DEFAULT = 10;

/** One number a start may change: the team's own, a state's, a transition's. */
export type RunLimitRow =
  | { key: string; kind: "team"; value: number }
  | { key: string; kind: "state"; state: string; value: number }
  | { key: string; kind: "transition"; from: string; on: string; to: string; value: number };

/** The team's number, then every state and transition that has its own, in
 *  the definition's order. A start may give any state or transition a number,
 *  but one the team does not limit has nothing to raise or lower here. */
export function runLimitRows(model: CanvasModel): RunLimitRow[] {
  const team = model.source.max_iterations;
  const rows: RunLimitRow[] = [{ key: "team", kind: "team", value: typeof team === "number" && team > 0 ? team : TEAM_DEFAULT }];
  for (const n of model.nodes) {
    const max = stateLimit(n).max;
    if (max && n.id.trim() && n.kind !== "terminal") rows.push({ key: `state ${n.id}`, kind: "state", state: n.id, value: max });
  }
  for (const e of model.edges) {
    const max = edgeLimit(e).max;
    if (max) rows.push({ key: `transition ${e.from} ${e.on}`, kind: "transition", from: e.from, on: e.on, to: e.to, value: max });
  }
  return rows;
}

/** Why a typed number cannot be sent, as the runtime would refuse it. */
export function runLimitFault(text: string): boolean {
  const n = Number(text);
  return text.trim() !== "" && !(Number.isInteger(n) && n >= 1 && n <= MAX_LIMIT);
}

/** What a start sends: only the numbers that differ from the definition's.
 *  undefined when none does, or when one cannot be sent. */
export function runLimits(rows: readonly RunLimitRow[], typed: Readonly<Record<string, string>>): RunLimits | undefined {
  const out: RunLimits = {};
  for (const r of rows) {
    const text = (typed[r.key] ?? "").trim();
    if (!text || runLimitFault(text) || Number(text) === r.value) continue;
    const n = Number(text);
    if (r.kind === "team") out.max_iterations = n;
    else if (r.kind === "state") out.states = { ...(out.states ?? {}), [r.state]: n };
    else out.transitions = [...(out.transitions ?? []), { from: r.from, on: r.on, max_takes: n }];
  }
  return Object.keys(out).length ? out : undefined;
}

