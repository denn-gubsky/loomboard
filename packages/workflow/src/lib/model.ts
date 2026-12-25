// The definition ⇄ canvas model, and the passthrough guarantee that makes the
// canvas safe to be the ONLY editor of a TeamDef.
//
// WHY this file is written as a diff over the source document rather than as a
// parse-into-typed-struct: RFC CZ removes the raw-JSON textarea, so anything
// this model cannot represent becomes uneditable — and anything it DROPS
// becomes unrecoverable. A definition may legitimately carry handler kinds,
// handler fields and top-level keys this canvas version has never heard of: a
// newer runtime, a hand-authored graph, or an RFC CY phase that shipped after
// this package did.
//
// So the model keeps the parsed source verbatim and rebuilds from it, writing
// back only what the operator actually changed. An unedited round trip is
// byte-identical (apart from `layout`), which is the property model.test.ts
// pins and the reason loomcycle's TeamsView JSON editor can be retired.
//
// Pure: no React, no @xyflow/react, no network. This is the unit-test surface.

/** A JSON value, as parsed. */
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type JsonObject = { [k: string]: Json };

export interface XY {
  x: number;
  y: number;
}

/** Handler kinds this canvas version renders natively. Anything else becomes an
 *  opaque node — drawn, positionable, connectable, and written back untouched.
 *
 *  P0 covered the four kinds RFC AP ships; `starter` and `channel` joined at
 *  P4 (CY L4); `vars` and `input` at P2, which completes the set the runtime
 *  implements. Anything beyond this list is a kind from a newer runtime, and
 *  the opaque node is how the canvas says so honestly rather than guessing. */
export const KNOWN_KINDS = [
  "agent",
  "parallel",
  "consolidator",
  "terminal",
  "starter",
  "channel",
  "vars",
  "input",
  "decision",
] as const;
export type KnownKind = (typeof KNOWN_KINDS)[number];

export function isKnownKind(kind: string): kind is KnownKind {
  return (KNOWN_KINDS as readonly string[]).includes(kind);
}

export interface CanvasNode {
  /** The state id — `states[].state`. Unique per the substrate's validator, but
   *  the model tolerates duplicates so the validation mirror can report them
   *  rather than the parser throwing. */
  id: string;
  /** `handler.kind`, or "" when the handler is missing or malformed. */
  kind: string;
  /** True when `kind` is not one this canvas version renders. Its `raw` is
   *  preserved verbatim on save. */
  opaque: boolean;
  position: XY;
  /** The original `states[]` entry, exactly as parsed. Never mutated. */
  raw: JsonObject;
  /** State-level keys the operator changed (e.g. a rename). */
  statePatch?: JsonObject;
  /** State-level keys the saved definition has and the operator cleared, as
   *  `handlerRemoved` is for the handler. */
  stateRemoved?: string[];
  /** Handler-level keys the operator changed. */
  handlerPatch?: JsonObject;
  /** Handler keys the saved definition HAS and the operator cleared. A patch
   *  alone can only add or overwrite, so without this a key already in the
   *  definition could never be removed — clearing it would snap back. */
  handlerRemoved?: string[];
}

export interface CanvasEdge {
  from: string;
  to: string;
  /** `success` | `pushback:<reason>` | `conditional:<expr>` | `cancelled`. Defaults to
   *  `success` when absent, matching teamgraph's walk. */
  on: string;
  /** The original `transitions[]` entry, exactly as parsed. */
  raw: JsonObject;
}

