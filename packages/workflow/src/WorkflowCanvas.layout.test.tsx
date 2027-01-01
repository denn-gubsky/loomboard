// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { arrange, type ArrangeOptions, type LayoutPattern } from "./lib/layouts";
import { fromDefinition } from "./lib/model";
import type { WorkflowDataLayer } from "./types";

afterEach(cleanup);

const IDS = ["a", "b", "c", "d", "e", "f"];
const definition = {
  entry: "a",
  states: [
    ...IDS.map((state) => ({ state, handler: { kind: "agent", agent: "x", input_template: "${var.tone}" } })),
    { state: "done", handler: { kind: "terminal" } },
  ],
  transitions: [...IDS.slice(1), "done"].map((to, i) => ({ from: IDS[i], to, on: "success" })),
  vars: { tone: "warm" },
  layout: { nodes: { ...Object.fromEntries([...IDS, "done"].map((id, i) => [id, { x: i * 7, y: 3 }])), "var:tone": { x: 1, y: 2 } } },
};

function open(mode?: "readonly") {
  const team = { def_id: "d1", name: "blog", version: 1, definition };
  const forkTeam = vi.fn(async (_n: string, _d: unknown) => ({ def_id: "d2", name: "blog", version: 2 }));
  const dataLayer: WorkflowDataLayer = {
    listTeams: async () => [{ name: "blog", active_def_id: "d1" }],
    getActiveTeamDef: async () => team,
    getTeamDef: async () => team,
    createTeam: async () => ({ def_id: "d2", name: "blog", version: 2 }),
    forkTeam,
  };
  render(<WorkflowCanvas dataLayer={dataLayer} teamName="blog" mode={mode} />);
  return forkTeam;
}

const menu = () => screen.getByText("Layout").closest("details")!;

describe("WorkflowCanvas — the Layout menu", () => {
  it.each<[string, LayoutPattern, ArrangeOptions?]>([
    ["Line", "line"],
    ["Snake", "snake"],
    ["Top to bottom", "topDown"],
    ["Circle", "circle"],
    ["Triangle", "polygon", { sides: 3 }],
    ["Rectangle", "polygon", { sides: 4 }],
  ])("%s places the states and the variables, to be saved, and closes the menu", async (name, pattern, options) => {
    const forkTeam = open();
    await screen.findByTestId("node-a");
    fireEvent.click(screen.getByText("Layout"));
    expect(menu().open).toBe(true);
    fireEvent.click(screen.getByRole("button", { name }));
    expect(menu().open).toBe(false);
    const save = screen.getByRole("button", { name: "Save new version" }) as HTMLButtonElement;
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(forkTeam).toHaveBeenCalled());
    const saved = forkTeam.mock.calls[0][1] as { layout: { nodes: unknown } };
    expect(saved.layout.nodes).toEqual(arrange(fromDefinition(definition), pattern, options));
  });

  it("lists the arrangements in order", async () => {
    open();
    await screen.findByTestId("node-a");
    expect([...menu().querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Line",
      "Snake",
      "Top to bottom",
      "Circle",
      "Triangle",
      "Rectangle",
    ]);
  });

  it("does not open until there is a team to arrange, and is not offered read-only", async () => {
    open();
    const summary = screen.getByText("Layout").closest("summary")!;
    expect(summary.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(summary);
    expect(menu().open).toBe(false);
    await screen.findByTestId("node-a");
    expect(summary.getAttribute("aria-disabled")).toBe("false");
    cleanup();
    open("readonly");
    await screen.findByTestId("node-a");
    expect(screen.queryByText("Layout")).toBeNull();
  });
});
