// Binding nodes (RFC CZ P3): the Documents and Memory a team's prompts pull
// in, drawn as nodes feeding the states that read them.
//
// A binding is a `{{document:…}}` or `{{memory:…}}` placeholder in a state's
// prompt. The RUNTIME resolves it into the prompt (RFC CY Decision 5), so the
// agent receives the content and cannot decline to read it — which is why a
// binding is drawn as data flowing INTO the state, not as a tool it may call.
//
// DERIVED, like channel nodes: a binding node exists because a prompt names
// it. The only thing persisted is where it is drawn, in `layout.nodes` under a
// `binding:` key.
//
// The grammar is mirrored from loomcycle at v1.100.0 — internal/memory/
// inject.go (combinedPlaceholderRe and its order), docinject.go,
// meminject_widened.go, toolinject*.go, varinject.go — because a canvas that
// drew a placeholder the runtime does not expand, or missed one it does, would
// misdescribe what the agent is sent. Order matters: the families are one
// alternation tried leftmost-first, so `{{memory:key:x}}` is the sub-form and
// never the plain variant.
//
// Pure: no React, no network.

import type { CanvasModel, CanvasNode, JsonObject, XY } from "./model";
import type { Finding } from "./validate";
import { agentNodes } from "./agentNodes";
import { crosses, loopBoxes, straightRuns, type Box } from "./routes";
import { BINDING_LAYOUT_PREFIX, handlerOf } from "./model";

/** varinject.go varTokenPattern — a complete ${…} token, allowed INSIDE a ref. */
const VAR_TOKEN = String.raw`\$\{(?:var|now|team)\.[a-zA-Z0-9_-]{1,64}(?::-[^{}]*)?\}`;

// The five families, in combinedPlaceholderRe's order. Group 1 of each is the
// optional escaping backslash.
const MEM_SUB = String.raw`(\\?)\{\{\s*memory\s*:\s*(key|search)\s*:\s*((?:[A-Za-z0-9_./#:@+\- ]|${VAR_TOKEN})+)\s*\}\}`;
const MEM_PLAIN = String.raw`(\\?)\{\{\s*memory\s*:\s*([a-z_]+)\s*\}\}`;
const TOOL_ARG = String.raw`(\\?)\{\{\s*tool\s*:\s*([A-Za-z][A-Za-z0-9_]*)\s*:\s*((?:[A-Za-z0-9_./#:@+\-?=&%~,;!'() ]|${VAR_TOKEN})+)\s*\}\}`;
const TOOL = String.raw`(\\?)\{\{\s*tool\s*:\s*([A-Za-z][A-Za-z0-9_]*(?:\s*\.\s*[A-Za-z0-9_]+)?)\s*\}\}`;
const DOC = String.raw`(\\?)\{\{\s*document\s*:\s*((?:[A-Za-z0-9_./#: @+-]|${VAR_TOKEN})+)\s*\}\}`;

/** `(?i)` in Go; `i` here. Group indices: memSub 1–3, memPlain 4–5,
 *  toolArg 6–8, tool 9–10, doc 11–12. */
function combined(): RegExp {
  return new RegExp(`${MEM_SUB}|${MEM_PLAIN}|${TOOL_ARG}|${TOOL}|${DOC}`, "gi");
}

/** inject.go knownVariants. In a TeamDef prompt an unknown variant is NOT
 *  refused — boot validation covers operator yaml only — so it renders
 *  silently EMPTY at run time. The canvas flags it for exactly that reason. */
export const MEMORY_VARIANTS = [
  "core_blocks",
  "user_info",
  "tenant_info",
  "ontology",
  "search_request",
  "recalled_context",
  "consolidation_bands",
] as const;

/** docinject.go MaxRefBytes — a longer ref does not parse. */
const MAX_REF_BYTES = 512;

export type BindingKind = "document" | "memory";

export interface Binding {
  kind: BindingKind;
  /** document: the ref as written (path or id, optional #heading).
   *  memory: `key:<k>`, `search:<q>`, or a section variant. */
  ref: string;
}

export interface BindingUse extends Binding {
  state: string;
  field: PromptField;
}

/** Where a state's prompt text lives, by kind. teamgraph refuses a Starter's
 *  `prompt` block on any other kind, and the others' system_prompt /
 *  input_template on a Starter. */
export type PromptField = "system_prompt" | "input_template" | "prompt.system" | "prompt.input";

/** Empty for every other kind — including an opaque (unknown) one, whose
 *  fields mean whatever a newer runtime says they mean, so none of them is read
 *  as a prompt here (decision 3). */
