// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ToolCall } from "../lib/eventReducer";
import Message from "./Message";

const call = (id: string, extra: Partial<ToolCall> = {}): ToolCall => ({
  id,
  name: "Document",
  input: { op: id },
  result: `result ${id}`,
  ...extra,
});
const reply = (...calls: ToolCall[]) => (
  <Message message={{ role: "assistant", status: "done", parts: calls.map((c) => ({ type: "tool", call: c })) }} />
);

afterEach(cleanup);

describe("ToolGroup", () => {
  it("shows one line with the count and only the statuses present", () => {
    const { rerender } = render(reply(call("a"), call("b")));
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Document (2)"]);
    expect(screen.getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual(["2 succeeded"]);

    rerender(reply(call("a"), call("b", { isError: true }), call("c", { result: undefined })));
    expect(screen.getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual([
      "1 running",
      "1 succeeded",
      "1 failed",
    ]);
  });

  it("shows a call that was stopped without a result as failed, not running", () => {
    render(reply(call("a", { result: undefined, stopped: true }), call("b")));
    expect(screen.getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual(["1 succeeded", "1 failed"]);
    fireEvent.click(screen.getByRole("button"));
    expect(document.querySelectorAll(".spin")).toHaveLength(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Document" })[0]);
    expect(screen.getByText("Stopped.")).toBeTruthy();
  });

  it("unfolds to a card per call, each of which unfolds to its result", () => {
    render(reply(call("a"), call("b")));
    fireEvent.click(screen.getByRole("button"));
    const cards = screen.getAllByRole("button", { name: "Document" });
    expect(cards).toHaveLength(2);
    fireEvent.click(cards[1]);
    expect(screen.getByText("result b")).toBeTruthy();
    expect(screen.queryByText("result a")).toBeNull();
  });

  it("keeps a lone call as its own card, still open when a second call joins it", () => {
    const { rerender } = render(reply(call("a")));
    fireEvent.click(screen.getByRole("button", { name: "Document" }));
    rerender(reply(call("a"), call("b")));
    expect(screen.getByRole("button", { name: /Document \(2\)/ })).toBeTruthy();
    expect(screen.getByText("result a")).toBeTruthy();
  });
});
