// Which way each transition runs between two ordinary states: the sides it
// leaves and enters by, and the loop a return takes round what is in its way.
//
// Apart from the xyflow adapter (lib/flow.ts) because what is PLACED near the
// transitions has to know where they run: a binding keeps off them
// (lib/bindings.ts).
//
// Pure: no React, no network.

import { dispatchesAgent } from "./agentNodes";
import type { CanvasEdge, CanvasModel, CanvasNode, XY } from "./model";

export type Measured = Record<string, { width: number; height: number }>;

/** Which side of a node an edge should leave and enter by. */
export type Side = "top" | "right" | "bottom" | "left";

/** The facing sides of two nodes, from their centres. A diagonal tie goes
 *  sideways. */
export function edgeSides(from: XY, to: XY): { source: Side; target: Side } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { source: "right", target: "left" } : { source: "left", target: "right" };
  }
  return dy >= 0 ? { source: "bottom", target: "top" } : { source: "top", target: "bottom" };
}

/** A node's size until xyflow has measured it. */
export const USUAL_SIZE = { width: 220, height: 90 };
/** Two nodes whose tops, or centres, differ by less are in one row; whose left
 *  edges, or centres, do, in one column. */
const ROW_TOLERANCE = 60;

export function centreOf(p: XY, size: { width: number; height: number } = USUAL_SIZE): XY {
  return { x: p.x + size.width / 2, y: p.y + size.height / 2 };
}

/** How far a loop turns from its handles — under a row, xyflow's own default —
 *  and how much further for each loop already there: a label's height under a
 *  row, a short label's width beside a column. */
export const ROW_LOOP = { turn: 20, lane: 20 };
export const COLUMN_LOOP = { turn: 30, lane: 30 };
/** A return with a clear way straight back takes it when another state stands
 *  this near beside the column: a loop there would lie on that one's edges. Or
 *  nearer than the loop's label reaches, which would end up behind it. */
const COLUMN_ROOM = 120;

/** The sides a transition between two ordinary states runs between. The same
 *  side twice is a loop: `run` is then where its long part lies (y under a
 *  row, x beside a column), and `span` what it covers on the other axis. */
export interface Route {
  source: Side;
  target: Side;
  loop?: { offset: number; run: number; span: readonly [number, number] };
}

function transitionRoute(model: CanvasModel, e: CanvasEdge, measured: Measured): Route {
  const from = model.nodes.find((n) => n.id === e.from);
  const to = model.nodes.find((n) => n.id === e.to);
  if (!from || !to) return { source: "right", target: "left" };
  const centre = (n: CanvasNode) => centreOf(n.position, measured[n.id]);
  // Tops as well as centres: a layout lines up tops, and a node grows as a walk
  // writes its lines on it, which must not turn a return into a forward hop.
  const inRow = (n: CanvasNode) =>
    Math.abs(n.position.y - from.position.y) < ROW_TOLERANCE || Math.abs(centre(n).y - centre(from).y) < ROW_TOLERANCE;
  const box = (n: CanvasNode) => {
    const { width, height } = measured[n.id] ?? USUAL_SIZE;
    return { left: n.position.x, top: n.position.y, right: n.position.x + width, bottom: n.position.y + height };
  };
  const a = centre(from);
  const b = centre(to);
  const others = model.nodes.filter((n) => n !== from && n !== to);
  const pushback = e.on.startsWith("pushback");

  if (from === to || inRow(to)) {
    if (b.x > a.x || (from !== to && b.x === a.x)) return { source: "right", target: "left" };
    // Right to left: the next step of a row that runs that way (a snake's
    // second), unless it is a return or would run through a node.
    const blocked = others.some((n) => inRow(n) && centre(n).x > b.x && centre(n).x < a.x);
    if (from !== to && !blocked && !pushback) return { source: "left", target: "right" };
    // From the out handle at 65% of one to the in handle at 35% of the other.
    const ends = [a.x + 0.15 * (box(from).right - box(from).left), b.x - 0.15 * (box(to).right - box(to).left)];
    return {
      source: "bottom",
      target: "bottom",
      loop: {
        offset: ROW_LOOP.turn,
        run: Math.max(box(from).bottom, box(to).bottom) + ROW_LOOP.turn,
        span: [Math.min(...ends), Math.max(...ends)],
      },
    };
  }

  const inColumn = (n: CanvasNode) =>
    Math.abs(n.position.x - from.position.x) < ROW_TOLERANCE || Math.abs(centre(n).x - a.x) < ROW_TOLERANCE;
  if (!inColumn(to)) return edgeSides(a, b);
  const span = [Math.min(a.y, b.y), Math.max(a.y, b.y)] as const;
  const blocked = others.some((n) => inColumn(n) && centre(n).y > span[0] && centre(n).y < span[1]);
  if (!blocked && !pushback) return edgeSides({ x: 0, y: a.y }, { x: 0, y: b.y });
  // Beside the column, past whatever stands there.
  const own = Math.max(box(from).right, box(to).right);
  const beside = others.map(box).filter((o) => o.top < span[1] && o.bottom > span[0]);
  // A return across the open middle of a ring, for one.
  const room = Math.max(COLUMN_ROOM, COLUMN_LOOP.turn + LABEL_GAP + labelWidth(sideLabel(e)));
  if (!blocked && beside.some((o) => o.right > own && o.left < own + room)) {
    return edgeSides({ x: 0, y: a.y }, { x: 0, y: b.y });
  }
  let clear = own;
  for (let o; (o = beside.find((x) => x.right > clear && x.left < clear + 2 * COLUMN_LOOP.turn)); ) clear = o.right;
  return {
    source: "right",
    target: "right",
    loop: { offset: clear - own + COLUMN_LOOP.turn, run: clear + COLUMN_LOOP.turn, span },
  };
}

