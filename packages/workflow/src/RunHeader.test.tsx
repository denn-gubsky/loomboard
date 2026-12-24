// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RunHeader } from "./RunHeader";
import { emptyWalk, foldWalk } from "./lib/runs";
import { INITIAL, type SessionState } from "./lib/session";

const T = Date.parse("2026-01-01T00:00:00Z");
const at = (s: number) => new Date(T + s * 1000).toISOString();
const row = (o: Record<string, unknown>) => ({ runId: "r_walk", agentId: "a", agent: "team:desk", status: "running", ts: at(0), startedAt: at(0), ...o }) as never;
const running: SessionState = { ...INITIAL, mode: "run", phase: "running", runId: "r_walk" };

afterEach(cleanup);

describe("RunHeader", () => {
  it("shows only the status while editing", () => {
    render(<RunHeader session={INITIAL} />);
    expect(screen.getByText("Editing")).toBeTruthy();
    expect(screen.queryByTestId("run-elapsed")).toBeNull();
    expect(screen.queryByTestId("run-now")).toBeNull();
    expect(screen.queryByTestId("walk-id")).toBeNull();
  });

  it("says how long a walk has run, where it is, and its id", () => {
    const walk = foldWalk(emptyWalk("r_walk"), [row({}), row({ runId: "m1", agent: "writer", state: "write", parentRunId: "r_walk", startedAt: at(5), ts: at(5) })]);
    render(<RunHeader session={running} walk={walk} active={["write", "check"]} now={T + 125_000} />);
    expect(screen.getByText("Running")).toBeTruthy();
    expect(screen.getByTestId("run-elapsed").textContent).toBe("2 m 05 s");
    expect(screen.getByTestId("run-now").textContent).toBe("now – write, check");
    const id = screen.getByTestId("walk-id");
    expect(id.textContent).toBe("r_walk");
    expect(id.getAttribute("title")).toBe("r_walk");
  });

  it("shows no time before the walk's rows arrive", () => {
    render(<RunHeader session={running} />);
    expect(screen.queryByTestId("run-elapsed")).toBeNull();
    expect(screen.getByTestId("walk-id").textContent).toBe("r_walk");
  });
});
