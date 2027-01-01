// The model → @xyflow/react adapter.
//
// Kept pure and out of the component so the mapping is unit-testable and so
// the React layer stays a renderer rather than a translator. Nothing here
// imports React.
//
// TWO edge relations, which is RFC CZ decision C1 and the central visual
// decision in this package. `transitions[]` is CONTROL flow — the walk's own
// graph, drawn solid, drag-created, deletable. A sink channel matching some
// other node's source channel is DATA flow — derived, drawn dashed over the
// top handles, and neither draggable nor deletable, because it is a
// consequence of the two nodes' channel config rather than a thing that
// exists in the definition.
//
// They usually agree and are NOT required to: a Starter may publish to a
// channel nothing reads, and two nodes wired by a transition may share no
// channel at all. Conflating them would hide exactly the mistakes a canvas
// exists to make visible, so both are drawn and never merged.

import type { CanvasEdge, CanvasModel, CanvasNode, XY } from "./model";
import { handlerAgents, handlerChannels, handlerOf, stateKeys } from "./model";
import type { BreakPhase } from "./breakpoints";
import type { Finding } from "./validate";
import type { ChannelNodeView } from "./channelNodes";
import type { BindingNodeView } from "./bindings";
import { agentNodeId, dispatchesAgent, type AgentNodeView } from "./agentNodes";
import {
  centreOf,
  COLUMN_LOOP,
  edgeSides,
  LABEL_GAP,
  LABEL_HEIGHT,
  LABEL_LINE,
  labelWidth,
  routeText,
  ROW_LOOP,
  takesMark,
  transitionRoutes,
  USUAL_SIZE,
  type Box,
  type Measured,
  type Route,
  type Side,
} from "./routes";
import type { ResultItem } from "./output";
import type { WalkRunRow } from "./runs";
import type { RunLine } from "../types";
import { fromState, type VariableFrame, type VariableNodeView } from "./variables";
import { en, type WorkflowMessages } from "../i18n/en";

export { ROUTE_CHARS, routeText, type Measured } from "./routes";

/** Which relation an edge represents. `control` is a transition the operator
 *  drew; `data` is derived from channel wiring and is never draggable. */
/** `limit`: where a used-up loop limit leads (`on_exhausted`). Derived from
 *  the definition like a data edge, and part of the walk's route like a
 *  transition. */
export type FlowEdgeKind = "control" | "data" | "limit";

/** A node's stop toggles, as its face draws them. */
export interface NodeStops {
  phases: readonly { phase: BreakPhase; armed: boolean }[];
  /** While a change is on its way to the runtime. */
  disabled: boolean;
  /** Turning review off on a live walk also approves what is held now. */
  live: boolean;
  onToggle: (phase: BreakPhase) => void;
}

/** A working member as its node's card offers it. */
export interface NodeMember {
  row: WalkRunRow;
  /** Stop it at the end of its turn, or let it go. Absent: the host cannot. */
  onHold?: (runId: string, hold: boolean) => Promise<void>;
  /** Open the canvas's conversation with it. Absent: no such way. */
  onChat?: (runId: string) => void;
  /** Cut off its turn, once asked to stop. */
  onStop?: (runId: string) => Promise<void>;
}

export interface FlowNodeData {
  node: CanvasNode;
  /** Rendered under the title: the agents this state runs. */
  agents: string[];
  /** e.g. "all", "at_least:2" — parallel only. */
  wait?: string;
  consolidator?: string;
  /** Channels this node reads / publishes — starter and channel kinds only. */
  channels: { source?: string; sink?: string };
  /** Fan-out summary for a starter, e.g. "per message · max 8". */
  fanout?: string;
  /** Variable names a `vars` state assigns, for its face. */
  assigns: string[];
  /** Field names the `input` start form declares. */
  formFields: string[];
  /** The hooks this node adds to its runs, as `event: name` labels. */
  hooks: string[];
  isEntry: boolean;
  /** While a walk is live or its trace is on screen: this state's runs, e.g.
   *  "3/8 done · 1 held · 4 running" (lib/runs.ts). */
  pulse?: string;
  /** How many of this state's runs are held for review — drawn louder, since
   *  a hold waits for a person. */
  held?: number;
  /** While a walk runs: where it is (lib/progress.ts). `current` marks an
   *  active state — the walk's position, drawn above the node. */
  progress?: "active" | "passed";
  current?: boolean;
  /** With `current`: which entry of the state this is, and of how many. */
  round?: { n: number; of?: number };
  /** An agent state with a run going: that run's last few lines, live. */
  lines?: RunLine[];
  /** A Decision node's latest recorded answer in this walk, in a few words. */
  decided?: string;
  /** The state's one working member, when a person can stop it or open its
   *  conversation from the card (lib/runs.ts `steerableRow`). */
  member?: NodeMember;
  /** End nodes only: what the walk that finished here produced. */
  result?: ResultItem[];
  /** The entry Input node only, when a walk can be started: opens Start. */
  start?: () => void;
  /** The stops this node can carry, when the host can arm them. A walk's
   *  argument, so they are here and never in the model. */
  stops?: NodeStops;
  /** Findings anchored to this state, worst level first. */
  findings: Finding[];
  [k: string]: unknown;
}

export interface FlowEdgeData {
  kind: FlowEdgeKind;
  /** The transition label — success | pushback:<reason> | conditional:<expr> | cancelled.
   *  Empty on a data edge, which carries a channel rather than a label. */
  on: string;
  /** data edges only: the channel that produced this edge. */
  channel?: string;
  /** `sideLoop` edges only: which line of the labels at its source this one's
   *  is, see sideLoopLabel. */
  labelRow?: number;
  /** `clearLabel` edges only: how far along the curve the label stands, 0…1. */
  labelAt?: number;
  findings: Finding[];
  [k: string]: unknown;
}

