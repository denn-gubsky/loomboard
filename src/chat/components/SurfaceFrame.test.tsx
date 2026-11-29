// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SurfaceFrame, { FRAME_SANDBOX } from "./SurfaceFrame";
import { createLoomcycleClient } from "../lib/createClient";
import type { SurfaceHost } from "../hooks/useSurfaceFrame";

afterEach(cleanup);

const TOKEN = "tok-very-secret";
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Seen {
  method: string;
  path: string;
  auth: string | null;
}

/** A client over a fake loomcycle. `frames` answers each mint in turn. */
function fakeHost(opts: {
  frames?: Array<() => Response>;
  lease?: () => Response;
  exposure?: () => Response;
  frameBase?: string;
}) {
  const seen: Seen[] = [];
  let mint = 0;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : (input as Request).url);
    const method = init?.method ?? "GET";
    seen.push({ method, path: url.pathname, auth: new Headers(init?.headers).get("authorization") });
    if (url.pathname.startsWith("/v1/workspaces/exposure-frames/")) {
      const answers = opts.frames ?? [];
      const f = answers[Math.min(mint++, answers.length - 1)];
      return f ? f() : json(404, { error: "not found" });
    }
    if (url.pathname.startsWith("/v1/workspaces/exposure-leases/")) {
      if (method === "DELETE") return new Response(null, { status: 204 });
      return (opts.lease ?? (() => json(200, { lease_expires_at: new Date(Date.now() + 600_000).toISOString() })))();
    }
    if (url.pathname.startsWith("/v1/workspaces/exposures/")) {
      return (opts.exposure ?? (() => json(404, { error: "not found" })))();
    }
    return json(404, {});
  };
  const client = createLoomcycleClient({ baseUrl: "https://lc.example", token: TOKEN, fetch: fetchImpl });
  const host: SurfaceHost = { client, frameBase: opts.frameBase ?? "https://lc.example" };
  return { host, seen };
}

const framed = (id: string, expiresInMs = 600_000) => () =>
  json(200, {
    frame_path: `/v1/workspaces/exposures/${id}/~f/cap-${id}/`,
    expires_at: new Date(Date.now() + expiresInMs).toISOString(),
  });

describe("SurfaceFrame", () => {
  it("loads the minted frame path from the runtime's address, sandboxed, with the bearer nowhere in the frame", async () => {
    const { host, seen } = fakeHost({ frames: [framed("f1")] });
    const { container } = render(<SurfaceFrame host={host} exposureId="f1" title="Chart" agent="chat/analyst" />);
    const iframe = await waitFor(() => {
      const f = container.querySelector("iframe");
      if (!f) throw new Error("no frame yet");
      return f;
    });
    expect(iframe.getAttribute("src")).toBe("https://lc.example/v1/workspaces/exposures/f1/~f/cap-f1/");
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(FRAME_SANDBOX).not.toMatch(/allow-same-origin|allow-popups|allow-top-navigation/);
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(iframe.getAttribute("title")).toBe("Chart");
    expect(container.innerHTML).not.toContain(TOKEN);
    // The mint and the lease went out with the bearer in the header.
    const mint = seen.find((s) => s.path === "/v1/workspaces/exposure-frames/f1");
    const lease = seen.find((s) => s.path === "/v1/workspaces/exposure-leases/f1" && s.method === "POST");
    expect(mint?.auth).toBe(`Bearer ${TOKEN}`);
    expect(lease?.auth).toBe(`Bearer ${TOKEN}`);
    expect(screen.getByText("Made by chat/analyst — interactive content, not loomboard")).toBeTruthy();
  });

  it("loads same-origin when the host reaches loomcycle same-origin", async () => {
    const { host } = fakeHost({ frames: [framed("f2")], frameBase: "" });
    const { container } = render(<SurfaceFrame host={host} exposureId="f2" />);
    await waitFor(() => expect(container.querySelector("iframe")?.getAttribute("src")).toBe("/v1/workspaces/exposures/f2/~f/cap-f2/"));
  });

  it("releases the page's lease once the frame leaves the screen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { host, seen } = fakeHost({ frames: [framed("f3")] });
      const { container, unmount } = render(<SurfaceFrame host={host} exposureId="f3" />);
      await waitFor(() => expect(container.querySelector("iframe")).toBeTruthy());
      unmount();
      expect(seen.some((s) => s.method === "DELETE")).toBe(false);
      await act(() => vi.advanceTimersByTimeAsync(3_000));
      expect(seen.filter((s) => s.method === "DELETE").map((s) => s.path)).toEqual(["/v1/workspaces/exposure-leases/f3"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says why a page is closed when the server no longer has it, and tells the host", async () => {
    const onClosed = vi.fn();
    const { host } = fakeHost({
      frames: [() => json(404, { error: "not found" })],
      lease: () => json(404, { error: "not found" }),
      exposure: () => json(200, { exposure_id: "f4", state: "closed", closed_reason: "idle", title: "", kind: "page", workspace: "w", run_id: "r" }),
    });
    const { container } = render(<SurfaceFrame host={host} exposureId="f4" onClosed={onClosed} />);
    await screen.findByText("It closed after a while without use.");
    expect(container.querySelector("iframe")).toBeNull();
    expect(onClosed).toHaveBeenCalledWith("idle");
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("explains a server that cannot sign frames (503)", async () => {
    const { host } = fakeHost({ frames: [() => json(503, { error: "frame_unavailable", code: "frame_unavailable" })] });
    render(<SurfaceFrame host={host} exposureId="f5" />);
    await screen.findByText(/its operator has to give it a secret key/);
  });

  it("offers a reload once the frame's address runs out with no lease to carry it, and mints afresh", async () => {
    // Leases off (403): the frame lives its own ten minutes, here 50 ms.
    const { host, seen } = fakeHost({
      frames: [framed("f6", 50), framed("f6", 600_000)],
      lease: () => json(403, { error: "leases_off", code: "leases_off" }),
    });
    const { container } = render(<SurfaceFrame host={host} exposureId="f6" />);
    const reload = await screen.findByRole("button", { name: "Reload" });
    fireEvent.click(reload);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reload" })).toBeNull());
    expect(container.querySelector("iframe")).toBeTruthy();
    expect(seen.filter((s) => s.path === "/v1/workspaces/exposure-frames/f6")).toHaveLength(2);
  });

  it("offers a reload for a frame whose address is already out of date when it arrives (a clock ahead of the server's)", async () => {
    const { host } = fakeHost({
      frames: [framed("f8", -60_000)],
      lease: () => json(403, { error: "leases_off", code: "leases_off" }),
    });
    render(<SurfaceFrame host={host} exposureId="f8" />);
    await screen.findByRole("button", { name: "Reload" });
  });

  it("shows the page full size and back without reloading the frame", async () => {
    const { host } = fakeHost({ frames: [framed("f7")] });
    const { container } = render(<SurfaceFrame host={host} exposureId="f7" />);
    await waitFor(() => expect(container.querySelector("iframe")).toBeTruthy());
    const before = container.querySelector("iframe");
    fireEvent.click(screen.getByRole("button", { name: "Full size" }));
    expect(container.querySelector(".surface-frame.full")).toBeTruthy();
    expect(container.querySelector("iframe")).toBe(before);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(container.querySelector(".surface-frame.full")).toBeNull();
    expect(container.querySelector("iframe")).toBe(before);
  });
});
