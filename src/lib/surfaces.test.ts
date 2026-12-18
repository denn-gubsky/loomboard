import { describe, expect, it } from "vitest";
import type { ExposureState } from "@loomcycle/client";
import { keptSurfaces, memberId, renewableStarter, sharedSurfaces } from "./surfaces";

/** A listing row as the server writes it: the fields every row carries, then
 *  the ones the test is about. */
function row(p: Partial<ExposureState> & { exposure_id: string }): ExposureState {
  return { state: "live", title: "", kind: "page", workspace: "", run_id: "", ...p };
}

describe("sharedSurfaces", () => {
  it("lists the live pages shared with the user, with the owner and the user's role", () => {
    const rows: ExposureState[] = [
      row({ exposure_id: "e1", state: "live", title: "Plan", owner: "ann", role: "viewer", agent: "planner", expires_at: "2026-12-17T10:00:00Z" }),
      row({ exposure_id: "e2", state: "live", owner: "bob", role: "participant" }),
    ];
    expect(sharedSurfaces(rows)).toEqual([
      { exposureId: "e1", title: "Plan", owner: "ann", role: "viewer", agent: "planner", expiresAt: "2026-12-17T10:00:00Z" },
      { exposureId: "e2", owner: "bob", role: "participant" },
    ]);
  });

  it("leaves out the user's own pages, from a server that ignored the query, and closed ones", () => {
    const rows: ExposureState[] = [
      row({ exposure_id: "own", state: "live", title: "Mine", workspace: "w", run_id: "r" }),
      row({ exposure_id: "norole", state: "live", owner: "ann" }),
      row({ exposure_id: "owner", state: "live", owner: "ann", role: "owner" as never }), // not a member role
      row({ exposure_id: "closed", state: "closed", owner: "ann", role: "viewer" }),
    ];
    expect(sharedSurfaces(rows)).toEqual([]);
  });
});

describe("keptSurfaces", () => {
  it("lists the user's kept pages, held or parked, with what a member's event does", () => {
    const rows: ExposureState[] = [
      row({ exposure_id: "k1", state: "live", title: "Board", owner_state: "parked", on_event: "start", parked_since: "2026-12-16T09:00:00Z", queued_events: 3 }),
      row({ exposure_id: "k2", state: "live", owner_state: "run", on_event: "queue" }),
    ];
    expect(keptSurfaces(rows)).toEqual([
      { exposureId: "k1", title: "Board", ownerState: "parked", onEvent: "start", parkedSince: "2026-12-16T09:00:00Z", queuedEvents: 3 },
      { exposureId: "k2", ownerState: "run", onEvent: "queue" },
    ]);
  });

  it("carries a start that would not happen now, and drops an ok one", () => {
    const [stale, ok] = keptSurfaces([
      row({ exposure_id: "k1", owner_state: "parked", on_event: "start", starter_state: "stale", starter_reason: "owner_token_gone" }),
      row({ exposure_id: "k2", owner_state: "parked", on_event: "start", starter_state: "ok" }),
    ]);
    expect(stale).toMatchObject({ starterState: "stale", starterReason: "owner_token_gone" });
    expect(ok.starterState).toBeUndefined();
  });

  it("leaves out a row with no owner_state, from a server that ignored the query", () => {
    expect(keptSurfaces([row({ exposure_id: "own", state: "live", title: "Mine" })])).toEqual([]);
  });
});

describe("renewableStarter", () => {
  const kept = { exposureId: "k", ownerState: "parked" as const, onEvent: "start" as const };

  it("offers saving the start again only where a fresh credential mends it", () => {
    expect(renewableStarter({ ...kept, starterState: "stale", starterReason: "no_starter" })).toBe(true);
    expect(renewableStarter({ ...kept, starterState: "stale", starterReason: "owner_token_gone" })).toBe(true);
    expect(renewableStarter({ ...kept, starterState: "stale", starterReason: "owner_inactive" })).toBe(false);
    expect(renewableStarter({ ...kept, starterState: "unknown", starterReason: "unavailable" })).toBe(false);
    expect(renewableStarter(kept)).toBe(false);
  });
});

describe("memberId", () => {
  it("trims a user or group id", () => {
    expect(memberId("  bob ")).toBe("bob");
    expect(memberId("proj-123")).toBe("proj-123");
  });

  it("refuses what cannot name a user or a group", () => {
    for (const bad of ["", "   ", "_person:bob", "*", "a b"]) expect(memberId(bad)).toBeNull();
  });
});
