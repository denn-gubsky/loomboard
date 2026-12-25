// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LimitsPanel } from "./LimitsPanel";
import { fromDefinition } from "../lib/model";

afterEach(cleanup);

const model = fromDefinition({
  entry: "develop",
  max_iterations: 8,
  states: [
    { state: "develop", handler: { kind: "agent", agent: "dev" } },
    { state: "review", handler: { kind: "agent", agent: "reviewer" } },
    { state: "ask", handler: { kind: "agent", agent: "lead" } },
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [
    { from: "develop", to: "review", on: "success" },
    { from: "review", to: "develop", on: "pushback:rework", max_takes: 3, on_exhausted: "ask" },
    { from: "review", to: "done", on: "success" },
    { from: "ask", to: "done", on: "success" },
  ],
});
const review = model.nodes[1];
const TAKES = "How often a walk may take pushback:rework → develop";
const ROUTE = "When pushback:rework → develop is used up";

function show(over: Partial<Parameters<typeof LimitsPanel>[0]> = {}) {
  const onStateLimit = vi.fn();
  const onEdgeLimit = vi.fn();
  render(<LimitsPanel model={model} node={review} onStateLimit={onStateLimit} onEdgeLimit={onEdgeLimit} {...over} />);
  return { onStateLimit, onEdgeLimit };
}

describe("LimitsPanel", () => {
  it("shows the state's own number as the team's when it has none, and each transition out of it", () => {
    show();
    const entries = screen.getByLabelText("How often a walk may enter this state") as HTMLInputElement;
    expect(entries.value).toBe("");
    expect(entries.placeholder).toBe("8");
    expect((screen.getByLabelText(TAKES) as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText(ROUTE) as HTMLSelectElement).value).toBe("ask");
    expect(screen.getByText("success → done")).toBeTruthy();
  });

  it("sets and clears the state's limit", () => {
    const { onStateLimit } = show();
    fireEvent.change(screen.getByLabelText("How often a walk may enter this state"), { target: { value: "4" } });
    expect(onStateLimit).toHaveBeenLastCalledWith({ max: 4 });
    fireEvent.change(screen.getByLabelText("When review is used up"), { target: { value: "ask" } });
    expect(onStateLimit).toHaveBeenLastCalledWith({ onExhausted: "ask" });
  });

  it("changes a transition by its place in the team, and offers no route to where it already goes", () => {
    const { onEdgeLimit } = show();
    fireEvent.change(screen.getByLabelText(TAKES), { target: { value: "" } });
    expect(onEdgeLimit).toHaveBeenLastCalledWith(1, { onExhausted: "ask" });
    const route = screen.getByLabelText(ROUTE) as HTMLSelectElement;
    expect([...route.options].map((o) => o.value)).toEqual(["", "review", "ask", "done"]);
    fireEvent.change(route, { target: { value: "" } });
    expect(onEdgeLimit).toHaveBeenLastCalledWith(1, { max: 3 });
  });

  it("offers no route for a transition without a number: it would never be used", () => {
    show();
    expect((screen.getByLabelText("When success → done is used up") as HTMLSelectElement).disabled).toBe(true);
  });

  it("keeps the numbers within what the runtime takes", () => {
    const { onEdgeLimit } = show();
    fireEvent.change(screen.getByLabelText(TAKES), { target: { value: "5000" } });
    expect(onEdgeLimit).toHaveBeenLastCalledWith(1, { max: 1000, onExhausted: "ask" });
    fireEvent.change(screen.getByLabelText(TAKES), { target: { value: "0" } });
    expect(onEdgeLimit).toHaveBeenLastCalledWith(1, { onExhausted: "ask" });
  });
});