export interface CanvasModel {
  /** The parsed definition, verbatim. Never mutated; `toDefinition` clones it
   *  and overwrites only the keys the operator touched. */
  source: JsonObject;
  entry: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  /** True once a node has been moved. Until then `toDefinition` does not write
   *  `layout`, so merely OPENING a team that has none never forks it
   *  (RFC CZ decision 5). */
  layoutDirty: boolean;
  /** The team's channel ACL, once the operator has edited it. Absent means
   *  untouched, and `toDefinition` then leaves `channels` exactly as it found
   *  it — same reason `layoutDirty` exists.
   *
   *  Unlike `layout` and `colors`, this IS content: teamContent hashes it, so
   *  changing it forks the definition. That is deliberate on the runtime's
   *  part — authority that can change without changing the definition's
   *  identity is not auditable — and it means this panel is never a free edit. */
  channelsPatch?: TeamChannels;
  /** The WALK's own hooks (RFC DK-P4c: `run_end` only), once edited. Absent
   *  means untouched; `{ hooks: undefined }` means the operator cleared them
   *  and the key leaves the definition. A wrapper, because "untouched" and
   *  "cleared" must not both be `undefined`. Content: it forks on save. */
  walkHooksPatch?: { hooks?: JsonObject };
  /** The team's declared variables (`vars`: name → default, RFC DV), once
   *  edited. Content: it forks on save. */
  varsPatch?: Record<string, string>;
  /** The team's own definitions (`local`, RFC DV), per kind, once edited.
   *  A kind present here replaces the saved one wholesale — the runtime's own
   *  rule for a fork. Content: it forks on save. */
  localPatch?: Partial<Record<"agents" | "skills" | "channels" | "schedules" | "webhooks", Record<string, JsonObject>>>;
  /** Positions the operator dragged for DERIVED nodes — channels
   *  (`channel:<name>`) and bindings (`binding:…`), nodes that exist because a
   *  state's config names them rather than in `states[]`. Presentation, like
   *  every other position: written to `layout.nodes` only when the layout is
   *  dirty, excluded from the hash. */
  derivedPositions?: Record<string, XY>;
  /** Channel-node layout keys the operator removed (a placed channel nothing
   *  was wired to). Dropped from `layout.nodes` on save. */
  channelsRemoved?: string[];
}

/** The layout key prefix channel nodes use (lib/channelNodes.ts re-exports
 *  it). Defined here because toDefinition must recognise the keys. */
export const CHANNEL_LAYOUT_PREFIX = "channel:";
/** The layout key prefix binding nodes use (lib/bindings.ts). */
export const BINDING_LAYOUT_PREFIX = "binding:";
/** The layout key prefix a Starter's agent node uses (lib/agentNodes.ts). */
export const AGENT_LAYOUT_PREFIX = "agent:";
/** The layout key prefix variable nodes use (lib/variables.ts). */
export const VARIABLE_LAYOUT_PREFIX = "var:";
/** Every prefix whose `layout.nodes` keys belong to a derived node, not a
 *  state — kept across a save that rebuilds the layout from the states. */
export const DERIVED_LAYOUT_PREFIXES = [
  CHANNEL_LAYOUT_PREFIX,
  BINDING_LAYOUT_PREFIX,
  AGENT_LAYOUT_PREFIX,
  VARIABLE_LAYOUT_PREFIX,
] as const;

export function isDerivedLayoutKey(key: string): boolean {
  return DERIVED_LAYOUT_PREFIXES.some((p) => key.startsWith(p));
}

/** A derived node's stored position — the operator's unsaved drag first, then
 *  the definition's layout — or undefined when it has none and is placed by
 *  rule. */
export function storedDerivedPosition(model: CanvasModel, id: string): XY | undefined {
  const moved = model.derivedPositions?.[id];
  if (moved) return moved;
  const layout = model.source.layout;
  const nodes = isObj(layout) ? layout.nodes : undefined;
  const p = isObj(nodes) ? nodes[id] : undefined;
  return isObj(p) && typeof p.x === "number" && typeof p.y === "number" ? { x: p.x, y: p.y } : undefined;
}

/** The workflow's own channel allowlist. The Starter is its single subject, so
 *  the authority lives here rather than on each agent in a wave. */
export interface TeamChannels {
  publish?: string[];
  subscribe?: string[];
}

// ---- parsing ----

function isObj(v: unknown): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Structural deep clone that preserves key insertion order, which is what
 *  makes the round trip byte-identical. */
function clone<T extends Json>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function readLayout(source: JsonObject): Record<string, XY> {
  const out: Record<string, XY> = {};
  const layout = source.layout;
  if (!isObj(layout)) return out;
  const nodes = layout.nodes;
  if (!isObj(nodes)) return out;
  for (const [id, pos] of Object.entries(nodes)) {
    if (!isObj(pos)) continue;
    const x = pos.x;
    const y = pos.y;
    if (typeof x === "number" && typeof y === "number") out[id] = { x, y };
  }
  return out;
}

/** Parse a stored `definition` into the canvas model.
 *
 *  Defensive by design: a malformed or partial definition yields a model that
 *  still renders, because refusing to open a team is strictly worse than
 *  showing it with a validation error next to it. */
