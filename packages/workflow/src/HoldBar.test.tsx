// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { HoldAskedContext, HoldBar } from "./HoldBar";
import { RunsPanel } from "./inspector/RunsPanel";
import type { WalkRunRow } from "./lib/runs";

afterEach(cleanup);

const row = (over: Partial<WalkRunRow> = {}): WalkRunRow => ({
  runId: "m1",
  agentId: "a1",
  agent: "dev",
  status: "running",
  ts: "2026-12-25T10:00:00Z",
  state: "develop",
  ...over,
});

describe("HoldBar", () => {
  it("shows the same on every bar under one canvas, whichever was clicked", async () => {
    function Two() {
      const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
      const mark = (id: string, on: boolean) => setAsked(on ? new Set([id]) : new Set());
      return (
        <HoldAskedContext.Provider value={{ asked, mark }}>
          <HoldBar row={row()} onHold={async () => undefined} compact />
          <HoldBar row={row()} onHold={async () => undefined} />
        </HoldAskedContext.Provider>
      );
    }
    render(<Two />);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(await screen.findByRole("button", { name: "Do not stop" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Do not stop" }));
    expect(await screen.findByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("cuts the turn off once the member was asked to stop, where the host can", async () => {
    const onStop = vi.fn(async () => undefined);
    render(<HoldBar row={row()} onHold={vi.fn(async () => undefined)} onStop={onStop} />);
    // Not before: a run that was not asked to stop is not one the runtime parks.
    expect(screen.queryByRole("button", { name: "Stop now" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop now" }));
    await waitFor(() => expect(onStop).toHaveBeenCalledWith("m1"));
    // Still "asked": parked is read from the row.
    expect(screen.getByText("Stops at the end of this turn.")).toBeTruthy();
  });

  it("says why a turn could not be cut off, and offers no such button without the host's way", async () => {
    const onStop = vi.fn(async () => Promise.reject(new Error("run is not mid-turn")));
    const { unmount } = render(<HoldBar row={row()} onHold={vi.fn(async () => undefined)} onStop={onStop} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop now" }));
    expect((await screen.findByRole("alert")).textContent).toContain("run is not mid-turn");
    unmount();
    render(<HoldBar row={row()} onHold={vi.fn(async () => undefined)} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    await screen.findByText("Stops at the end of this turn.");
    expect(screen.queryByRole("button", { name: "Stop now" })).toBeNull();
  });

  it("says the same in a word or two on a node's card", async () => {
    const onHold = vi.fn(async () => undefined);
    const { rerender } = render(<HoldBar row={row()} onHold={onHold} compact />);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(onHold).toHaveBeenCalledWith("m1", true));
    expect((await screen.findByText("pausing…")).title).toBe("Stops at the end of this turn.");
    // A button on a card is an icon: its word is its name, and starts its tooltip.
    expect(screen.getByRole("button", { name: "Cancel" }).textContent).toBe("");
    expect(screen.getByRole("button", { name: "Cancel" }).title).toBe("Cancel. The agent finishes as usual.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(onHold).toHaveBeenLastCalledWith("m1", false));
    rerender(<HoldBar row={row({ awaited: "input" })} onHold={onHold} compact />);
    expect(screen.getByText("paused").title).toMatch(/Stopped; the walk waits/);
    expect(screen.getByRole("button", { name: "Let it go" })).toBeTruthy();
  });

  it("asks a running member to stop after its turn, and can take that back before it has stopped", async () => {
    const onHold = vi.fn(async () => undefined);
    render(<HoldBar row={row()} onHold={onHold} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    await waitFor(() => expect(onHold).toHaveBeenCalledWith("m1", true));
    expect(await screen.findByText("Stops at the end of this turn.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Do not stop" }));
    await waitFor(() => expect(onHold).toHaveBeenLastCalledWith("m1", false));
    expect(await screen.findByRole("button", { name: "Stop after this turn" })).toBeTruthy();
  });

  it("says a member is stopped only when its row says so, and lets it go", async () => {
    const onHold = vi.fn(async () => undefined);
    const { rerender } = render(<HoldBar row={row()} onHold={onHold} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    await screen.findByText("Stops at the end of this turn.");
    expect(screen.queryByText(/Stopped; the walk waits/)).toBeNull();
    rerender(<HoldBar row={row({ awaited: "input", ts: "2026-12-25T10:00:05Z" })} onHold={onHold} />);
    expect(screen.getByText(/Stopped; the walk waits/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Let it go" }));
    await waitFor(() => expect(onHold).toHaveBeenLastCalledWith("m1", false));
  });

  it("offers to let go a member found already stopped", () => {
    render(<HoldBar row={row({ awaited: "input" })} onHold={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Let it go" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop after this turn" })).toBeNull();
  });

  it("offers nothing for a finished run or one held for a verdict", () => {
    const { container, rerender } = render(<HoldBar row={row({ status: "completed" })} onHold={vi.fn()} />);
    expect(container.firstChild).toBeNull();
    rerender(<HoldBar row={row({ awaited: "review" })} onHold={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("shows a refusal and leaves the member as it was", async () => {
    const onHold = vi.fn(async () => Promise.reject(new Error("400 a team member cannot be parked")));
    render(<HoldBar row={row()} onHold={onHold} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop after this turn" }));
    expect(await screen.findByText("Not done: 400 a team member cannot be parked")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop after this turn" })).toBeTruthy();
  });
});

describe("RunsPanel: stopping a member", () => {
  it("offers it on the state's own runs, not on their sub-agents, and only when the host can do it", () => {
    const rows = [row()];
    const sub = row({ runId: "s1", agent: "helper", parentRunId: "m1" });
    const { rerender } = render(<RunsPanel rows={rows} childrenOf={(id) => (id === "m1" ? [sub] : [])} holdRun={vi.fn()} />);
    expect(screen.getByTestId("hold-m1")).toBeTruthy();
    expect(screen.queryByTestId("hold-s1")).toBeNull();
    rerender(<RunsPanel rows={rows} childrenOf={() => []} />);
    expect(screen.queryByTestId("hold-m1")).toBeNull();
  });
});