export interface FlowNode {
  id: string;
  type: "state";
  position: { x: number; y: number };
  data: FlowNodeData;
  selected?: boolean;
  /** What xyflow measured for this node, fed back in.
   *
   *  REQUIRED for the MiniMap, and easy to miss: a node sizes itself from CSS,
   *  so the graph renders correctly without this. The minimap does not — it
   *  reads dimensions from the store (`nodeHasDimensions` → `measured.width ??
   *  width ?? initialWidth`) and silently renders NOTHING for a node that has
   *  none. Because this adapter rebuilds every FlowNode from the model on each
   *  render, anything xyflow measured is discarded unless it is handed back. */
  measured?: { width: number; height: number };
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  /** Which handle the edge leaves from / arrives at. Derived from geometry —
   *  see BACKWARD routing below. */
  sourceHandle: string;
  targetHandle: string;
  label: string;
  /** The whole step, for a reader who cannot see where the edge runs. */
  ariaLabel?: string;
  data: FlowEdgeData;
  className: string;
  /** `smoothstep` for an edge that loops under the row, so it arcs cleanly;
   *  the default bezier for one between facing sides, and for a variable's. */
  type?: "smoothstep" | "sideLoop" | "clearLabel";
  /** How far from its handles a smoothstep edge turns (xyflow's default is
   *  20). A limit's route turns lower, clear of the transitions under the row;
   *  loops that would share a line turn at different distances. */
  pathOptions?: { offset: number };
  markerEnd: { type: "arrowclosed"; width: number; height: number; color: string };
  animated?: boolean;
  /** Data edges are derived, so xyflow must not offer to remove them — the way
   *  to "delete" one is to change a channel name in the inspector. */
  deletable?: boolean;
}

// Handle ids, shared with the node components so the two cannot drift.
//
// A left-to-right layout needs FOUR control handles, not two. With only
// target-left / source-right, a backward edge (every pushback loop — the
// characteristic shape of a team graph) has to leave the source's RIGHT side
// and re-enter the target's LEFT side, which sends it curving back through
// the nodes it connects, and stacks it on top of the forward edge running
// between the same pair so only one label is legible. Routing backward edges
// through the BOTTOM handles separates them from the forward edge entirely.
//
// Other arrangements (lib/layouts.ts) put the next state on any side, so there
// is a handle each way on all four. The ones a row never needed — in on the
// top and right, out on the top and left — only anchor an edge the layout put
// there: nobody drags from or to them, and they are not drawn.
//
// DATA handles are named by role, not side, because the side depends on the
// kind (C9 amended). A Starter sits IN the data row — channel → Starter →
// agent → channel — so it reads on its LEFT and dispatches to its agent on
// its RIGHT, and its control handles move to the bottom pair: a transition
// between Starters runs under the row, never along the data path it usually
// parallels. A publish node keeps its data handle on top. Either way a data
// edge and a control edge between the same two nodes never share a path,
// which is the conflation C1 says not to do.
export const HANDLE = {
  targetLeft: "t-left",
  sourceRight: "s-right",
  sourceBottom: "s-bottom",
  targetBottom: "t-bottom",
  targetTop: "t-top",
  targetRight: "t-right",
  sourceTop: "s-top",
  sourceLeft: "s-left",
  /** Where a Starter reads its channel (its left side). */
  dataIn: "d-in",
  /** Where a Starter dispatches its agent (its right side), or a publish node
   *  publishes (its top). */
  dataOut: "d-out",
  /** Where a variable is read FROM this state (its capture, form or set):
   *  the bottom, at the far end from the binding handle. */
  sourceVar: "s-var",
  /** The same, for a variable that stands above the state. */
  sourceVarTop: "s-var-top",
  /** The same, for a block of variables to the right of the team. */
  sourceVarRight: "s-var-right",
  /** Where a binding (a Document / Memory its prompt names) feeds in: the
   *  bottom, offset from the loop handle so a binding edge cannot stack on a
   *  pushback loop. Only on kinds that carry a prompt. */
  targetBind: "t-bind",
  /** Where a variable above the state feeds in. An anchor: a data node is
   *  dropped on `targetBind`. */
  targetBindTop: "t-bind-top",
  /** The same, for a block of variables to the right of the team. */
  targetBindRight: "t-bind-right",
} as const;

const SOURCE_SIDE: Record<Side, string> = {
  top: HANDLE.sourceTop,
  right: HANDLE.sourceRight,
  bottom: HANDLE.sourceBottom,
  left: HANDLE.sourceLeft,
};
const TARGET_SIDE: Record<Side, string> = {
  top: HANDLE.targetTop,
  right: HANDLE.targetRight,
  bottom: HANDLE.targetBottom,
  left: HANDLE.targetLeft,
};

/** `MarkerType.ArrowClosed`'s wire value. Inlined rather than imported so this
 *  module stays free of runtime dependencies and unit-testable in node. */
const ARROW = "arrowclosed" as const;

// `context-stroke` makes the arrowhead take the edge path's own stroke, so the
// marker follows the success / pushback / conditional colours from CSS and
// both themes, instead of hardcoding a palette here that would drift from
// styles.css.
const ARROW_COLOR = "context-stroke";

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** The CSS modifier for an edge, from its transition label. `pushback:redo`
 *  and `pushback:rework` share one class — the reason is in the label, not the
 *  colour, and one class per reason would be unbounded. */
export function edgeClass(on: string): string {
  if (on.startsWith("pushback")) return "lb-wf-edge lb-wf-edge--pushback";
  if (on.startsWith("conditional")) return "lb-wf-edge lb-wf-edge--conditional";
  if (on === "cancelled") return "lb-wf-edge lb-wf-edge--cancelled";
  return "lb-wf-edge lb-wf-edge--success";
}

/** A stable edge id. Transitions have no id of their own, and index alone
 *  would reshuffle every handle on a delete — from/to/on is unique because
 *  teamgraph refuses duplicate outbound labels per state. */
export function edgeId(e: CanvasEdge): string {
  return `${e.from} ${e.on} ${e.to}`;
}

/** The one-line fan-out summary on a Starter's face: how wide the wave is and
 *  what bounds it. Returns undefined for every other kind.
 *
 *  Width is a RUNTIME property (decision C3) — `per: message` means "as many
 *  runs as there are messages", which nothing on the canvas can know. So the
 *  face states the RULE and its ceiling rather than a number that would be a
 *  guess. */
