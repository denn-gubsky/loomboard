import { describe, expect, it, vi } from "vitest";
import { dropState, groupByColumn, layoutColumns } from "./board";

interface Item {
  id: string;
  at?: string | null;
}
const at = (i: Item) => i.at;
const COLUMNS = [{ key: "todo", label: "To do" }, { key: "doing" }, { key: "done" }];
const keys = (columns: { key: string }[]) => columns.map((c) => c.key);

describe("layoutColumns", () => {
  it("keeps the given columns and their order when no item is in them", () => {
    expect(layoutColumns(COLUMNS, [], at)).toEqual(COLUMNS);
  });

  it("hides unlisted values by default", () => {
    expect(keys(layoutColumns(COLUMNS, [{ id: "1", at: "review" }], at))).toEqual(["todo", "doing", "done"]);
  });

  it("appends one column per unlisted value, in first-seen order", () => {
    const items = [
      { id: "1", at: "review" },
      { id: "2", at: "done" },
      { id: "3", at: "archived" },
      { id: "4", at: "review" },
    ];
    expect(keys(layoutColumns(COLUMNS, items, at, "append"))).toEqual(["todo", "doing", "done", "review", "archived"]);
  });

  it("adds no column for an item without a value", () => {
    const items: Item[] = [{ id: "1" }, { id: "2", at: null }, { id: "3", at: "" }];
    expect(layoutColumns([], items, at, "append")).toEqual([]);
  });

  it("draws a repeated key once, as first given", () => {
    expect(layoutColumns([...COLUMNS, { key: "todo", label: "Again" }], [], at)).toEqual(COLUMNS);
  });
});

describe("groupByColumn", () => {
  it("has an entry for every column, empty ones included", () => {
    const groups = groupByColumn(COLUMNS, [{ id: "1", at: "doing" }], at);
    expect([...groups.keys()]).toEqual(["todo", "doing", "done"]);
    expect(groups.get("todo")).toEqual([]);
  });

  it("preserves the items' order within a column", () => {
    const items = [
      { id: "c", at: "todo" },
      { id: "x", at: "done" },
      { id: "a", at: "todo" },
      { id: "b", at: "todo" },
    ];
    expect(groupByColumn(COLUMNS, items, at).get("todo")?.map((i) => i.id)).toEqual(["c", "a", "b"]);
  });

  it("leaves out items whose value is unknown or missing", () => {
    const items: Item[] = [{ id: "1", at: "review" }, { id: "2" }, { id: "3", at: null }, { id: "4", at: "" }];
    expect([...groupByColumn(COLUMNS, items, at).values()].flat()).toEqual([]);
  });
});

describe("dropState", () => {
  it("is idle with no drag", () => {
    expect(dropState(null, "todo", () => true)).toBe("idle");
  });

  it("is the source for the item's own column, without asking canDrop", () => {
    const canDrop = vi.fn(() => true);
    expect(dropState({ id: "1", from: "todo" }, "todo", canDrop)).toBe("source");
    expect(canDrop).not.toHaveBeenCalled();
  });

  it("takes any other column by default", () => {
    expect(dropState({ id: "1", from: "todo" }, "done")).toBe("target");
    expect(dropState({ id: "1", from: undefined }, "todo")).toBe("target");
  });

  it("follows canDrop, which gets the drag and the column", () => {
    const canDrop = vi.fn((_: unknown, to: string) => to === "doing");
    const drag = { id: "1", from: "todo" };
    expect(dropState(drag, "doing", canDrop)).toBe("target");
    expect(dropState(drag, "done", canDrop)).toBe("blocked");
    expect(canDrop).toHaveBeenCalledWith(drag, "done");
  });
});