export function promptFields(kind: string): PromptField[] {
  if (kind === "agent" || kind === "parallel" || kind === "consolidator") {
    return ["system_prompt", "input_template"];
  }
  if (kind === "starter") return ["prompt.system", "prompt.input"];
  return [];
}

export function promptText(n: CanvasNode, field: PromptField): string {
  const h = handlerOf(n);
  const read = (v: unknown) => (typeof v === "string" ? v : "");
  if (field === "prompt.system" || field === "prompt.input") {
    const p = h.prompt;
    if (typeof p !== "object" || p === null || Array.isArray(p)) return "";
    return read((p as Record<string, unknown>)[field === "prompt.system" ? "system" : "input"]);
  }
  return read(h[field]);
}

/** Every UNESCAPED document / memory placeholder in `text`, in order.
 *  Tool placeholders are matched (so they cannot be mis-read as another
 *  family) and skipped: a tool is something the runtime CALLS, not data. */
export function scanBindings(text: string): Binding[] {
  const out: Binding[] = [];
  for (const m of text.matchAll(combined())) {
    if (m[1] !== undefined) {
      if (m[1] === "\\") continue;
      out.push({ kind: "memory", ref: `${m[2].toLowerCase()}:${m[3].trim()}` });
    } else if (m[4] !== undefined) {
      if (m[4] === "\\") continue;
      out.push({ kind: "memory", ref: m[5].toLowerCase() });
    } else if (m[11] !== undefined) {
      if (m[11] === "\\") continue;
      const ref = m[12].trim();
      // ParseDocRef: over-long, or an empty path before '#', does not parse.
      const path = ref.split("#")[0].trim();
      if (new TextEncoder().encode(m[12]).length > MAX_REF_BYTES || !path) continue;
      out.push({ kind: "document", ref });
    }
    // m[6..10]: the tool families — deliberately not bindings.
  }
  return out;
}

/** What the agent actually receives for a document ref (RFC CY Amendment B):
 *  a whole document by PATH renders a directive naming the tool and path —
 *  the agent reads it live — while a #heading or an id is inlined. The node
 *  face must say which, so a directive is not mistaken for missing content. */
export function documentDelivery(ref: string): "inlined" | "directive" {
  const [path, heading] = ref.split("#").map((s) => s.trim());
  return path.startsWith("/") && !heading ? "directive" : "inlined";
}

export interface BindingNodeView extends Binding {
  /** `binding:<kind>:<ref>` — also its layout key. */
  id: string;
  /** The states whose prompts name it, each with the field. */
  readers: { state: string; field: PromptField }[];
  position: XY;
  placed: boolean;
  /** document: inlined or directive. */
  delivery?: "inlined" | "directive";
  /** memory: a section variant this runtime does not know — renders empty. */
  unknownVariant?: boolean;
  /** The ref carries ${…}: its value is decided per run, so what it names is
   *  not knowable on the canvas. */
  templated: boolean;
}

export function bindingNodeId(b: Binding): string {
  return `${BINDING_LAYOUT_PREFIX}${b.kind}:${b.ref}`;
}

/** How far below the states they feed unplaced bindings sit — channels go
 *  above (C9's top handles); bindings go below, into their own handle. */
export const BINDING_DROP = 170;
/** A binding node at its widest and its usual height (styles.css). */
export const BINDING_CLEARANCE = { x: 250, y: 100 };
/** How far a binding steps aside looking for a free place, in steps. */
const MAX_STEPS = 200;
/** A state node as the placement reckons it, and the gap a binding beside one
 *  keeps, when no return runs there. */
const STATE_BOX = { x: 220, y: 110 };
const BINDING_GAP = 80;
/** Between a binding and a transition that passes it. */
const LINE_MARGIN = 12;

/** Where the transitions run: what a binding must not stand on. */
interface Lines {
  straight: readonly (readonly [XY, XY])[];
  loops: readonly Box[];
}

/** The default place of a binding read by states at `readers`: the first of
 *  below, right, left and above them that covers no node in `solid`, no
 *  binding already in `taken` and none of `lines`. Below and right are as far
 *  out as the loops there need. Below is where a row has room; a column or a
 *  ring has its next state there. Below, several step to the right of each
 *  other. With no free side, that same step goes on past the states. */