export function fanoutSummary(n: CanvasNode, t: WorkflowMessages = en): string | undefined {
  if (n.kind !== "starter") return undefined;
  const raw = handlerOf(n).fanout;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const per = str(raw.per) || "message";
  if (per === "once") return t.node.fanoutOnce;
  const max = typeof raw.max === "number" ? raw.max : undefined;
  return max ? t.node.fanoutPerMessageMax(max) : t.node.fanoutPerMessage;
}

/** The variable names a `vars` state assigns. Sorted, because object key order
 *  is the author's typing order and a node that reshuffles on every edit is
 *  harder to read than one that does not. */
export function assignedVars(n: CanvasNode): string[] {
  if (n.kind !== "vars") return [];
  const set = handlerOf(n).set;
  if (typeof set !== "object" || set === null || Array.isArray(set)) return [];
  return Object.keys(set).sort();
}

/** The top-level field names an `input` state's JSON Schema declares.
 *
 *  Deliberately shallow: the canvas is naming the form's inputs on a node
 *  face, not validating the schema. The runtime does not interpret it either. */
export function formFields(n: CanvasNode): string[] {
  if (n.kind !== "input") return [];
  const schema = handlerOf(n).schema;
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) return [];
  const props = schema.properties;
  if (typeof props !== "object" || props === null || Array.isArray(props)) return [];
  return Object.keys(props);
}

/** The hooks a node adds to the runs it starts (RFC DK-P4c), labelled
 *  `event: name` or `tool event: name`, in the order the runtime chains them:
 *  each tool's own first (tools by name), then the node-level ones.
 *
 *  NAMES ONLY. An inline webhook's URL may carry a token and its headers may
 *  name credentials, so the face gets what a hook_decision event would show —
 *  the same reduction as loomcycle's hooks.WithoutEndpoints. */
export function hookLabels(n: CanvasNode): string[] {
  const h = handlerOf(n);
  const label = (e: unknown): string =>
    typeof e === "string"
      ? e
      : typeof e === "object" && e !== null && !Array.isArray(e) && typeof (e as { name?: unknown }).name === "string"
        ? (e as { name: string }).name
        : "?";
  const events = (m: unknown, prefix: string): string[] => {
    if (typeof m !== "object" || m === null || Array.isArray(m)) return [];
    return Object.keys(m)
      .sort()
      .flatMap((ev) => {
        const list = (m as Record<string, unknown>)[ev];
        return Array.isArray(list) ? list.map((e) => `${prefix}${ev}: ${label(e)}`) : [];
      });
  };
  const tools = h.tool_hooks;
  const toolLabels =
    typeof tools === "object" && tools !== null && !Array.isArray(tools)
      ? Object.keys(tools)
          .sort()
          .flatMap((t) => events((tools as Record<string, unknown>)[t], `${t} `))
      : [];
  return [...toolLabels, ...events(h.hooks, "")];
}

export function toFlowNodes(
  model: CanvasModel,
  findings: Finding[],
  selectedId?: string | null,
  /** Dimensions xyflow reported, by node id. Presentation-only — it never
   *  reaches the definition, the way `layout` does. */
  measured?: Record<string, { width: number; height: number }>,
  t: WorkflowMessages = en,
): FlowNode[] {
  return model.nodes.map((n) => {
    const h = handlerOf(n);
    return {
      id: n.id,
      type: "state" as const,
      position: n.position,
      selected: n.id === selectedId,
      ...(measured?.[n.id] ? { measured: measured[n.id] } : {}),
      data: {
        node: n,
        agents: handlerAgents(n),
        wait: str(h.wait) || undefined,
        consolidator: str(h.consolidator) || undefined,
        channels: handlerChannels(n),
        fanout: fanoutSummary(n, t),
        assigns: assignedVars(n),
        formFields: formFields(n),
        hooks: hookLabels(n),
        isEntry: !!model.entry && n.id === model.entry,
        findings: findings
          .filter((f) => f.nodeId === n.id)
          .sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1)),
      },
    };
  });
}

/** Merge freshly measured dimensions, returning the SAME object when nothing
 *  changed.
 *
 *  The identity check is the point, not an optimisation: the measured map feeds
 *  the node array, which xyflow measures, which emits dimension changes. A new
 *  object every time would loop. */
export function mergeMeasured(prev: Measured, sized: Measured): Measured {
  const changed = Object.entries(sized).some(
    ([id, d]) => prev[id]?.width !== d.width || prev[id]?.height !== d.height,
  );
  return changed ? { ...prev, ...sized } : prev;
}

/** True when the edge runs right-to-left (or onto itself) in the current
 *  layout, and so must be routed as a loop rather than as a forward hop. */
export function isBackward(model: CanvasModel, from: string, to: string): boolean {
  if (from === to) return true;
  const a = model.nodes.find((n) => n.id === from);
  const b = model.nodes.find((n) => n.id === to);
  if (!a || !b) return false;
  return b.position.x < a.position.x;
}

/** True when a transition only restates the data path: its target reads the
 *  channel its source publishes to. The walk does move along it, but the data
 *  row already says so, so it is drawn quietly under the row. */
export function followsData(model: CanvasModel, from: string, to: string): boolean {
  const a = model.nodes.find((n) => n.id === from);
  const b = model.nodes.find((n) => n.id === to);
  if (!a || !b || a.opaque || b.opaque) return false;
  const sink = handlerChannels(a).sink;
  return !!sink && handlerChannels(b).source === sink;
}

/** Marks the transitions a running walk has taken: bolder, and green. The
 *  arrowhead is `context-stroke`, so it follows the class. */
export function markTaken(edges: FlowEdge[], taken: ReadonlySet<string> | undefined): FlowEdge[] {
  if (!taken?.size) return edges;
  return edges.map((e) => (e.data?.kind === "control" && taken.has(e.id) ? { ...e, className: `${e.className} lb-wf-edge--taken` } : e));
}

