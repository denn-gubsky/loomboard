// Variable nodes: a team's ${var.*} drawn as nodes — a named value with a
// SOURCE, not a step in the walk.
//
// DERIVED, like channel and binding nodes: a variable node exists because the
// definition declares, sets or reads the variable. Its sources:
//
//   - declared: the team's `vars` section (loomcycle RFC DV, 1.104.0) — a
//     default every walk starts with, which the person starting a walk may
//     change in the Start dialog;
//   - from the start form: a form field bound to it (an Input state's
//     `capture`, or an input Starter's `binds`);
//   - captured: `capture` (or a channel Starter's `binds`) on the state whose
//     output or message it is read from;
//   - set: an assignment on a `vars` state.
//
// A variable some prompt reads and nothing declares or sets expands to EMPTY
// at run time. That is the case the canvas exists to catch: it is flagged, and
// `declareVariable` adds it to `vars`, so it has a default and Start shows it.
//
// Pure: no React, no network.

import { promptFields, promptText, type PromptField } from "./bindings";
import { inputFields, startPlan } from "./inputForm";
import { handlerOf, storedDerivedPosition, VARIABLE_LAYOUT_PREFIX, type CanvasModel, type JsonObject, type XY } from "./model";
import { teamVars } from "./teamLocal";
import { blockTopBelow, VARIABLE_CELL, variableGrid } from "./variableBlock";
import type { Finding } from "./validate";

export type VariableSource =
  /** Declared in the team's `vars`, with its default. */
  | { kind: "declared"; value: string }
  /** A field of the start form: the person starting the team is asked. */
  | { kind: "start"; state: string; field: string }
  /** Read from a state's output (or a Starter's message) by JSONPath. */
  | { kind: "capture"; state: string; path: string }
  /** Assigned on a `vars` state. */
  | { kind: "set"; state: string };

export interface VariableNodeView {
  /** `var:<name>` — also its layout key. */
  id: string;
  name: string;
  sources: VariableSource[];
  /** The states whose prompts read it, each with the field. */
  readers: { state: string; field: PromptField }[];
  position: XY;
  placed: boolean;
}

/** A source that is a state of the graph — every kind but a declaration. */
export function fromState(s: VariableSource): s is Exclude<VariableSource, { kind: "declared" }> {
  return s.kind !== "declared";
}

export function variableNodeId(name: string): string {
  return `${VARIABLE_LAYOUT_PREFIX}${name}`;
}

/** varinject.go's token, for variables only: `${var.name}` or `${var.name:-default}`. */
const VAR_REF = /\$\{var\.([a-zA-Z0-9_-]{1,64})(?::-[^{}]*)?\}/g;

function isObj(v: unknown): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function variableNodes(model: CanvasModel): VariableNodeView[] {
  const sources = new Map<string, VariableSource[]>();
  const readers = new Map<string, { state: string; field: PromptField }[]>();
  const order: string[] = [];
  const touch = (name: string) => {
    if (!sources.has(name)) {
      sources.set(name, []);
      readers.set(name, []);
      order.push(name);
    }
  };

  for (const [name, value] of Object.entries(teamVars(model))) {
    touch(name);
    sources.get(name)!.push({ kind: "declared", value });
  }

  // The start form's bound fields: the front door's own mapping.
  const front = model.nodes.find((n) => n.id === startPlan(model)?.input);
  const asked = new Set<string>();
  if (front) {
    for (const f of inputFields(front)) {
      if (!f.variable) continue;
      touch(f.variable);
      asked.add(f.variable);
      sources.get(f.variable)!.push({ kind: "start", state: front.id, field: f.name });
    }
  }

  for (const n of model.nodes) {
    if (n.opaque) continue;
    const h = handlerOf(n);
    for (const key of n.kind === "starter" ? ["binds", "capture"] : ["capture"]) {
      const map = h[key];
      if (!isObj(map)) continue;
      for (const [name, path] of Object.entries(map)) {
        // The front door's form fields are already "asked at Start".
        if (n.id === front?.id && asked.has(name) && sources.get(name)!.some((s) => s.kind === "start")) {
          const formKey = n.kind === "starter" ? "binds" : "capture";
          if (key === formKey) continue;
        }
        touch(name);
        sources.get(name)!.push({ kind: "capture", state: n.id, path: typeof path === "string" ? path : "" });
      }
    }
    if (n.kind === "vars" && isObj(h.set)) {
      for (const name of Object.keys(h.set)) {
        touch(name);
        sources.get(name)!.push({ kind: "set", state: n.id });
      }
    }
    for (const field of promptFields(n.kind)) {
      for (const m of promptText(n, field).matchAll(VAR_REF)) {
        touch(m[1]);
        const list = readers.get(m[1])!;
        if (!list.some((r) => r.state === n.id && r.field === field)) list.push({ state: n.id, field });
      }
    }
  }

  // The ones nobody placed stand together under the states (variableBlock.ts),
  // in the order they were found. One with a place keeps it and takes no cell.
  const stored = new Map(order.map((name) => [name, storedDerivedPosition(model, variableNodeId(name))]));
  const unplaced = order.filter((name) => !stored.get(name));
  const top = blockTopBelow(model.nodes.map((n) => n.position));
  let grid = variableGrid(unplaced.length, top);
  // An arrangement, or a drag, places every variable there is, and may well
  // leave them where this grid starts: a new one then goes under them.
  const taken = [...stored.values()].filter((p) => p !== undefined);
  if (grid.some((c) => taken.some((p) => Math.abs(p.x - c.x) < VARIABLE_CELL.x && Math.abs(p.y - c.y) < VARIABLE_CELL.y))) {
    grid = variableGrid(unplaced.length, { x: top.x, y: Math.max(...taken.map((p) => p.y)) + VARIABLE_CELL.y });
  }
  const cells = new Map(unplaced.map((name, i) => [name, grid[i]]));
  return order.map((name) => ({
    id: variableNodeId(name),
    name,
    sources: sources.get(name)!,
    readers: readers.get(name)!,
    position: stored.get(name) ?? cells.get(name)!,
    placed: !!stored.get(name),
  }));
}