function bindingPlace(readers: readonly XY[], solid: readonly XY[], taken: readonly XY[], lines: Lines): XY {
  const onNode = (p: XY) =>
    solid.some(
      (s) => p.x < s.x + STATE_BOX.x && s.x < p.x + BINDING_CLEARANCE.x && p.y < s.y + STATE_BOX.y && s.y < p.y + BINDING_CLEARANCE.y,
    );
  const onBinding = (p: XY) =>
    taken.some((t) => Math.abs(t.x - p.x) < BINDING_CLEARANCE.x && Math.abs(t.y - p.y) < BINDING_CLEARANCE.y);
  const boxOf = (p: XY): Box => ({
    left: p.x - LINE_MARGIN,
    top: p.y - LINE_MARGIN,
    right: p.x + BINDING_CLEARANCE.x + LINE_MARGIN,
    bottom: p.y + BINDING_CLEARANCE.y + LINE_MARGIN,
  });
  const loopAt = (p: XY) => {
    const b = boxOf(p);
    return lines.loops.find((l) => l.left < b.right && l.right > b.left && l.top < b.bottom && l.bottom > b.top);
  };
  const onLine = (p: XY) => !!loopAt(p) || lines.straight.some(([a, b]) => crosses(a, b, boxOf(p)));
  /** Out past the loops in the way, one after another. */
  const past = (from: XY, out: (loop: Box) => Partial<XY>) => {
    let p = from;
    // Bounded, as `stepped` is: once past each loop is enough.
    for (let l, n = 0; n <= lines.loops.length && (l = loopAt(p)); n++) p = { ...p, ...out(l) };
    return p;
  };
  const stepped = (from: XY, blocked: (p: XY) => boolean) => {
    let p = from;
    // Bounded: positions come from a saved definition, and one too large for a
    // step to change it would never come clear. Past the limit the place is
    // taken as it is; a binding on top of something is better than a canvas
    // that hangs for everyone who opens the team.
    for (let n = 0; n < MAX_STEPS && blocked(p); n++) p = { x: p.x + BINDING_CLEARANCE.x, y: p.y };
    return p;
  };

  const xs = readers.map((p) => p.x);
  const ys = readers.map((p) => p.y);
  const mean = (of: readonly number[]) => Math.round(of.reduce((a, b) => a + b, 0) / Math.max(1, of.length));
  const x = mean(xs);
  const under = { x, y: readers.length ? Math.round(Math.max(...ys)) + BINDING_DROP : BINDING_DROP };
  const below = readers.length ? past(under, (l) => ({ y: Math.ceil(l.bottom) + LINE_MARGIN })) : under;
  const first = stepped(below, onBinding);
  if (!onNode(first) && !(readers.length && onLine(first))) return first;
  const sides = [
    past({ x: Math.round(Math.max(...xs)) + STATE_BOX.x + BINDING_GAP, y: mean(ys) }, (l) => ({
      x: Math.ceil(l.right) + LINE_MARGIN,
    })),
    { x: Math.round(Math.min(...xs)) - BINDING_CLEARANCE.x - BINDING_GAP, y: mean(ys) },
    { x, y: Math.round(Math.min(...ys)) - BINDING_DROP },
  ];
  // With no readers there are no sides: their places are not numbers.
  const free = readers.length ? sides.find((p) => !onNode(p) && !onBinding(p) && !onLine(p)) : undefined;
  return free ?? stepped(below, (p) => onBinding(p) || onNode(p) || (readers.length > 0 && onLine(p)));
}

function isObj(v: unknown): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isXY(v: unknown): v is XY {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return typeof p.x === "number" && typeof p.y === "number";
}

function storedPosition(model: CanvasModel, id: string): XY | undefined {
  const moved = model.derivedPositions?.[id];
  if (moved) return moved;
  const layout = model.source.layout;
  const nodes =
    typeof layout === "object" && layout !== null && !Array.isArray(layout)
      ? (layout as Record<string, unknown>).nodes
      : undefined;
  if (typeof nodes !== "object" || nodes === null) return undefined;
  const p = (nodes as Record<string, unknown>)[id];
  return isXY(p) ? { x: p.x, y: p.y } : undefined;
}

/** Forget where the bindings that states read were put, so each is placed by
 *  rule again, beside its readers (bindingNodes). The definition's own layout
 *  is filtered too: it is what a save keeps derived places from. One nothing
 *  reads keeps its place, because that place is all there is of it. */
export function releaseBindings(model: CanvasModel): CanvasModel {
  const states = new Set(model.nodes.map((n) => n.id));
  const read = new Set(bindingUses(model).map(bindingNodeId).filter((id) => !states.has(id)));
  const without = <T>(places: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(places).filter(([id]) => !read.has(id)));
  const layout = model.source.layout;
  const saved = isObj(layout) ? layout.nodes : undefined;
  return {
    ...model,
    ...(isObj(layout) && isObj(saved) ? { source: { ...model.source, layout: { ...layout, nodes: without(saved) } } } : {}),
    ...(model.derivedPositions ? { derivedPositions: without(model.derivedPositions) } : {}),
  };
}

