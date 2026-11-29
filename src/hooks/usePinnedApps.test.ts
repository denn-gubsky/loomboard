// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceItem } from "../chat";
import { loadPins } from "../state/pinnedApps";
import { usePinLeases, usePinnedApps, useReconcilePins } from "./usePinnedApps";

const page = (id: string, extra: Partial<SurfaceItem> = {}): SurfaceItem => ({
  exposureId: id,
  kind: "page",
  state: "live",
  ...extra,
});

// This jsdom + Node pairing exposes sessionStorage but no localStorage.
beforeEach(() => vi.stubGlobal("localStorage", sessionStorage));
afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("usePinnedApps", () => {
  it("saves each change under its key, and reads another key's list when the key changes", () => {
    const { result, rerender } = renderHook(({ k }) => usePinnedApps(k), { initialProps: { k: "k1" } });
    act(() => result.current.pin(page("a"), "c1", "agent"));
    act(() => result.current.apply(page("a", { state: "closed", closedReason: "idle" })));
    expect(loadPins("k1")).toEqual([expect.objectContaining({ exposureId: "a", state: "closed", closedReason: "idle" })]);
    rerender({ k: "k2" });
    expect(result.current.pins).toEqual([]);
    act(() => result.current.pin(page("b"), "c2"));
    expect(loadPins("k2").map((p) => p.exposureId)).toEqual(["b"]);
    expect(loadPins("k1").map((p) => p.exposureId)).toEqual(["a"]);
    act(() => result.current.unpin("b"));
    expect(loadPins("k2")).toEqual([]);
  });
});

describe("useReconcilePins", () => {
  it("checks the live pins once per list, and carries a close it finds onto the pin", async () => {
    const { result: store } = renderHook(() => usePinnedApps("k"));
    act(() => {
      store.current.pin(page("a"), "c1");
      store.current.pin(page("b"), "c1");
      store.current.pin(page("z", { state: "closed" }), "c9");
    });
    const check = vi.fn(async () => [page("a", { state: "closed", closedReason: "released" }), page("b")]);
    const { rerender } = renderHook(() => useReconcilePins("k", store.current.pins, store.current.apply, check));
    await waitFor(() => expect(store.current.pins[0]).toMatchObject({ state: "closed", closedReason: "released" }));
    expect(check).toHaveBeenCalledTimes(1);
    expect((check.mock.calls[0] as unknown[])[0]).toEqual([
      expect.objectContaining({ exposureId: "a" }),
      expect.objectContaining({ exposureId: "b" }),
    ]);
    rerender();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("keeps the pins as they were when nothing can be read", async () => {
    const { result: store } = renderHook(() => usePinnedApps("k"));
    act(() => store.current.pin(page("a"), "c1"));
    const check = vi.fn(async () => {
      throw new Error("404");
    });
    renderHook(() => useReconcilePins("k", store.current.pins, store.current.apply, check));
    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(store.current.pins[0].state).toBe("live");
  });
});

describe("usePinLeases", () => {
  const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

  function leaseClient(gone: string[] = []) {
    return {
      leaseExposure: vi.fn(async (id: string) => {
        if (gone.includes(id)) throw httpError(404);
        return { lease_expires_at: new Date(Date.now() + 600_000).toISOString() };
      }),
      releaseExposureLease: vi.fn(async () => {}),
      listExposures: vi.fn(async () => []),
      getExposure: vi.fn(async (id: string) => ({ exposure_id: id, state: "closed", closed_reason: "idle" })),
    };
  }

  it("leases every live pin while it is pinned, and lets go when it is unpinned", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const client = leaseClient();
      const { result: store } = renderHook(() => usePinnedApps("k"));
      act(() => {
        store.current.pin(page("l1"), "c1");
        store.current.pin(page("l2"), "c1");
        store.current.pin(page("l3", { state: "closed" }), "c1");
      });
      const { rerender } = renderHook(() => usePinLeases(client, store.current.pins, store.current.apply));
      await waitFor(() => expect(client.leaseExposure).toHaveBeenCalledTimes(2));
      expect(client.leaseExposure.mock.calls.map((c) => c[0]).sort()).toEqual(["l1", "l2"]);
      act(() => store.current.unpin("l1"));
      rerender();
      await act(() => vi.advanceTimersByTimeAsync(3_000));
      expect(client.releaseExposureLease).toHaveBeenCalledWith("l1");
      expect(client.releaseExposureLease).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes a pin whose page the server no longer has, with the reason it gives", async () => {
    const client = leaseClient(["g1"]);
    const { result: store } = renderHook(() => usePinnedApps("k"));
    act(() => store.current.pin(page("g1"), "c1"));
    renderHook(() => usePinLeases(client, store.current.pins, store.current.apply));
    await waitFor(() => expect(store.current.pins[0]).toMatchObject({ state: "closed", closedReason: "idle" }));
    expect(client.getExposure).toHaveBeenCalledWith("g1");
  });
});