/** Room between the variables and the frame around them; more on top, for its
 *  caption. */
export const VARIABLE_FRAME_PADDING = { side: 20, top: 36 };

export interface VariableFrame {
  position: XY;
  width: number;
  height: number;
}

/** The frame around every variable: their bounding box and its padding.
 *  `measured` is what xyflow reported, by node id; a variable it has not
 *  measured yet counts as one cell. Undefined when there are none. */
export function variableFrame(
  views: readonly VariableNodeView[],
  measured: Record<string, { width: number; height: number }> = {},
): VariableFrame | undefined {
  if (views.length === 0) return undefined;
  const { side, top } = VARIABLE_FRAME_PADDING;
  const left = Math.min(...views.map((v) => v.position.x)) - side;
  const upper = Math.min(...views.map((v) => v.position.y)) - top;
  const right = Math.max(...views.map((v) => v.position.x + (measured[v.id]?.width ?? VARIABLE_CELL.x))) + side;
  const lower = Math.max(...views.map((v) => v.position.y + (measured[v.id]?.height ?? VARIABLE_CELL.y))) + side;
  return { position: { x: left, y: upper }, width: right - left, height: lower - upper };
}

/** The frame dragged to `to`: every variable moves by the same step and is
 *  then placed, as if each had been dragged. The frame's corner depends on
 *  positions alone, never on sizes, so the next frame lands exactly on `to`.
 *  Nothing is stored for the frame itself. */
export function moveVariables(model: CanvasModel, to: XY): CanvasModel {
  const views = variableNodes(model);
  const from = variableFrame(views)?.position;
  if (!from) return model;
  const moved = views.map((v) => [v.id, { x: v.position.x + to.x - from.x, y: v.position.y + to.y - from.y }]);
  return { ...model, derivedPositions: { ...(model.derivedPositions ?? {}), ...Object.fromEntries(moved) } };
}

/** One variable dragged to `to`. The others are placed where they stand: left
 *  unplaced they would close up into a smaller grid around its empty cell. */
export function moveVariable(model: CanvasModel, id: string, to: XY): CanvasModel {
  const places = variableNodes(model).map((v) => [v.id, v.id === id ? to : v.position]);
  return { ...model, derivedPositions: { ...(model.derivedPositions ?? {}), ...Object.fromEntries(places) } };
}

/** A variable a prompt reads and nothing sets: it expands to empty, silently.
 *  `info`, because the runtime accepts it — a `:-default` may be the intent. */
export function variableFindings(views: readonly VariableNodeView[]): Finding[] {
  return views
    .filter((v) => v.sources.length === 0)
    .map((v) => ({
      level: "info" as const,
      nodeId: v.readers[0]?.state,
      message:
        `\${var.${v.name}} is read by ${[...new Set(v.readers.map((r) => JSON.stringify(r.state)))].join(", ")} ` +
        "but nothing declares or sets it — it expands to empty. Select the variable and choose Declare.",
    }));
}

/** The first free `var<N>` name. */
export function nextVariableName(views: readonly VariableNodeView[]): string {
  const used = new Set(views.map((v) => v.name));
  for (let i = 1; ; i++) if (!used.has(`var${i}`)) return `var${i}`;
}

/** Add a variable to the team's `vars` with a default, so every walk has a
 *  value for it and the Start dialog offers it. One already declared keeps
 *  its default. */
export function declareVariable(model: CanvasModel, name: string, value = ""): CanvasModel {
  const vars = teamVars(model);
  if (name in vars) return model;
  return { ...model, varsPatch: { ...vars, [name]: value } };
}

/** Change a declared variable's default. */
export function setVariableDefault(model: CanvasModel, name: string, value: string): CanvasModel {
  const vars = teamVars(model);
  if (!(name in vars) || vars[name] === value) return model;
  return { ...model, varsPatch: { ...vars, [name]: value } };
}

/** Remove a variable from `vars`. Prompts that read it are left alone: the
 *  variable is then flagged as read and not set. */
export function undeclareVariable(model: CanvasModel, name: string): CanvasModel {
  const vars = teamVars(model);
  if (!(name in vars)) return model;
  const { [name]: _gone, ...rest } = vars;
  return { ...model, varsPatch: rest };
}