/** Every binding the model's prompts name, with who reads it. */
export function bindingUses(model: CanvasModel): BindingUse[] {
  const out: BindingUse[] = [];
  for (const n of model.nodes) {
    for (const field of promptFields(n.kind)) {
      for (const b of scanBindings(promptText(n, field))) out.push({ ...b, state: n.id, field });
    }
  }
  return out;
}

function placedBindingKeys(model: CanvasModel): string[] {
  const states = new Set(model.nodes.map((n) => n.id));
  const removed = new Set(model.channelsRemoved ?? []);
  const layout = model.source.layout;
  const saved =
    typeof layout === "object" && layout !== null && !Array.isArray(layout)
      ? (layout as Record<string, unknown>).nodes
      : undefined;
  const keys = new Set([
    ...Object.keys(typeof saved === "object" && saved !== null ? saved : {}),
    ...Object.keys(model.derivedPositions ?? {}),
  ]);
  return [...keys].filter((k) => k.startsWith(BINDING_LAYOUT_PREFIX) && !states.has(k) && !removed.has(k));
}

export function bindingNodes(model: CanvasModel): BindingNodeView[] {
  const byId = new Map<string, { b: Binding; readers: { state: string; field: PromptField }[] }>();
  for (const u of bindingUses(model)) {
    const id = bindingNodeId(u);
    const e = byId.get(id) ?? { b: { kind: u.kind, ref: u.ref }, readers: [] };
    if (!e.readers.some((r) => r.state === u.state && r.field === u.field)) {
      e.readers.push({ state: u.state, field: u.field });
    }
    byId.set(id, e);
  }
  // Placed bindings: a `binding:` layout key (saved, or placed this session)
  // that no prompt names and nobody removed. Drawn with no readers — that is
  // how a Document or Memory is placed first and wired after
  // (lib/dataWiring.ts).
  for (const key of placedBindingKeys(model)) {
    if (byId.has(key)) continue;
    const m = /^(document|memory):(.+)$/.exec(key.slice(BINDING_LAYOUT_PREFIX.length));
    if (m) byId.set(key, { b: { kind: m[1] as BindingKind, ref: m[2] }, readers: [] });
  }

  const pos = new Map(model.nodes.map((n) => [n.id, n.position]));
  // A Starter's agent is half of its state's face.
  const solid = [...pos.values(), ...agentNodes(model).map((a) => a.position)];
  const taken: XY[] = [];
  const lines = byId.size ? { straight: straightRuns(model), loops: loopBoxes(model) } : { straight: [], loops: [] };
  const out: BindingNodeView[] = [];
  for (const id of [...byId.keys()].sort()) {
    const { b, readers } = byId.get(id)!;
    const stored = storedPosition(model, id);
    const position = stored ?? bindingPlace(readers.map((r) => pos.get(r.state)).filter(isXY), solid, taken, lines);
    taken.push(position);
    out.push({
      ...b,
      id,
      readers,
      position,
      placed: !!stored,
      templated: /\$\{/.test(b.ref),
      ...(b.kind === "document" ? { delivery: documentDelivery(b.ref) } : {}),
      ...(b.kind === "memory" && !b.ref.includes(":")
        ? { unknownVariant: !(MEMORY_VARIANTS as readonly string[]).includes(b.ref) }
        : {}),
    });
  }
  return out;
}

/** Findings the canvas raises about bindings. Not part of validateModel: the
 *  runtime refuses none of these on save — which is the problem. An unknown
 *  memory section in a TeamDef prompt renders EMPTY at run time (boot
 *  validation covers operator yaml only), so it is a silent failure worth
 *  saying out loud, at `info` because the save is not blocked. */
export function bindingFindings(model: CanvasModel): Finding[] {
  const out: Finding[] = [];
  for (const u of bindingUses(model)) {
    if (u.kind !== "memory" || u.ref.includes(":")) continue;
    if ((MEMORY_VARIANTS as readonly string[]).includes(u.ref)) continue;
    out.push({
      level: "info",
      nodeId: u.state,
      message:
        `state ${JSON.stringify(u.state)} ${u.field} names {{memory:${u.ref}}}, which this runtime ` +
        `does not know — it renders EMPTY. Known sections: ${MEMORY_VARIANTS.join(", ")}`,
    });
  }
  return out;
}