export function fromDefinition(raw: unknown): CanvasModel {
  const source: JsonObject = isObj(raw) ? clone(raw) : {};
  const layout = readLayout(source);

  const nodes: CanvasNode[] = [];
  const states = source.states;
  if (Array.isArray(states)) {
    states.forEach((s, i) => {
      if (!isObj(s)) return;
      const id = str(s.state);
      const handler = isObj(s.handler) ? s.handler : undefined;
      const kind = handler ? str(handler.kind) : "";
      nodes.push({
        id,
        kind,
        opaque: !isKnownKind(kind),
        // Fall back to a deterministic stagger rather than (0,0) for every
        // node, so a definition with no layout is readable before auto-layout
        // runs and never renders as one pile.
        position: layout[id] ?? { x: (i % 4) * 260, y: Math.floor(i / 4) * 160 },
        raw: s,
      });
    });
  }

  const edges: CanvasEdge[] = [];
  const transitions = source.transitions;
  if (Array.isArray(transitions)) {
    for (const t of transitions) {
      if (!isObj(t)) continue;
      const from = str(t.from);
      const to = str(t.to);
      if (!from || !to) continue;
      edges.push({ from, to, on: str(t.on) || "success", raw: t });
    }
  }

  return { source, entry: str(source.entry), nodes, edges, layoutDirty: false };
}

// ---- serialising ----

function serializeState(n: CanvasNode): JsonObject {
  // The passthrough fast path: an untouched node is written back exactly as it
  // was read, which is what keeps an opaque node's unknown fields intact.
  if (!n.statePatch && !n.stateRemoved && !n.handlerPatch && !n.handlerRemoved) return clone(n.raw);

  const out = clone(n.raw);
  if (n.handlerPatch || n.handlerRemoved) {
    const base: JsonObject = isObj(out.handler) ? { ...out.handler } : {};
    for (const k of n.handlerRemoved ?? []) delete base[k];
    // Spread order matters: existing keys keep their position, new keys append.
    out.handler = { ...base, ...clone(n.handlerPatch ?? {}) };
  }
  for (const k of n.stateRemoved ?? []) delete out[k];
  return n.statePatch ? { ...out, ...clone(n.statePatch) } : out;
}

/** The state's own keys as a save would write them, its handler aside. */
export function stateKeys(n: CanvasNode): JsonObject {
  const out: JsonObject = { ...n.raw, ...(n.statePatch ?? {}) };
  for (const k of n.stateRemoved ?? []) delete out[k];
  return out;
}

/** Rebuild the stored `definition` from the model.
 *
 *  Everything the canvas does not model — unknown top-level keys, unknown
 *  handler fields, `colors`, anything a later RFC CY phase adds — survives
 *  because it is cloned from `source` and never overwritten. */