/** A transition's label: the step it takes, `research → edit`, plus its
 *  route when that is not plain `success` (`review → code · pushback:redo`).
 *  Named for the states because a transition beside a data row is otherwise
 *  easy to misread as a second data path — it says WHEN the next state runs,
 *  not what reaches it. */
export function transitionLabel(e: CanvasEdge): string {
  const step = `${e.from} → ${e.to}`;
  return (e.on === "success" ? step : `${step} · ${e.on}`) + takesMark(e, " ");
}

/** The same edges with what a walk has used of each limit: `1/3` where the
 *  definition's mark says `×3`. The number is the walk's own, which a start
 *  may have changed. */
export function markTakes(
  edges: FlowEdge[],
  takes: readonly { from: string; on: string; to: string; taken: number; max: number }[] | undefined,
): FlowEdge[] {
  if (!takes?.length) return edges;
  const used = new Map(takes.map((k) => [`${k.from} ${k.on} ${k.to}`, `${k.taken}/${k.max}`]));
  const swap = (text: string, count: string) => (/×\d+$/.test(text) ? text.replace(/×\d+$/, count) : text ? `${text} ${count}` : count);
  return edges.map((e) => {
    const count = e.data.kind === "control" ? used.get(e.id) : undefined;
    return count ? { ...e, label: swap(e.label, count), ...(e.ariaLabel ? { ariaLabel: swap(e.ariaLabel, count) } : {}) } : e;
  });
}

/** What is written on a transition. A short forward hop between neighbours
 *  already shows its two states, and their names do not fit the gap between
 *  them: it carries its route alone, shortened, and nothing for plain `success`. An edge
 *  that cannot be read off its ends keeps the whole step: one that arcs under
 *  the row, and one that runs beside a data edge. */
export function drawnLabel(e: CanvasEdge, plainHop: boolean): string {
  if (!plainHop) return transitionLabel(e);
  return e.on === "success" ? takesMark(e, "") : routeText(e.on) + takesMark(e, " ");
}

/** The edges to draw: everything, or — with transitions switched off — only
 *  the derived ones (data, dispatch, bindings), so the data row reads alone. */
export function visibleEdges(edges: readonly FlowEdge[], showTransitions: boolean): FlowEdge[] {
  return showTransitions ? [...edges] : edges.filter((e) => e.data.kind === "data");
}

/** Where used-up loop limits lead (loomcycle 1.192): one edge from a state to
 *  each state its own `on_exhausted`, or one of its transitions', names.
 *  Without these a state entered only that way would stand alone on the
 *  canvas. Derived: changed in the Inspector, never dragged or deleted. A
 *  route that does not resolve is the validator's to report, and is not drawn. */
const LIMIT_DROP = 48;

export function toLimitEdges(model: CanvasModel): FlowEdge[] {
  const states = new Set(model.nodes.map((n) => n.id));
  const starters = new Set(model.nodes.filter(dispatchesAgent).map((n) => n.id));
  // from → to → what is used up, in the definition's order.
  const routes = new Map<string, Map<string, string[]>>();
  const add = (from: string, to: unknown, what: string) => {
    if (typeof to !== "string" || !states.has(to) || !states.has(from) || to === from) return;
    const out = routes.get(from) ?? new Map<string, string[]>();
    routes.set(from, out.set(to, [...(out.get(to) ?? []), what]));
  };
  const times = (n: unknown) => (typeof n === "number" && n > 0 ? ` ×${n}` : "");
  for (const n of model.nodes) {
    const keys = stateKeys(n);
    add(n.id, keys.on_exhausted, `${n.id}${times(keys.max_iterations)}`);
  }
  for (const e of model.edges) add(e.from, e.raw.on_exhausted, `${e.on}${times(e.raw.max_takes)}`);

  const out: FlowEdge[] = [];
  for (const [from, tos] of routes) {
    for (const [to, what] of tos) {
      const fromAgent = starters.has(from);
      out.push({
        id: `limit ${from} ${to}`,
        source: fromAgent ? agentNodeId(model, from) : from,
        target: to,
        sourceHandle: fromAgent ? AGENT_HANDLE.control : HANDLE.sourceBottom,
        targetHandle: HANDLE.targetBottom,
        type: "smoothstep",
        pathOptions: { offset: LIMIT_DROP },
        label: what.join(", "),
        ariaLabel: `${from} → ${to} · used up: ${what.join(", ")}`,
        className: "lb-wf-edge lb-wf-edge--limit",
        markerEnd: { type: ARROW, width: 14, height: 14, color: ARROW_COLOR },
        deletable: false,
        data: { kind: "limit", on: "", findings: [] },
      });
    }
  }
  return out;
}

/** Where the label of a loop beside a column starts: outside the loop, level
 *  with where it leaves its source. Loops from one source share that height, so
 *  each further `row` is a line away from the side the loops run to. */
export function sideLoopLabel(p: {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  offset?: number;
  row?: number;
}): XY {
  const away = p.targetY < p.sourceY ? 1 : -1;
  return {
    x: Math.max(p.sourceX, p.targetX) + (p.offset ?? COLUMN_LOOP.turn) + LABEL_GAP,
    y: p.sourceY + away * (p.row ?? 0) * LABEL_LINE,
  };
}

/** How many loops beside the column leave the same source, the same way, and
 *  turn further out than loop `i`: theirs are the lines above its label. */
function labelRow(model: CanvasModel, routes: readonly (Route | undefined)[], i: number): number {
  const ys = new Map(model.nodes.map((n) => [n.id, n.position.y]));
  const upward = (e: CanvasEdge) => ys.get(e.to)! < ys.get(e.from)!;
  const own = model.edges[i];
  return model.edges.filter(
    (e, j) =>
      e.from === own.from &&
      upward(e) === upward(own) &&
      routes[j]?.source === "right" &&
      (routes[j]?.loop?.offset ?? 0) > routes[i]!.loop!.offset,
  ).length;
}

/** `measured` is what xyflow reported, by node id: where the nodes' centres are
 *  decides which sides an edge between two ordinary states uses. */
