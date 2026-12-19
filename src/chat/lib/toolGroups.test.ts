import { describe, expect, it } from "vitest";
import type { MessagePart } from "./eventReducer";
import { countByStatus, groupToolCalls } from "./toolGroups";

const tool = (id: string, name: string): MessagePart => ({ type: "tool", call: { id, name, input: {} } });
const text = (s: string): MessagePart => ({ type: "text", text: s });
const shape = (parts: MessagePart[]) =>
  groupToolCalls(parts).map((it) => [it.index, it.type === "tools" ? it.calls.map((c) => c.id).join() : it.part.type]);

describe("groupToolCalls", () => {
  it("folds consecutive calls to one tool and starts anew at another tool", () => {
    expect(shape([tool("a", "Document"), tool("b", "Document"), tool("c", "Path"), tool("d", "Document")])).toEqual([
      [0, "a,b"],
      [2, "c"],
      [3, "d"],
    ]);
  });

  it("ends a run at visible content but not at blank text", () => {
    expect(
      shape([tool("a", "Document"), text("\n\n"), tool("b", "Document"), text("Found it"), tool("c", "Document")]),
    ).toEqual([
      [0, "a,b"],
      [3, "text"],
      [4, "c"],
    ]);
  });
});

describe("countByStatus", () => {
  it("counts a call without a result as running and an empty result as finished", () => {
    const base = { name: "Document", input: {} };
    expect(
      countByStatus([
        { ...base, id: "a" },
        { ...base, id: "b", result: "" },
        { ...base, id: "c", result: "no", isError: true },
      ]),
    ).toEqual({ running: 1, succeeded: 1, failed: 1 });
  });
});