export function toDefinition(model: CanvasModel): JsonObject {
  const out = clone(model.source);

  if (model.entry) out.entry = model.entry;
  out.states = model.nodes.map(serializeState);
  out.transitions = model.edges.map((e) => clone(e.raw));

  if (model.layoutDirty) {
    const prev = isObj(out.layout) ? out.layout : {};
    const prevNodes = isObj(prev.nodes) ? prev.nodes : {};
    const nodes: JsonObject = {};
    for (const n of model.nodes) {
      // ROUNDED: teamgraph.NodePos is `X, Y int`, and Go's decoder refuses a
      // fraction — "cannot unmarshal number 312.5 into … of type int" — so a
      // fractional position fails the whole save. A drag at any zoom other
      // than 1 lands on a fraction, which made saving after a drag fail.
      // A stored `w` / `h` survives the move.
      const old = prevNodes[n.id];
      nodes[n.id] = {
        ...(isObj(old) ? old : {}),
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
      };
    }
    // Derived-node positions (channels, bindings) share the map under reserved
    // prefixes. Kept from the saved layout — they belong to no state, so
    // rebuilding from the states alone would drop every one — unless a state
    // now owns the key.
    const stateIds = new Set(model.nodes.map((n) => n.id));
    const removed = new Set(model.channelsRemoved ?? []);
    for (const [key, v] of Object.entries(prevNodes)) {
      if (isDerivedLayoutKey(key) && !stateIds.has(key) && !removed.has(key)) nodes[key] = v;
    }
    for (const [key, p] of Object.entries(model.derivedPositions ?? {})) {
      if (stateIds.has(key)) continue; // never overwrite a state's own entry
      const old = prevNodes[key];
      nodes[key] = { ...(isObj(old) ? old : {}), x: Math.round(p.x), y: Math.round(p.y) };
    }
    out.layout = { ...prev, nodes };
  }

  if (model.channelsPatch) {
    const next: JsonObject = {};
    for (const key of ["publish", "subscribe"] as const) {
      const list = model.channelsPatch[key]?.map((c) => c.trim()).filter(Boolean);
      if (list?.length) next[key] = list;
    }
    // An emptied ACL leaves the draft. Clearing it on the RUNTIME takes an
    // explicit `{}` in the fork, which lib/fork.ts forkOverlay adds at save,
    // against the version the fork merges over.
    if (Object.keys(next).length) out.channels = next;
    else delete out.channels;
  }

  if (model.walkHooksPatch) {
    const h = model.walkHooksPatch.hooks;
    // Cleared leaves the draft; forkOverlay clears it on the runtime.
    if (h && Object.keys(h).length) out.hooks = clone(h);
    else delete out.hooks;
  }

  if (model.localPatch) {
    // Per kind, wholesale within one. An emptied kind leaves the draft;
    // forkOverlay clears it on the runtime.
    const saved = isObj(model.source.local) ? model.source.local : {};
    const local: JsonObject = { ...clone(saved) };
    for (const [kind, entries] of Object.entries(model.localPatch)) {
      if (!entries) continue;
      if (Object.keys(entries).length) local[kind] = clone(entries);
      else delete local[kind];
    }
    if (Object.keys(local).length) out.local = local;
    else delete out.local;
  }

  if (model.varsPatch) {
    // Emptied leaves the draft; forkOverlay clears it on the runtime.
    if (Object.keys(model.varsPatch).length) out.vars = { ...model.varsPatch };
    else delete out.vars;
  }

  return out;
}

// ---- helpers the UI layer needs, kept here because they are pure ----

/** The handler object for a node, merged with any pending patch. Read-only view
 *  for the inspector; writes go through `patchHandler`. */
export function handlerOf(n: CanvasNode): JsonObject {
  const raw = isObj(n.raw.handler) ? n.raw.handler : {};
  if (!n.handlerPatch && !n.handlerRemoved) return raw;
  const base: JsonObject = { ...raw };
  for (const k of n.handlerRemoved ?? []) delete base[k];
  return { ...base, ...(n.handlerPatch ?? {}) };
}

/** Return a node with `fields` applied to its handler.
 *
 *  `undefined` means CLEAR: the key leaves the handler. For a key the saved
 *  definition has, that is recorded in `handlerRemoved`; a key only the patch
 *  had is simply dropped.
 *
 *  A value equal to the saved one drops out of the patch rather than
 *  shadowing it, so a node edited back to where it started takes the
 *  byte-identical fast path again. */
export function patchHandler(
  n: CanvasNode,
  fields: Record<string, Json | undefined>,
): CanvasNode {
  const raw = isObj(n.raw.handler) ? n.raw.handler : {};
  const next: JsonObject = { ...(n.handlerPatch ?? {}) };
  const removed = new Set(n.handlerRemoved ?? []);
  for (const [k, v] of Object.entries(fields)) {
    delete next[k];
    removed.delete(k);
    if (v === undefined) {
      if (k in raw) removed.add(k);
    } else if (!(k in raw) || JSON.stringify(raw[k]) !== JSON.stringify(v)) {
      next[k] = v;
    }
  }
  // From the patch, else the SAVED kind — not `n.kind`, which may be a patched
  // kind this call just reverted.
  const rawKind = typeof raw.kind === "string" ? raw.kind : "";
  const kind = typeof next.kind === "string" ? next.kind : removed.has("kind") ? "" : rawKind;
  return {
    ...n,
    kind,
    opaque: !isKnownKind(kind),
    handlerPatch: Object.keys(next).length ? next : undefined,
    handlerRemoved: removed.size ? [...removed] : undefined,
  };
}

/** The states reachable in one step from `from` — the valid drag targets. */
export function allowedTargets(model: CanvasModel, from: string): string[] {
  return model.edges.filter((e) => e.from === from).map((e) => e.to);
}