export function toFlowEdges(model: CanvasModel, findings: Finding[], measured: Measured = {}): FlowEdge[] {
  const inRow = new Set(model.nodes.filter(dispatchesAgent).map((n) => n.id));
  const routes = transitionRoutes(model, measured);
  const edges = model.edges.map((e, i): FlowEdge => {
    const route = routes[i];
    const beside = route?.source === "right" && !!route.loop;
    const backward = route ? route.source === "bottom" && route.target === "bottom" : isBackward(model, e.from, e.to);
    // A Starter's sides carry its data, so its control handles are the bottom
    // pair; a backward edge uses them on every kind.
    const toBottom = backward || inRow.has(e.to);
    const follows = followsData(model, e.from, e.to);
    // A Starter's transitions LEAVE FROM ITS AGENT. The state's outcome is
    // its runs' results — the Starter only dispatches (RFC DJ) and the run
    // holds the output (RFC DI) — so "and then" starts where the work ended.
    // The edge is still the Starter's transition: same id, same `from`.
    const fromAgent = inRow.has(e.from);
    const fromBottom = backward || fromAgent;
    return {
      id: edgeId(e),
      source: fromAgent ? agentNodeId(model, e.from) : e.from,
      target: e.to,
      sourceHandle: fromAgent
        ? AGENT_HANDLE.control
        : fromBottom
          ? HANDLE.sourceBottom
          : SOURCE_SIDE[route?.source ?? "right"],
      targetHandle: toBottom ? HANDLE.targetBottom : TARGET_SIDE[route?.target ?? "left"],
      ...(beside ? { type: "sideLoop" as const } : fromBottom || toBottom ? { type: "smoothstep" as const } : {}),
      ...(route?.loop && route.loop.offset !== ROW_LOOP.turn ? { pathOptions: { offset: route.loop.offset } } : {}),
      label: drawnLabel(e, !fromBottom && !toBottom && !follows),
      ariaLabel: transitionLabel(e),
      className: edgeClass(e.on) + (follows ? " lb-wf-edge--follows" : ""),
      markerEnd: { type: ARROW, width: 18, height: 18, color: ARROW_COLOR },
      data: {
        kind: "control" as const,
        on: e.on,
        ...(beside ? { labelRow: labelRow(model, routes, i) } : {}),
        findings: findings.filter((f) => f.edgeIndex === i),
      },
    };
  });
  // Loops further out first: a label beside an inner loop can reach the outer
  // one's line, and is drawn over it.
  const out = (e: FlowEdge) => (e.type === "sideLoop" ? (e.pathOptions?.offset ?? 0) : 0);
  return edges.sort((a, b) => out(b) - out(a));
}

/** Where along a side each handle a bezier transition joins stands: the
 *  positions StateNode and styles.css give them. */
const HANDLE_AT: Record<string, { side: Side; at: number }> = {
  [HANDLE.sourceTop]: { side: "top", at: 0.35 },
  [HANDLE.targetTop]: { side: "top", at: 0.65 },
  [HANDLE.sourceBottom]: { side: "bottom", at: 0.65 },
  [HANDLE.targetBottom]: { side: "bottom", at: 0.35 },
  [HANDLE.sourceRight]: { side: "right", at: 0.5 },
  [HANDLE.targetRight]: { side: "right", at: 0.75 },
  [HANDLE.sourceLeft]: { side: "left", at: 0.5 },
  [HANDLE.targetLeft]: { side: "left", at: 0.5 },
};

export interface CurveEnds {
  sourceX: number;
  sourceY: number;
  sourcePosition: string;
  targetX: number;
  targetY: number;
  targetPosition: string;
}

/** The point at `t`, 0…1, of the curve xyflow's getBezierPath draws between
 *  these ends: the same control points, which it does not hand out. */
export function pointOnCurve(p: CurveEnds, t: number): XY {
  const pull = (distance: number) => (distance >= 0 ? 0.5 * distance : 6.25 * Math.sqrt(-distance));
  const control = (x: number, y: number, side: string, toX: number, toY: number): XY =>
    side === "left"
      ? { x: x - pull(x - toX), y }
      : side === "right"
        ? { x: x + pull(toX - x), y }
        : side === "top"
          ? { x, y: y - pull(y - toY) }
          : { x, y: y + pull(toY - y) };
  const c1 = control(p.sourceX, p.sourceY, p.sourcePosition, p.targetX, p.targetY);
  const c2 = control(p.targetX, p.targetY, p.targetPosition, p.sourceX, p.sourceY);
  const u = 1 - t;
  const mix = (a: number, b: number, c: number, d: number) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d;
  return { x: mix(p.sourceX, c1.x, c2.x, p.targetX), y: mix(p.sourceY, c1.y, c2.y, p.targetY) };
}

/** Where a label may stand on its curve, the middle first. */
const LABEL_PLACES = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];

/** The same edges, with a label on a curve moved along it when its middle is
 *  behind one of `nodes`: nodes are drawn over the edges. One that is clear
 *  where xyflow puts it, or is clear nowhere, stays xyflow's own edge. */
export function clearLabels(
  edges: FlowEdge[],
  nodes: readonly { id: string; position: XY }[],
  measured: Measured = {},
): FlowEdge[] {
  const boxes = new Map(
    nodes.map((n): [string, Box] => {
      const { width, height } = measured[n.id] ?? USUAL_SIZE;
      return [n.id, { left: n.position.x, top: n.position.y, right: n.position.x + width, bottom: n.position.y + height }];
    }),
  );
  const end = (box: Box, { side, at }: { side: Side; at: number }): XY => ({
    x: side === "left" ? box.left : side === "right" ? box.right : box.left + at * (box.right - box.left),
    y: side === "top" ? box.top : side === "bottom" ? box.bottom : box.top + at * (box.bottom - box.top),
  });
  return edges.map((e) => {
    const from = boxes.get(e.source);
    const to = boxes.get(e.target);
    const out = HANDLE_AT[e.sourceHandle];
    const into = HANDLE_AT[e.targetHandle];
    if (e.type || e.data.kind !== "control" || !e.label || !from || !to || !out || !into) return e;
    const a = end(from, out);
    const b = end(to, into);
    const ends = { sourceX: a.x, sourceY: a.y, sourcePosition: out.side, targetX: b.x, targetY: b.y, targetPosition: into.side };
    const half = { x: labelWidth(e.label) / 2, y: LABEL_HEIGHT / 2 };
    const clear = LABEL_PLACES.find((t) => {
      const p = pointOnCurve(ends, t);
      return ![...boxes.values()].some(
        (o) => p.x - half.x < o.right && p.x + half.x > o.left && p.y - half.y < o.bottom && p.y + half.y > o.top,
      );
    });
    return clear === undefined || clear === 0.5 ? e : { ...e, type: "clearLabel" as const, data: { ...e.data, labelAt: clear } };
  });
}

