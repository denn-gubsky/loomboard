// Alternative automatic layouts for a team graph, offered as a menu.
//
// WHY more than one: autoLayout draws the pipeline in the order things happen,
// left to right, so a linear team is one long row that no screen holds, and
// its return transitions all run under that row. Each pattern here is the same
// walk bent into a shape that suits a case:
//
//   line     autoLayout as it is: short pipelines, and fan-outs;
//   snake    long pipelines that should fit a screen: rows that turn back, so
//            consecutive steps stay adjacent;
//   circle   teams with return loops: a return is a chord across the middle
//            instead of a route under the row;
//   polygon  the same as a triangle or a rectangle, by its number of sides;
//   topDown  narrow windows: the layers turned 90°.
//
// Every pattern rearranges autoLayout's result rather than reading the graph
// again, so all of them place the same nodes and agree on their order. The
// team's variables come along as one block (variableBlock.ts): below a line,
// and to the right of every other shape — below those, its lines to the upper
// states would run behind the lower ones.
//
// Deterministic for the reason layout.ts is, and whole numbers only: a layout
// position is an integer in the definition.
//
// Pure: no React, no network.

import { BINDING_CLEARANCE, bindingNodes, releaseBindings } from "./bindings";
import { autoLayout, COLUMN_WIDTH, ROW_HEIGHT, withLayout } from "./layout";
import type { CanvasModel, XY } from "./model";
import { blockTopBelow, variableBlockSize, variableColumnsBeside, variableGrid } from "./variableBlock";
import { variableNodes } from "./variables";

export type LayoutPattern = "line" | "snake" | "circle" | "polygon" | "topDown";

export const LAYOUT_PATTERNS: readonly LayoutPattern[] = ["line", "snake", "circle", "polygon", "topDown"];

export interface ArrangeOptions {
  /** `polygon`: corners, 3 (the default) to 8. Four stand square to the screen. */
  sides?: number;
  /** `snake`: nodes in a row. */
  perRow?: number;
}

/** A node as the patterns reckon it: its widest (styles.css) and a usual height. */
const NODE = { width: 220, height: 110 };
/** The least space a ring leaves between two nodes' boxes. */
const NODE_GAP = 80;
/** `snake`: room for a node and a transition's label. */
const SNAKE_ROW = 260;
/** `topDown`: the step between layers. */
const TOP_DOWN_ROW = 190;
const MIN_RADIUS = 260;
/** Circumference a ring allows per node. */
const ARC_PER_NODE = 300;
/** Between a shape and the variable block beside it. Returns run down the right
 *  of a column with their labels outside them (lib/flow.ts), and only a snake
 *  has none there. */
const BLOCK_GAP = { snake: 160, other: 240 };

/** autoLayout's ids in the order things happen. */
function walkOrder(base: Record<string, XY>): string[] {
  return Object.keys(base)
    .map((id, i) => ({ id, i, p: base[id] }))
    .sort((a, b) => a.p.x - b.p.x || a.p.y - b.p.y || a.i - b.i)
    .map((e) => e.id);
}

/** A column becomes a row, still centred on the spine, now x = 0. */
function topDown(base: Record<string, XY>): Record<string, XY> {
  return Object.fromEntries(
    Object.entries(base).map(([id, p]) => [
      id,
      { x: (p.y / ROW_HEIGHT) * COLUMN_WIDTH, y: (p.x / COLUMN_WIDTH) * TOP_DOWN_ROW },
    ]),
  );
}

/** Boustrophedon: odd rows run right to left. */
function snake(order: readonly string[], perRow: number | undefined): Record<string, XY> {
  const auto = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(order.length))));
  const width = perRow !== undefined && Number.isFinite(perRow) ? Math.max(1, Math.floor(perRow)) : auto;
  return Object.fromEntries(
    order.map((id, i) => {
      const row = Math.floor(i / width);
      const col = row % 2 ? width - 1 - (i % width) : i % width;
      return [id, { x: col * COLUMN_WIDTH, y: row * SNAKE_ROW }];
    }),
  );
}