/** The agent name(s) a node's handler runs, for the node face.
 *
 *  A Starter names its agents in `fanout`, not in `agent`/`agents` — the
 *  runtime refuses the latter on a starter outright. So the lookup is by kind
 *  rather than by trying both shapes on every node: a starter with a stray
 *  top-level `agent` is invalid, and drawing it as if it ran that agent would
 *  hide the error the inspector is about to show. */
export function handlerAgents(n: CanvasNode): string[] {
  const h = handlerOf(n);
  if (n.kind === "starter") {
    const f = isObj(h.fanout) ? h.fanout : {};
    const one = str(f.agent);
    if (one) return [one];
    return Array.isArray(f.agents)
      ? f.agents.filter((a): a is string => typeof a === "string" && !!a)
      : [];
  }
  const one = str(h.agent);
  if (one) return [one];
  if (Array.isArray(h.agents)) {
    return h.agents.filter((a): a is string => typeof a === "string" && !!a);
  }
  const cons = str(h.consolidator);
  return cons ? [cons] : [];
}

/** The team's channel ACL as it currently stands — the operator's edit if
 *  there is one, otherwise whatever the definition carries. */
export function teamChannels(model: CanvasModel): TeamChannels {
  if (model.channelsPatch) return model.channelsPatch;
  const raw = model.source.channels;
  if (!isObj(raw)) return {};
  const list = (v: Json | undefined): string[] | undefined =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined;
  return { publish: list(raw.publish), subscribe: list(raw.subscribe) };
}

/** The walk's own hooks as they currently stand — the operator's edit if there
 *  is one, otherwise whatever the definition carries. */
export function walkHooks(model: CanvasModel): JsonObject | undefined {
  if (model.walkHooksPatch) return model.walkHooksPatch.hooks;
  return isObj(model.source.hooks) ? model.source.hooks : undefined;
}

/** The channels a node reads and publishes, for the node face and for deriving
 *  data edges (RFC CZ decision C1).
 *
 *  A starter reads `source.channel` and publishes `sink.channel`; a `channel`
 *  node publishes only, because reading a channel is what a starter is for.
 *  Every other kind touches no channel at all — the Starter is the team's
 *  single ACL subject, so an agent in a wave needs no grant in either
 *  direction and has nothing to show here. */
export function handlerChannels(n: CanvasNode): { source?: string; sink?: string } {
  const h = handlerOf(n);
  if (n.kind === "starter") {
    const source = isObj(h.source) ? str(h.source.channel).trim() : "";
    const sink = isObj(h.sink) ? str(h.sink.channel).trim() : "";
    return { source: source || undefined, sink: sink || undefined };
  }
  if (n.kind === "channel") {
    const sink = str(h.channel).trim();
    return { sink: sink || undefined };
  }
  if (n.kind === "input") {
    // `publish` (loomcycle #1577): the walk's input, put on a channel.
    const sink = isObj(h.publish) ? str(h.publish.channel).trim() : "";
    return { sink: sink || undefined };
  }
  return {};
}

/** The definition's CONTENT as a stable string — what the runtime hashes, so
 *  two models with the same key run the same team. Layout and colours are
 *  left out (presentation, excluded from the hash), and keys are sorted so
 *  the author's typing order is not a difference. Compared against the last
 *  loaded or saved key, it says whether Run would start something other than
 *  what is on screen. */
export function contentKey(model: CanvasModel): string {
  return definitionKey(toDefinition(model));
}

/** contentKey over a definition. An empty section and an absent one are the
 *  same team — `{}` is only how a fork spells "none" — so both key alike. */
export function definitionKey(def: JsonObject): string {
  const { layout: _layout, colors: _colors, ...rest } = def;
  const content: JsonObject = {};
  for (const [k, v] of Object.entries(rest)) {
    if (isObj(v) && !Object.keys(v).length && ["channels", "hooks", "vars", "local"].includes(k)) continue;
    if (k === "local" && isObj(v)) {
      const kinds = Object.fromEntries(Object.entries(v).filter(([, e]) => !(isObj(e) && !Object.keys(e).length)));
      if (Object.keys(kinds).length) content[k] = kinds;
      continue;
    }
    content[k] = v;
  }
  const stable = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(stable)
      : isObj(v)
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]))
        : v;
  return JSON.stringify(stable(content));
}
