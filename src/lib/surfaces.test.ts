import { describe, expect, it } from "vitest";
import { keptSurfaces, memberId, sharedSurfaces, surfacesApiOf, type ExposureRow } from "./surfaces";

const fn = () => Promise.resolve();

describe("surfacesApiOf", () => {
  const full = {
    listExposures: fn,
    exposureMembers: fn,
    setExposureMembers: fn,
    removeExposureMembers: fn,
    leaveExposure: fn,
    closeExposure: fn,
    updateExposurePersist: fn,
  };

  it("takes a client with every RFC IH call", () => {
    expect(surfacesApiOf(full)).toBe(full);
  });

  it("refuses a client before 1.188, whose listExposures would list the user's own pages", () => {
    expect(surfacesApiOf({ listExposures: fn, getExposure: fn })).toBeNull();
    const { leaveExposure: _gone, ...older } = full;
    expect(surfacesApiOf(older)).toBeNull();
    expect(surfacesApiOf(null)).toBeNull();
  });
});

describe("sharedSurfaces", () => {
  it("lists the live pages shared with the user, with the owner and the user's role", () => {
    const rows: ExposureRow[] = [
      { exposure_id: "e1", state: "live", title: "Plan", owner: "ann", role: "viewer", agent: "planner", expires_at: "2026-12-17T10:00:00Z" },
      { exposure_id: "e2", state: "live", owner: "bob", role: "participant" },
    ];
    expect(sharedSurfaces(rows)).toEqual([
      { exposureId: "e1", title: "Plan", owner: "ann", role: "viewer", agent: "planner", expiresAt: "2026-12-17T10:00:00Z" },
      { exposureId: "e2", owner: "bob", role: "participant" },
    ]);
  });

  it("leaves out the user's own pages, from a server that ignored the query, and closed ones", () => {
    const rows: ExposureRow[] = [
      { exposure_id: "own", state: "live", title: "Mine", workspace: "w", run_id: "r" } as ExposureRow,
      { exposure_id: "norole", state: "live", owner: "ann" },
      { exposure_id: "owner", state: "live", owner: "ann", role: "owner" },
      { exposure_id: "closed", state: "closed", owner: "ann", role: "viewer" },
    ];
    expect(sharedSurfaces(rows)).toEqual([]);
  });
});

describe("keptSurfaces", () => {
  it("lists the user's kept pages, held or parked, with what a member's event does", () => {
    const rows: ExposureRow[] = [
      { exposure_id: "k1", state: "live", title: "Board", owner_state: "parked", on_event: "start", parked_since: "2026-12-16T09:00:00Z", queued_events: 3 },
      { exposure_id: "k2", state: "live", owner_state: "run", on_event: "queue" },
    ];
    expect(keptSurfaces(rows)).toEqual([
      { exposureId: "k1", title: "Board", ownerState: "parked", onEvent: "start", parkedSince: "2026-12-16T09:00:00Z", queuedEvents: 3 },
      { exposureId: "k2", ownerState: "run", onEvent: "queue" },
    ]);
  });

  it("leaves out a row with no owner_state, from a server that ignored the query", () => {
    expect(keptSurfaces([{ exposure_id: "own", state: "live", title: "Mine" }])).toEqual([]);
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