/** A data edge's id. Distinct in shape from `edgeId`'s `from on to` so the two
 *  namespaces cannot collide — a transition labelled with a channel name would
 *  otherwise be able to produce the same string. */
export function dataEdgeId(from: string, to: string): string {
  return `data:${from} > ${to}`;
}

/** Handle ids on a channel node: in on the left, out on the right, so in the
 *  data row a channel passes left to right like everything else in it. */
export const CHANNEL_HANDLE = { in: "ch-in", out: "ch-out" } as const;

export interface ChannelFlowData {
  view: ChannelNodeView;
  [k: string]: unknown;
}

export interface ChannelFlowNode {
  id: string;
  type: "channel";
  position: { x: number; y: number };
  data: ChannelFlowData;
  selected?: boolean;
  measured?: { width: number; height: number };
  /** A WIRED channel exists because a node's config names it, so there is
   *  nothing to delete — the way to remove it is to stop naming it. Only a
   *  placed channel nothing is wired to can be removed. */
  deletable: boolean;
  /** Drag to or from a channel sets a Starter's source / sink or a publish
   *  node's channel (lib/channelWiring.ts); nothing else is accepted. */
  connectable: true;
}

export function toChannelFlowNodes(
  views: readonly ChannelNodeView[],
  selectedId?: string | null,
  measured?: Measured,
): ChannelFlowNode[] {
  return views.map((v) => ({
    id: v.id,
    type: "channel" as const,
    position: v.position,
    selected: v.id === selectedId,
    deletable: !v.wired,
    connectable: true as const,
    data: { view: v },
    // Exactly as toFlowNodes does it: the MiniMap draws only nodes with
    // measured dimensions.
    ...(measured?.[v.id] ? { measured: measured[v.id] } : {}),
  }));
}

/** Derive the DATA edges, routed through channel nodes and agent nodes:
 *  (channel → Starter) for what it reads, (Starter → its agent) for the
 *  dispatch, and (agent → channel) for what the agent's runs publish — the
 *  RESULTS leave from the agent, because the agent is what produced them. A
 *  publish node, which runs no agent, publishes from its own handle.
 *
 *  Not stored anywhere — recomputed from the nodes' channel config every time,
 *  because that config is the only truth. They are not required to agree with
 *  `transitions[]`: publishing to a channel nothing reads is how you park
 *  results for a human, and a transition between two states that share no
 *  channel is the ordinary case for non-Starter kinds (decision C1).
 *
 *  Through a node rather than direct: N publishers and M readers of one
 *  channel are N + M edges into one visible junction, not N × M unrelated
 *  lines — which is what makes a fan-in readable. A channel nothing reads, or
 *  nothing publishes to, still gets its node and its one side, so a dangling
 *  sink is visible instead of silently edge-less. A Starter that republishes
 *  to the channel it reads draws both edges: a real, usually unintended loop. */
export function toDataEdges(views: readonly ChannelNodeView[], agents: readonly AgentNodeView[] = []): FlowEdge[] {
  const out: FlowEdge[] = [];
  const edge = (
    source: string,
    target: string,
    sourceHandle: string,
    targetHandle: string,
    channel?: string,
  ): FlowEdge => ({
    id: dataEdgeId(source, target),
    source,
    target,
    sourceHandle,
    targetHandle,
    type: "smoothstep" as const,
    // The channel node names the channel, so the edge does not repeat it.
    label: "",
    className: channel ? "lb-wf-edge lb-wf-edge--data" : "lb-wf-edge lb-wf-edge--dispatch",
    markerEnd: { type: ARROW, width: 14, height: 14, color: ARROW_COLOR },
    deletable: false,
    data: { kind: "data" as const, on: "", ...(channel ? { channel } : {}), findings: [] },
  });
  const agentOf = new Map(agents.map((a) => [a.state, a.id]));
  for (const a of agents) out.push(edge(a.state, a.id, HANDLE.dataOut, AGENT_HANDLE.in));
  for (const v of views) {
    for (const p of v.publishers) {
      const agent = agentOf.get(p);
      out.push(
        agent
          ? edge(agent, v.id, AGENT_HANDLE.out, CHANNEL_HANDLE.in, v.channel)
          : edge(p, v.id, HANDLE.dataOut, CHANNEL_HANDLE.in, v.channel),
      );
    }
    for (const r of v.readers) out.push(edge(v.id, r, CHANNEL_HANDLE.out, HANDLE.dataIn, v.channel));
  }
  return out;
}

/** Handle ids on an agent node: the dispatch arrives on the left, results
 *  leave on the right — and a drag from there to a channel sets the Starter's
 *  sink (lib/channelWiring.ts). `control`, on the bottom, is where the
 *  Starter's transitions leave: a drag from it to a state adds one. */
export const AGENT_HANDLE = { in: "a-in", out: "a-out", control: "a-ctl" } as const;

export interface AgentFlowData {
  view: AgentNodeView;
  /** While a walk is live or its trace is on screen: the runs of this agent,
   *  e.g. "3/8 done · 1 held" — they are the Starter's runs, shown where they
   *  run (lib/runs.ts). */
  pulse?: string;
  held?: number;
  /** Its Starter's place in a running walk (lib/progress.ts). */
  progress?: "active" | "passed";
  /** The run going on it: its last few lines, live. */
  lines?: RunLine[];
  [k: string]: unknown;
}

