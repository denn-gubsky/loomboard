// The board's rules, without React: which columns there are, which items are in
// each, and what a drag may do to a column.

export interface BoardColumn {
  key: string;
  /** Shown in the header. Default: the key. */
  label?: string;
}

export interface DragInfo {
  id: string;
  /** The column the item is in. undefined = it is not on the board (it comes
   *  from outside, or its column is not listed). */
  from: string | undefined;
}

export type ItemColumn<T> = (item: T) => string | undefined | null;
export type Unlisted = "hide" | "append";
export type CanDrop = (drag: DragInfo, to: string) => boolean;
export type DropState = "source" | "target" | "blocked" | "idle";

/** The columns to draw: the given ones in order (a repeated key once), then,
 *  with "append", one per unlisted value in the order the items show it. An
 *  item with no value never adds a column. */
export function layoutColumns<T>(
  columns: readonly BoardColumn[],
  items: readonly T[],
  itemColumn: ItemColumn<T>,
  unlisted: Unlisted = "hide",
): BoardColumn[] {
  const byKey = new Map<string, BoardColumn>();
  for (const column of columns) {
    if (!byKey.has(column.key)) byKey.set(column.key, column);
  }
  if (unlisted === "append") {
    for (const item of items) {
      const key = itemColumn(item);
      if (key && !byKey.has(key)) byKey.set(key, { key });
    }
  }
  return [...byKey.values()];
}

/** Each column's items in the order given, with an entry for an empty column.
 *  Items in no column of `columns` are left out. */
export function groupByColumn<T>(
  columns: readonly BoardColumn[],
  items: readonly T[],
  itemColumn: ItemColumn<T>,
): Map<string, T[]> {
  const groups = new Map<string, T[]>(columns.map((c) => [c.key, []]));
  for (const item of items) {
    const key = itemColumn(item);
    if (key != null) groups.get(key)?.push(item);
  }
  return groups;
}

/** What the drag in progress means for one column. The item's own column is
 *  the source and `canDrop` is not asked about it. */
export function dropState(drag: DragInfo | null, columnKey: string, canDrop?: CanDrop): DropState {
  if (!drag) return "idle";
  if (drag.from === columnKey) return "source";
  return !canDrop || canDrop(drag, columnKey) ? "target" : "blocked";
}
