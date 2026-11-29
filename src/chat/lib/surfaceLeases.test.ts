import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leaseApiOf, SurfaceLeases, type LeaseApi, type LeaseState } from "./surfaceLeases";

function fakeApi(lease?: (id: string, ttl: number) => Promise<{ lease_expires_at: string }>) {
  const api = {
    leaseExposure: vi.fn(
      lease ?? ((_id: string, ttl: number) => Promise.resolve({ lease_expires_at: new Date(Date.now() + ttl * 1000).toISOString() })),
    ),
    releaseExposureLease: vi.fn(() => Promise.resolve()),
  };
  return api satisfies LeaseApi;
}

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-11-29T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("SurfaceLeases", () => {
  it("leases a page once however many hold it, and renews it while held", async () => {
    const leases = new SurfaceLeases({ ttlS: 600, renewEveryMs: 180_000 });
    const api = fakeApi();
    leases.hold("e1", api);
    leases.hold("e1", api);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.leaseExposure).toHaveBeenCalledTimes(1);
    expect(api.leaseExposure).toHaveBeenCalledWith("e1", 600);
    expect(leases.stateOf("e1")).toMatchObject({ status: "held", until: Date.parse("2026-11-29T10:10:00Z") });

    await vi.advanceTimersByTimeAsync(180_000);
    expect(api.leaseExposure).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(api.leaseExposure).toHaveBeenCalledTimes(3);
  });

  it("releases the lease only when the last hold lets go, after the grace", async () => {
    const leases = new SurfaceLeases({ graceMs: 2_000 });
    const api = fakeApi();
    const a = leases.hold("e1", api);
    const b = leases.hold("e1", api);
    await vi.advanceTimersByTimeAsync(0);
    a();
    a(); // a second call of the same release is a no-op
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.releaseExposureLease).not.toHaveBeenCalled();
    b();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(api.releaseExposureLease).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.releaseExposureLease).toHaveBeenCalledWith("e1");
    expect(leases.stateOf("e1")).toBeUndefined();
    // and renewal stopped with it
    await vi.advanceTimersByTimeAsync(600_000);
    expect(api.leaseExposure).toHaveBeenCalledTimes(1);
  });

  it("keeps the lease when a page is held again within the grace (a card moving to the panel)", async () => {
    const leases = new SurfaceLeases({ graceMs: 2_000 });
    const api = fakeApi();
    leases.hold("e1", api)();
    await vi.advanceTimersByTimeAsync(1_000);
    leases.hold("e1", api);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(api.releaseExposureLease).not.toHaveBeenCalled();
    expect(api.leaseExposure).toHaveBeenCalledTimes(1);
  });

  it("stops at a closed page (404), and neither renews nor releases it", async () => {
    const leases = new SurfaceLeases({ graceMs: 10 });
    const api = fakeApi(() => Promise.reject(httpError(404)));
    const seen: LeaseState[] = [];
    const release = leases.hold("e1", api, (s) => seen.push(s));
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.map((s) => s.status)).toEqual(["pending", "gone"]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(api.leaseExposure).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(10);
    expect(api.releaseExposureLease).not.toHaveBeenCalled();
  });

  it("reports a server that keeps no leases as refused (400, 403)", async () => {
    for (const status of [400, 403]) {
      const leases = new SurfaceLeases();
      const api = fakeApi(() => Promise.reject(httpError(status)));
      leases.hold("e1", api);
      await vi.advanceTimersByTimeAsync(0);
      expect(leases.stateOf("e1")?.status).toBe("refused");
      await vi.advanceTimersByTimeAsync(600_000);
      expect(api.leaseExposure).toHaveBeenCalledTimes(1);
    }
  });

  it("retries a transient failure at the next renewal", async () => {
    const leases = new SurfaceLeases({ renewEveryMs: 1_000 });
    let fail = true;
    const api = fakeApi((_id, ttl) =>
      fail ? Promise.reject(new Error("network")) : Promise.resolve({ lease_expires_at: new Date(Date.now() + ttl * 1000).toISOString() }),
    );
    leases.hold("e1", api);
    await vi.advanceTimersByTimeAsync(0);
    expect(leases.stateOf("e1")?.status).toBe("failed");
    fail = false;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(leases.stateOf("e1")?.status).toBe("held");
  });

  it("tells each holder the current state when it joins", async () => {
    const leases = new SurfaceLeases();
    const api = fakeApi();
    leases.hold("e1", api);
    await vi.advanceTimersByTimeAsync(0);
    const seen: LeaseState[] = [];
    leases.hold("e1", api, (s) => seen.push(s));
    expect(seen).toEqual([expect.objectContaining({ status: "held" })]);
  });
});

describe("leaseApiOf", () => {
  it("finds the lease calls on a client that has them, and none on an older one", () => {
    expect(leaseApiOf(fakeApi())).not.toBeNull();
    expect(leaseApiOf({ getTranscript() {} })).toBeNull();
    expect(leaseApiOf(null)).toBeNull();
  });
});