export interface AgentFlowNode {
  id: string;
  type: "agent";
  position: { x: number; y: number };
  data: AgentFlowData;
  selected?: boolean;
  measured?: { width: number; height: number };
  /** Derived from the Starter's fan-out: removed by removing the Starter. */
  deletable: false;
  connectable: true;
}

/** Agent nodes for xyflow. One is SELECTED with its Starter: selecting either
 *  edits the same state, and the pair should read as one thing. */
export function toAgentFlowNodes(
  views: readonly AgentNodeView[],
  selectedId?: string | null,
  measured?: Measured,
): AgentFlowNode[] {
  return views.map((v) => ({
    id: v.id,
    type: "agent" as const,
    position: v.position,
    selected: !!selectedId && (v.state === selectedId || v.id === selectedId),
    deletable: false as const,
    connectable: true as const,
    data: { view: v },
    ...(measured?.[v.id] ? { measured: measured[v.id] } : {}),
  }));
}

/** A binding node's handle: its top, rising into the states it feeds. */
export const BINDING_HANDLE = { out: "b-out" } as const;

/** The same on each side, for a binding that stands beside or above its
 *  state. All but the top only anchor an edge. */
export const BINDING_SIDE = {
  top: BINDING_HANDLE.out,
  right: "b-out-right",
  bottom: "b-out-bottom",
  left: "b-out-left",
} as const satisfies Record<Side, string>;

export interface BindingFlowData {
  view: BindingNodeView;
  [k: string]: unknown;
}

export interface BindingFlowNode {
  id: string;
  type: "binding";
  position: { x: number; y: number };
  data: BindingFlowData;
  selected?: boolean;
  measured?: { width: number; height: number };
  /** Derived from a prompt's text: removed by editing the prompt. */
  deletable: boolean;
  connectable: true;
}

export function toBindingFlowNodes(
  views: readonly BindingNodeView[],
  selectedId?: string | null,
  measured?: Measured,
): BindingFlowNode[] {
  return views.map((v) => ({
    id: v.id,
    type: "binding" as const,
    position: v.position,
    selected: v.id === selectedId,
    // One nothing reads is only a placed position: it can be deleted. One a
    // prompt names exists because of that prompt.
    deletable: v.readers.length === 0,
    connectable: true as const,
    data: { view: v },
    ...(measured?.[v.id] ? { measured: measured[v.id] } : {}),
  }));
}

/** One edge per (binding → state that reads it). Several fields of one state
 *  naming the same binding are one edge: the relation is "this state reads
 *  it", and which field is on the panel. `states` and `measured` say which
 *  sides face each other; without them it is top to bottom, as in a row. */
export function toBindingEdges(
  views: readonly BindingNodeView[],
  states: readonly CanvasNode[] = [],
  measured: Measured = {},
): FlowEdge[] {
  const byId = new Map(states.map((n) => [n.id, n]));
  const out: FlowEdge[] = [];
  for (const v of views) {
    for (const state of [...new Set(v.readers.map((r) => r.state))]) {
      const { side, above } = sideFacing(v, byId.get(state), measured, 0);
      out.push({
        id: `bind:${v.id} > ${state}`,
        source: v.id,
        target: state,
        sourceHandle: BINDING_SIDE[side],
        targetHandle: above ? HANDLE.targetBindTop : HANDLE.targetBind,
        type: "smoothstep" as const,
        label: "",
        className: "lb-wf-edge lb-wf-edge--binding",
        markerEnd: { type: ARROW, width: 14, height: 14, color: ARROW_COLOR },
        deletable: false,
        data: { kind: "data" as const, on: "", findings: [] },
      });
    }
  }
  return out;
}

/** Handle ids on a variable node: where its sources arrive, and where it feeds
 *  the states that read it — `out`, on top, is the one a drag starts from. */
export const VARIABLE_HANDLE = { in: "v-in", out: "v-out" } as const;

/** The same on each side: the block may stand in the middle of its team. All
 *  but the two above only anchor an edge. */
export const VARIABLE_SIDE = {
  in: { left: VARIABLE_HANDLE.in, top: "v-in-top", right: "v-in-right", bottom: "v-in-bottom" },
  out: { top: VARIABLE_HANDLE.out, left: "v-out-left", right: "v-out-right", bottom: "v-out-bottom" },
} as const satisfies Record<"in" | "out", Record<Side, string>>;

export interface VariableFlowData {
  view: VariableNodeView;
  [k: string]: unknown;
}

export interface VariableFlowNode {
  id: string;
  type: "variable";
  position: { x: number; y: number };
  data: VariableFlowData;
  selected?: boolean;
  deletable: false;
  connectable: true;
  measured?: { width: number; height: number };
}

export function toVariableFlowNodes(
  views: readonly VariableNodeView[],
  selectedId?: string | null,
  measured?: Measured,
): VariableFlowNode[] {
  return views.map((v) => ({
    id: v.id,
    type: "variable" as const,
    position: v.position,
    selected: v.id === selectedId,
    deletable: false as const,
    connectable: true as const,
    data: { view: v },
    ...(measured?.[v.id] ? { measured: measured[v.id] } : {}),
  }));
}

/** The frame's node id. Not a `var:` key, so it can never be taken for a
 *  variable, nor its place for one to store. */
export const VARIABLE_FRAME_ID = "frame:variables";

export interface VariableFrameFlowNode {
  id: string;
  type: "variableFrame";
  position: { x: number; y: number };
  width: number;
  height: number;
  measured: { width: number; height: number };
  /** Below the edges and every node, which all sit at 0 or above. */
  zIndex: -1;
  draggable: boolean;
  selectable: false;
  focusable: false;
  deletable: false;
  connectable: false;
  data: Record<string, unknown>;
}

