// Where a team's variables stand together: one compact grid, not a row as
// wide as the graph.
//
// A variable is read by several states, so a place "under its readers" put
// every variable near the middle of the row and then pushed each one sideways
// off the last: a second row as long as the team, whose lines shared one
// horizontal run and covered the return transitions drawn there. A block has
// one place, and its lines fan out from it.
//
// Pure: no React, no network.

import type { XY } from "./model";

/** One cell of the grid: a variable node at its usual width and height, and
 *  the gap to the next. */
export const VARIABLE_CELL = { x: 220, y: 100 };
/** A state node at its widest (styles.css), to centre the block under a row. */
const STATE_WIDTH = 220;
/** Below the lowest node: clear of the binding row and of the return
 *  transitions that turn under the states. */
export const VARIABLE_BLOCK_DROP = 300;

/** Two columns for a few variables, three from five up. */
export function variableColumns(count: number): number {
  return count <= 4 ? Math.min(2, Math.max(1, count)) : 3;
}

/** The same for a block beside the team: one column while it is no taller than
 *  a team, so that no line starts behind another variable. */
export function variableColumnsBeside(count: number): number {
  return count <= 10 ? 1 : 2;
}

/** The top-left corner of each of `count` cells, row by row, the grid centred
 *  on `top.x` with its first row at `top.y`. A short last row starts at the
 *  left, as text does. Whole numbers: a layout position is an integer in the
 *  definition. */
export function variableGrid(count: number, top: XY, columns = variableColumns(count)): XY[] {
  const left = top.x - (columns * VARIABLE_CELL.x) / 2;
  return Array.from({ length: Math.max(0, count) }, (_, i) => ({
    x: Math.round(left + (i % columns) * VARIABLE_CELL.x),
    y: Math.round(top.y + Math.floor(i / columns) * VARIABLE_CELL.y),
  }));
}

/** The width and height `count` cells take. */
export function variableBlockSize(count: number, columns = variableColumns(count)): { width: number; height: number } {
  return { width: columns * VARIABLE_CELL.x, height: Math.ceil(Math.max(0, count) / columns) * VARIABLE_CELL.y };
}

/** Where a block goes by default: under the middle of what is already placed.
 *  `placed` are nodes' top-left corners. With nothing placed, under the origin. */
export function blockTopBelow(placed: readonly XY[]): XY {
  if (placed.length === 0) return { x: STATE_WIDTH / 2, y: VARIABLE_BLOCK_DROP };
  const xs = placed.map((p) => p.x);
  const ys = placed.map((p) => p.y);
  return {
    x: Math.round((Math.min(...xs) + Math.max(...xs) + STATE_WIDTH) / 2),
    y: Math.max(...ys) + VARIABLE_BLOCK_DROP,
  };
}