/** The point at `turn` (0…1, clockwise from 12 o'clock) on the unit circle. */
function onCircle(turn: number): XY {
  const angle = 2 * Math.PI * turn - Math.PI / 2;
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

/** `count` centres along a regular polygon of circumradius 1, clockwise from
 *  the top corner — of four sides, from the top left one: a rectangle, where
 *  the same start would give a diamond. With a node or more per corner, every
 *  corner holds one and the sides share the rest; with fewer, they are spaced
 *  by perimeter. */
function onPolygon(count: number, sides: number): XY[] {
  const start = sides === 4 ? -1 / 8 : 0;
  const corner = (k: number) => onCircle(start + k / sides);
  /** `t` is along side `k`, 0 at its first corner. */
  const along = (k: number, t: number): XY => {
    const a = corner(k);
    const b = corner(k + 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  if (count < sides) {
    return Array.from({ length: count }, (_, i) => {
      const at = (i * sides) / count;
      return along(Math.floor(at), at - Math.floor(at));
    });
  }
  const extra = count - sides;
  return Array.from({ length: sides }, (_, k) => {
    // Spreads a remainder round the shape instead of filling the first sides.
    const inside = Math.floor(((k + 1) * extra) / sides) - Math.floor((k * extra) / sides);
    return Array.from({ length: inside + 1 }, (_, j) => along(k, j / (inside + 1)));
  }).flat();
}

/** The radius for centres given on a unit shape: by node count, and larger
 *  where two boxes would otherwise stand closer than NODE_GAP. */
function ringRadius(unit: readonly XY[]): number {
  let radius = Math.max(MIN_RADIUS, (unit.length * ARC_PER_NODE) / (2 * Math.PI));
  for (let i = 0; i < unit.length; i++) {
    for (let j = i + 1; j < unit.length; j++) {
      // Clear on either axis is clear: the smaller of the two radii will do.
      radius = Math.max(
        radius,
        Math.min(
          (NODE.width + NODE_GAP) / Math.abs(unit[i].x - unit[j].x),
          (NODE.height + NODE_GAP) / Math.abs(unit[i].y - unit[j].y),
        ),
      );
    }
  }
  return radius;
}

/** Scale unit centres to size and give each node its top-left corner. */
function ring(order: readonly string[], unit: readonly XY[]): Record<string, XY> {
  const radius = ringRadius(unit);
  return Object.fromEntries(
    order.map((id, i) => [id, { x: unit[i].x * radius - NODE.width / 2, y: unit[i].y * radius - NODE.height / 2 }]),
  );
}

function circle(order: readonly string[]): Record<string, XY> {
  return ring(
    order,
    order.map((_, i) => onCircle(i / order.length)),
  );
}

function polygon(order: readonly string[], sides = 3): Record<string, XY> {
  return ring(order, onPolygon(order.length, Math.min(8, Math.max(3, Math.round(sides)))));
}

/** The variable block's cells to the right of a shape, half way down it. A
 *  binding may stand out past the states it feeds, so it counts too. */
function blockBeside(model: CanvasModel, positions: Record<string, XY>, count: number, gap: number): XY[] {
  const placed = Object.values(positions);
  const bindings = bindingNodes(withLayout(releaseBindings(model), positions, false)).filter((b) => b.readers.length > 0);
  const right = Math.max(
    ...placed.map((p) => p.x + NODE.width),
    ...bindings.map((b) => b.position.x + BINDING_CLEARANCE.x),
  );
  const ys = placed.map((p) => p.y);
  const columns = variableColumnsBeside(count);
  const { width, height } = variableBlockSize(count, columns);
  const middle = (Math.min(...ys) + Math.max(...ys) + NODE.height) / 2;
  return variableGrid(count, { x: right + gap + width / 2, y: middle - height / 2 }, columns);
}

function rounded(p: XY): XY {
  // `+ 0` turns -0 into 0.
  return { x: Math.round(p.x) + 0, y: Math.round(p.y) + 0 };
}

/** Positions for every node autoLayout places, arranged by `pattern`, plus one
 *  for every variable node (`var:<name>`), as one block. */
export function arrange(model: CanvasModel, pattern: LayoutPattern, options: ArrangeOptions = {}): Record<string, XY> {
  const base = autoLayout(model);
  let positions = base;
  if (pattern === "topDown") positions = topDown(base);
  else if (pattern === "snake") positions = snake(walkOrder(base), options.perRow);
  else if (pattern === "circle") positions = circle(walkOrder(base));
  else if (pattern === "polygon") positions = polygon(walkOrder(base), options.sides);

  const out: Record<string, XY> = {};
  for (const [id, p] of Object.entries(positions)) out[id] = rounded(p);
  const variables = variableNodes(model);
  const placed = Object.values(out);
  const cells =
    pattern === "line" || placed.length === 0
      ? variableGrid(variables.length, blockTopBelow(placed))
      : blockBeside(model, out, variables.length, pattern === "snake" ? BLOCK_GAP.snake : BLOCK_GAP.other);
  variables.forEach((v, i) => {
    out[v.id] = rounded(cells[i]);
  });
  return out;
}

/** What choosing an arrangement does: every node `arrange` places moves there,
 *  and the bindings states read go back to their place beside those states —
 *  one dragged earlier would stay where the old shape was. The layout is then
 *  the operator's to save. */
export function rearrange(model: CanvasModel, pattern: LayoutPattern, options: ArrangeOptions = {}): CanvasModel {
  return withLayout(releaseBindings(model), arrange(model, pattern, options), true);
}