/** The frame around the variables, as a node of its own.
 *
 *  A plain node and not xyflow's parent of the variables: a child's position
 *  is relative to its parent, while a variable's is stored absolute in
 *  `layout.nodes`, beside the states'. And the frame is computed FROM the
 *  variables, so as their parent each would depend on the other. Its drag is
 *  applied to the variables instead (lib/variables.ts moveVariables). */
export function toVariableFrameNode(frame: VariableFrame, draggable: boolean): VariableFrameFlowNode {
  const size = { width: frame.width, height: frame.height };
  return {
    id: VARIABLE_FRAME_ID,
    type: "variableFrame",
    position: frame.position,
    ...size,
    measured: size,
    zIndex: -1,
    draggable,
    selectable: false,
    focusable: false,
    deletable: false,
    connectable: false,
    data: {},
  };
}

/** Clear space above or below a variable from which its lines leave upright,
 *  however far to the side the state is: a block under a long row sends them
 *  all up, as one fan. */
const UPRIGHT_GAP = 100;

/** The side of a variable or binding `v` that faces a state, and whether `v` is
 *  the higher of the two. With `upright` clear between them that side is the
 *  top or the bottom, however far apart they are sideways. */
function sideFacing(
  v: { id: string; position: XY },
  state: CanvasNode | undefined,
  measured: Measured,
  upright: number,
): { side: Side; above: boolean } {
  if (!state) return { side: "top", above: false };
  const size = measured[v.id] ?? USUAL_SIZE;
  const stateSize = measured[state.id] ?? USUAL_SIZE;
  const from = centreOf(v.position, size);
  const to = centreOf(state.position, stateSize);
  const above = from.y < to.y;
  const gap = Math.abs(to.y - from.y) - (size.height + stateSize.height) / 2;
  return { side: gap >= upright ? (above ? "bottom" : "top") : edgeSides(from, to).source, above };
}

/** A node's class in the minimap: what its colour there goes by (styles.css). */
export function minimapClass(n: { type?: string; data: Record<string, unknown> }): string {
  if (n.type === "channel") return "is-channelref";
  if (n.type === "binding") return "is-binding";
  if (n.type === "agent") return "is-agentref";
  if (n.type === "variable") return "is-variable";
  if (n.type === "variableFrame") return "is-frame";
  const { node } = n.data as { node?: { kind?: string; opaque?: boolean } };
  return node?.opaque ? "is-opaque" : `is-${node?.kind || "unset"}`;
}

/** Where a variable's lines leave and enter a state, by the state's side. */
const STATE_VARIABLE = {
  out: { top: HANDLE.sourceVarTop, right: HANDLE.sourceVarRight, bottom: HANDLE.sourceVar },
  in: { top: HANDLE.targetBindTop, right: HANDLE.targetBindRight, bottom: HANDLE.targetBind },
} as const;

/** The lines of what is selected: a variable's, one from each state it is read
 *  FROM and one to each state whose prompt reads it, or a state's, one for
 *  each variable it sets or reads. With neither selected there are none: most
 *  states read most variables, and every line at once is a web nobody can
 *  follow. Derived from the definition, so not draggable or deletable.
 *
 *  Curves (xyflow's default type), not `smoothstep`: orthogonal lines from one
 *  block to many states share a horizontal run and read as one line, lying on
 *  the return transitions.
 *
 *  `states` and `measured` say which side of each faces the other. A block
 *  standing to the right of the whole team sends every line out to the left,
 *  however high or low the state is, and into the state's right side — or, with
 *  another state in between in its row, by the top or bottom, past that one. */
export function toVariableEdges(
  views: readonly VariableNodeView[],
  states: readonly CanvasNode[],
  selectedId?: string | null,
  measured: Measured = {},
): FlowEdge[] {
  const byId = new Map(states.map((n) => [n.id, n]));
  if (!selectedId || !(byId.has(selectedId) || views.some((v) => v.id === selectedId))) return [];
  const box = (n: { id: string; position: XY }) => {
    const { width, height } = measured[n.id] ?? USUAL_SIZE;
    return { left: n.position.x, top: n.position.y, right: n.position.x + width, bottom: n.position.y + height };
  };
  const team = states.map(box);
  const block = views.map(box);
  const level =
    Math.min(...block.map((b) => b.top)) < Math.max(...team.map((b) => b.bottom)) &&
    Math.max(...block.map((b) => b.bottom)) > Math.min(...team.map((b) => b.top));
  const edgeOfTeam = Math.max(...team.map((b) => b.right));
  const facing = (v: VariableNodeView, state: string): { side: Side; at: "top" | "right" | "bottom" } => {
    const n = byId.get(state);
    const { side, above } = sideFacing(v, n, measured, UPRIGHT_GAP);
    const upright = above ? "top" : "bottom";
    if (!n || !level || v.position.x < edgeOfTeam) return { side, at: upright };
    const own = box(n);
    const between = team.some((b) => b.left >= own.right && b.top < own.bottom && b.bottom > own.top);
    return { side: "left", at: between ? upright : "right" };
  };
  const edge = (id: string, source: string, target: string, sourceHandle: string, targetHandle: string): FlowEdge => ({
    id,
    source,
    target,
    sourceHandle,
    targetHandle,
    label: "",
    className: "lb-wf-edge lb-wf-edge--variable",
    markerEnd: { type: ARROW, width: 14, height: 14, color: ARROW_COLOR },
    deletable: false,
    data: { kind: "data" as const, on: "", findings: [] },
  });
  const out: FlowEdge[] = [];
  for (const v of views) {
    const drawn = (state: string) => v.id === selectedId || state === selectedId;
    for (const state of new Set(v.sources.filter(fromState).map((s) => s.state).filter(drawn))) {
      const { side, at } = facing(v, state);
      out.push(edge(`var:${state} > ${v.id}`, state, v.id, STATE_VARIABLE.out[at], VARIABLE_SIDE.in[side]));
    }
    for (const state of new Set(v.readers.map((r) => r.state).filter(drawn))) {
      const { side, at } = facing(v, state);
      out.push(edge(`var:${v.id} > ${state}`, v.id, state, VARIABLE_SIDE.out[side], STATE_VARIABLE.in[at]));
    }
  }
  return out;
}
