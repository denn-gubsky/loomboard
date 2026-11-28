// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceItem } from "../chat";
import { loadPins } from "../state/pinnedApps";
import { usePinnedApps, useReconcilePins } from "./usePinnedApps";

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
  it("reads each live pin's chat once, and carries a close it finds onto the pin", async () => {
    const { result: store } = renderHook(() => usePinnedApps("k"));
    act(() => {
      store.current.pin(page("a"), "c1");
      store.current.pin(page("b"), "c1");
      store.current.pin(page("z", { state: "closed" }), "c9");
    });
    const surfacesOf = vi.fn(async () => [page("a", { state: "closed", closedReason: "released" }), page("b")]);
    const { rerender } = renderHook(() => useReconcilePins("k", store.current.pins, store.current.apply, surfacesOf));
    await waitFor(() => expect(store.current.pins[0]).toMatchObject({ state: "closed", closedReason: "released" }));
    expect(surfacesOf).toHaveBeenCalledTimes(1);
    expect(surfacesOf).toHaveBeenCalledWith("c1");
    rerender();
    expect(surfacesOf).toHaveBeenCalledTimes(1);
  });

  it("keeps a pin as it was when its chat cannot be read", async () => {
    const { result: store } = renderHook(() => usePinnedApps("k"));
    act(() => store.current.pin(page("a"), "c1"));
    const surfacesOf = vi.fn(async () => {
      throw new Error("404");
    });
    renderHook(() => useReconcilePins("k", store.current.pins, store.current.apply, surfacesOf));
    await waitFor(() => expect(surfacesOf).toHaveBeenCalled());
    expect(store.current.pins[0].state).toBe("live");
  });
});