/** The same routes with the loops that would share a line set apart: the
 *  shorter keeps its place, and the longer turns further out, round it. */
function spreadLoops(routes: readonly (Route | undefined)[]): (Route | undefined)[] {
  const out = [...routes];
  const length = (r: Route) => r.loop!.span[1] - r.loop!.span[0];
  const placed: Route[] = [];
  routes
    .flatMap((r, i) => (r?.loop ? [{ r, i }] : []))
    .sort((x, y) => length(x.r) - length(y.r) || x.i - y.i)
    .forEach(({ r, i }) => {
      const { lane } = r.source === "bottom" ? ROW_LOOP : COLUMN_LOOP;
      let loop = r.loop!;
      const meets = (p: Route) =>
        p.source === r.source &&
        Math.abs(p.loop!.run - loop.run) < lane &&
        p.loop!.span[0] < loop.span[1] &&
        loop.span[0] < p.loop!.span[1];
      // Bounded: a loop moves at most one lane per loop already placed. A stored
      // position too large for a lane to change it (positions come from a saved
      // definition, which anyone who can save a team writes) would otherwise
      // never stop meeting, and hang every canvas that opens the team.
      for (let moved = 0; moved <= placed.length && placed.some(meets); moved++) {
        loop = { ...loop, offset: loop.offset + lane, run: loop.run + lane };
      }
      placed.push((out[i] = { ...r, loop }));
    });
  return out;
}

/** Every transition's route, in the model's order. None for a Starter's: its
 *  sides carry its data, and its transitions run under the row. */
export function transitionRoutes(model: CanvasModel, measured: Measured = {}): (Route | undefined)[] {
  const starters = new Set(model.nodes.filter(dispatchesAgent).map((n) => n.id));
  return spreadLoops(
    model.edges.map((e) => (starters.has(e.from) || starters.has(e.to) ? undefined : transitionRoute(model, e, measured))),
  );
}

/** `×3` on a transition one walk may take three times (`max_takes`). */
export function takesMark(e: CanvasEdge, gap: string): string {
  const n = e.raw.max_takes;
  return typeof n === "number" && n > 0 ? `${gap}×${n}` : "";
}

/** How many characters of a route fit between two neighbouring nodes. */
export const ROUTE_CHARS = 20;

/** A route as it is written in that gap: its condition or reason without the
 *  kind in front (`conditional:` and `pushback:` are already the edge's colour
 *  and dash), cut to what fits. The whole route stays in the edge's
 *  aria-label and in the Inspector. */
export function routeText(on: string): string {
  const own = on.slice(on.indexOf(":") + 1).trim();
  const chars = Array.from(own || on);
  return chars.length > ROUTE_CHARS ? `${chars.slice(0, ROUTE_CHARS - 1).join("")}…` : chars.join("");
}

/** The height of a label's text, and of a line of labels: the background behind
 *  one (4px past its text) stays off the text of the next. */
export const LABEL_HEIGHT = 13;
export const LABEL_LINE = 18;
/** Between a side loop's run and its label: the label's background and a gap. */
export const LABEL_GAP = 8;

/** About how wide a label's text is: 11px type, without measuring it. */
export function labelWidth(text: string): number {
  return Math.ceil(Array.from(text).length * 5.5);
}

/** What is written beside a column loop: as on any short hop (lib/flow.ts). */
function sideLabel(e: CanvasEdge): string {
  return e.on === "success" ? takesMark(e, "") : routeText(e.on) + takesMark(e, " ");
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How much wider than usual a long name makes a state (styles.css): a loop
 *  turns from its real side, which is known only once it is drawn. */
export const STATE_GROWTH = 26;

/** The room each loop takes, its label included: under a row down to the label
 *  on its run, beside a column out to the end of the text past it. */
export function loopBoxes(model: CanvasModel): Box[] {
  return transitionRoutes(model).flatMap((r, i) => {
    if (!r?.loop) return [];
    const { offset, run, span } = r.loop;
    if (r.source === "bottom") {
      return [{ left: span[0], right: span[1], top: run - offset, bottom: run + LABEL_HEIGHT / 2 }];
    }
    const reach = STATE_GROWTH + LABEL_GAP + labelWidth(sideLabel(model.edges[i]));
    return [{ left: run - offset, right: run + reach, top: span[0] - LABEL_LINE, bottom: span[1] + LABEL_LINE }];
  });
}

/** The transitions that go straight from one state to another, centre to
 *  centre: near enough to where the curve is drawn. */
export function straightRuns(model: CanvasModel): [XY, XY][] {
  const at = new Map(model.nodes.map((n) => [n.id, centreOf(n.position)]));
  return transitionRoutes(model).flatMap((r, i): [XY, XY][] => {
    const { from, to } = model.edges[i];
    const a = at.get(from);
    const b = at.get(to);
    return a && b && from !== to && !r?.loop ? [[a, b]] : [];
  });
}

/** Whether the segment from `a` to `b` has a point inside `box`. */
export function crosses(a: XY, b: XY, box: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [start, along, low, high] of [
    [a.x, b.x - a.x, box.left, box.right],
    [a.y, b.y - a.y, box.top, box.bottom],
  ]) {
    if (along === 0) {
      if (start <= low || start >= high) return false;
      continue;
    }
    const ends = [(low - start) / along, (high - start) / along];
    from = Math.max(from, Math.min(...ends));
    to = Math.min(to, Math.max(...ends));
  }
  return from < to;
}
