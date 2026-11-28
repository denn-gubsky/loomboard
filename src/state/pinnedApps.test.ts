// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SurfaceItem } from "../chat";
import {
  addPin,
  applySurface,
  describePinDeadline,
  loadPins,
  pinsKey,
  removePin,
  savePins,
  type PinnedApp,
} from "./pinnedApps";

const page = (id: string, extra: Partial<SurfaceItem> = {}): SurfaceItem => ({
  exposureId: id,
  kind: "page",
  state: "live",
  title: `App ${id}`,
  ...extra,
});

// This jsdom + Node pairing exposes sessionStorage but no localStorage.
beforeEach(() => vi.stubGlobal("localStorage", sessionStorage));
afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("pinsKey", () => {
  it("keeps each runtime and principal apart, whatever the trailing slash", () => {
    const a = pinsKey("https://lc.example/", { tenant_id: "t1", subject: "u1" });
    expect(pinsKey("https://lc.example", { tenant_id: "t1", subject: "u1" })).toBe(a);
    expect(pinsKey("https://lc.example", { tenant_id: "t1", subject: "u2" })).not.toBe(a);
    expect(pinsKey("https://other.example", { tenant_id: "t1", subject: "u1" })).not.toBe(a);
  });
});

describe("loadPins / savePins", () => {
  it("round-trips the pins under their key, and isolates principals", () => {
    const k1 = pinsKey("http://x", { tenant_id: "t", subject: "a" });
    const k2 = pinsKey("http://x", { tenant_id: "t", subject: "b" });
    const pins = addPin([], page("e1"), "c1", "chat/analyst", 1);
    savePins(k1, pins);
    expect(loadPins(k1)).toEqual(pins);
    expect(loadPins(k2)).toEqual([]);
  });

  it("drops what is not a pin, and survives junk", () => {
    const k = "k";
    localStorage.setItem(k, JSON.stringify([{ exposureId: "e1", conversationId: "c1", kind: "page", state: "live", pinnedAt: 1 }, { nope: 1 }, null]));
    expect(loadPins(k).map((p) => p.exposureId)).toEqual(["e1"]);
    localStorage.setItem(k, "{not json");
    expect(loadPins(k)).toEqual([]);
  });
});

describe("addPin", () => {
  it("adds new pins last, and refreshes a pinned page in place without moving it", () => {
    let pins = addPin([], page("a"), "c1", "agent", 1);
    pins = addPin(pins, page("b"), "c2", undefined, 2);
    pins = addPin(pins, page("a", { title: "Renamed" }), "c9", "other", 3);
    expect(pins.map((p) => [p.exposureId, p.title, p.conversationId, p.pinnedAt])).toEqual([
      ["a", "Renamed", "c1", 1],
      ["b", "App b", "c2", 2],
    ]);
    expect(pins[1]).not.toHaveProperty("agent");
  });
});

describe("removePin", () => {
  it("removes only the named page", () => {
    const pins = addPin(addPin([], page("a"), "c", undefined, 1), page("b"), "c", undefined, 2);
    expect(removePin(pins, "a").map((p) => p.exposureId)).toEqual(["b"]);
  });
});

describe("applySurface", () => {
  const pinned: PinnedApp[] = addPin([], page("a", { expiresAt: "2026-11-28T15:00:00Z" }), "c", undefined, 1);

  it("marks a pin closed with its reason", () => {
    const next = applySurface(pinned, page("a", { state: "closed", closedReason: "idle" }));
    expect(next[0]).toMatchObject({ state: "closed", closedReason: "idle" });
  });

  it("returns the same list for a page that is not pinned, or when nothing changed", () => {
    expect(applySurface(pinned, page("zzz"))).toBe(pinned);
    expect(applySurface(pinned, page("a", { expiresAt: "2026-11-28T15:00:00Z" }))).toBe(pinned);
  });

  it("never reopens a closed pin", () => {
    const closed = applySurface(pinned, page("a", { state: "closed", closedReason: "released" }));
    const after = applySurface(closed, page("a"));
    expect(after[0]).toMatchObject({ state: "closed", closedReason: "released" });
  });
});

describe("describePinDeadline", () => {
  const at = Date.parse("2026-11-28T15:00:00Z");

  it("names the closing time ahead, and says when it has passed", () => {
    expect(describePinDeadline({ state: "live", expiresAt: "2026-11-28T15:00:00Z" }, at - 60_000)).toMatch(/^Closes at .* unless it is used\.$/);
    expect(describePinDeadline({ state: "live", expiresAt: "2026-11-28T15:00:00Z" }, at + 60_000)).toMatch(/passed at .* may have closed/);
  });

  it("says nothing for a closed pin or a missing deadline", () => {
    expect(describePinDeadline({ state: "closed", expiresAt: "2026-11-28T15:00:00Z" }, at)).toBeNull();
    expect(describePinDeadline({ state: "live" }, at)).toBeNull();
  });
});
