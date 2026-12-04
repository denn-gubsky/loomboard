// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoomcycleError, type LoomcycleClient } from "@loomcycle/client";
import { STATUS_POLL_MS, useWorkspaceStatus } from "./useWorkspaceStatus";

const progress = (newest: string) => ({
  name: "_ws/w1/progress",
  message_count: 1,
  max_messages: 1,
  source: "workspace",
  newest_visible_at: newest,
  workspace: { id: "w1", name: "job", state: "open", owner_run_id: "r1", channel: "progress", from: "app" },
});

function client(over: Partial<Record<"listChannels" | "peekWorkspaceChannel", ReturnType<typeof vi.fn>>> = {}) {
  const listChannels = over.listChannels ?? vi.fn(async () => ({ channels: [progress("t1")] }));
  const peekWorkspaceChannel =
    over.peekWorkspaceChannel ??
    vi.fn(async () => ({ workspace_id: "w1", workspace: "job", channel: "progress", messages: [{ id: "m", value: { pct: 40 }, published_at: "" }] }));
  return { c: { listChannels, peekWorkspaceChannel } as unknown as LoomcycleClient, listChannels, peekWorkspaceChannel };
}

// Let the poll's awaited calls settle inside act.
const flush = () => act(async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
});

describe("useWorkspaceStatus", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("makes no call until the conversation has used a workspace", async () => {
    const { c, listChannels } = client();
    renderHook(() => useWorkspaceStatus(c, "r1", false));
    await flush();
    expect(listChannels).not.toHaveBeenCalled();
  });

  it("reads each status channel's latest value, and an unchanged one only once", async () => {
    const { c, listChannels, peekWorkspaceChannel } = client();
    const { result } = renderHook(() => useWorkspaceStatus(c, "r1", true));
    await flush();
    expect(result.current).toMatchObject([{ workspace: "job", channel: "progress", pct: 40 }]);

    await act(async () => vi.advanceTimersByTime(STATUS_POLL_MS));
    await flush();
    expect(listChannels).toHaveBeenCalledTimes(2);
    expect(peekWorkspaceChannel).toHaveBeenCalledTimes(1);
    expect(result.current).toHaveLength(1);
  });

  it("stops polling when the runtime refuses the listing", async () => {
    const listChannels = vi.fn(async () => {
      throw new LoomcycleError("forbidden", { status: 403 });
    });
    const { c } = client({ listChannels });
    renderHook(() => useWorkspaceStatus(c, "r1", true));
    await flush();
    await act(async () => vi.advanceTimersByTime(STATUS_POLL_MS * 3));
    await flush();
    expect(listChannels).toHaveBeenCalledTimes(1);
  });

  it("skips a channel whose workspace went away between the listing and the peek, and still shows the others", async () => {
    const other = { ...progress("t1"), name: "_ws/w2/progress", workspace: { ...progress("t1").workspace, id: "w2", name: "sim" } };
    const listChannels = vi.fn(async () => ({ channels: [progress("t1"), other] }));
    const peekWorkspaceChannel = vi.fn(async (id: string) => {
      if (id === "w1") throw new LoomcycleError("gone", { status: 404 });
      return { workspace_id: id, workspace: "sim", channel: "progress", messages: [{ id: "m", value: "half way", published_at: "" }] };
    });
    const { c } = client({ listChannels, peekWorkspaceChannel });
    const { result } = renderHook(() => useWorkspaceStatus(c, "r1", true));
    await flush();
    expect(result.current).toMatchObject([{ workspace: "sim", text: "half way" }]);
  });
});
