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

  it("says who shared a page and whether this user may act in it, outside the page", () => {
    const { host } = fakeHost({ frames: [framed("f9")] });
    render(<SurfaceFrame host={host} exposureId="f9" agent="planner" sharedBy={{ owner: "ann", role: "viewer" }} />);
    expect(screen.getByText("Shared by ann · view only — made by planner, interactive content, not loomboard")).toBeTruthy();
    cleanup();
    render(<SurfaceFrame host={host} exposureId="f9" sharedBy={{ owner: "ann", role: "participant" }} />);
    expect(screen.getByText(/^Shared by ann · you can act in it — made by the agent/)).toBeTruthy();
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

describe("SurfaceFrame — FluidUI host channel (RFC HM §7)", () => {
  async function mounted(props: Partial<Parameters<typeof SurfaceFrame>[0]> = {}) {
    const { host } = fakeHost({ frames: [framed("f1")] });
    const listen = vi.spyOn(window, "addEventListener");
    const view = render(<SurfaceFrame host={host} exposureId="f1" title="Game" {...props} />);
    const iframe = await waitFor(() => {
      const f = view.container.querySelector("iframe");
      if (!f) throw new Error("no frame yet");
      return f;
    });
    // The frame is in the DOM before the effect that listens to it has run;
    // a message sent in between is lost.
    if (props.fluid) await waitFor(() => expect(listen.mock.calls.some(([type]) => type === "message")).toBe(true));
    listen.mockRestore();
    const win = iframe.contentWindow!;
    const posted = vi.spyOn(win, "postMessage").mockImplementation(() => {});
    return { ...view, iframe, win, posted };
  }
  const fromPage = (source: MessageEventSource | null, data: unknown) =>
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data, source }));
    });

  it("waits for the page's ready, then tells it its context and that it is on screen, and nothing else", async () => {
    const { iframe, win, posted } = await mounted({ fluid: true });
    act(() => {
      fireEvent.load(iframe);
    });
    // A load is not the page listening: nothing goes before its ready.
    expect(posted).not.toHaveBeenCalled();
    await fromPage(win, { fluidHost: 1, type: "ready" });
    const sent = posted.mock.calls.map(([m, target]) => ({ m: m as Record<string, unknown>, target: target as unknown }));
    expect(sent.map((c) => c.m.type)).toEqual(["context", "visibility"]);
    expect(sent[0].m).toMatchObject({ fluidHost: 1, color_scheme: "dark", locale: "en", reduced_motion: false });
    expect(sent[1].m).toEqual({ fluidHost: 1, type: "visibility", visible: true });
    // An opaque-origin frame can only be addressed as "*"; nothing sent carries a credential.
    expect(sent.every((c) => c.target === "*")).toBe(true);
    expect(JSON.stringify(sent)).not.toContain(TOKEN);
  });

  it("sends everything again on a later ready: a reloaded page has heard nothing", async () => {
    const { win, posted } = await mounted({ fluid: true });
    await fromPage(win, { fluidHost: 1, type: "ready" });
    await fromPage(win, { fluidHost: 1, type: "ready" });
    expect(posted.mock.calls.map(([m]) => (m as { type: string }).type)).toEqual(["context", "visibility", "context", "visibility"]);
  });

  it("sends a change only once the page is ready, then sends each change", async () => {
    const { win, posted } = await mounted({ fluid: true });
    const html = document.documentElement;
    try {
      // The page does not listen yet: a theme change now would be lost.
      await act(async () => {
        html.setAttribute("data-theme", "light");
        await Promise.resolve();
      });
      expect(posted).not.toHaveBeenCalled();

      await fromPage(win, { fluidHost: 1, type: "ready" });
      expect((posted.mock.calls[0][0] as { color_scheme: string }).color_scheme).toBe("light");

      await act(async () => {
        html.setAttribute("data-theme", "dark");
        await Promise.resolve();
      });
      const last = posted.mock.calls[posted.mock.calls.length - 1][0] as { type: string; color_scheme: string };
      expect(last).toMatchObject({ type: "context", color_scheme: "dark" });
    } finally {
      html.removeAttribute("data-theme");
    }
  });

  it("takes a ready only from its own page", async () => {
    const { posted } = await mounted({ fluid: true });
    await fromPage(window, { fluidHost: 1, type: "ready" });
    expect(posted).not.toHaveBeenCalled();
  });

  it("sends nothing to a page that is not a FluidUI surface", async () => {
    const { iframe, win, posted } = await mounted();
    act(() => {
      fireEvent.load(iframe);
    });
    await fromPage(win, { fluidHost: 1, type: "ready" });
    expect(posted).not.toHaveBeenCalled();
  });

  it("sizes the inline frame to the height the page asks for, within bounds", async () => {
    const { win, container } = await mounted({ fluid: true });
    await fromPage(win, { fluidHost: 1, type: "size", height: 260 });
    const body = container.querySelector(".surface-frame__body") as HTMLElement;
    expect(body.style.height).toBe("clamp(120px, 260px, 80vh)");
  });

  it("eases into a height the page asks for, and only once it asks", async () => {
    const { win, container } = await mounted({ fluid: true });
    const body = container.querySelector(".surface-frame__body") as HTMLElement;
    expect(body.classList.contains("sized")).toBe(false);
    await fromPage(win, { fluidHost: 1, type: "size", height: 260 });
    expect(body.classList.contains("sized")).toBe(true);
  });

  it("keeps a paused page mounted, dimmed, with a line saying why", async () => {
    const { container, iframe } = await mounted({ fluid: true, paused: true });
    expect(iframe.isConnected).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/^Paused: the worker running its workspace went away/);
    expect(container.querySelector(".surface-frame__body")!.classList.contains("paused")).toBe(true);
  });

  it("shows no pause line for a page that is not paused", async () => {
    const { container } = await mounted({ fluid: true });
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.querySelector(".surface-frame__body")!.classList.contains("paused")).toBe(false);
  });

  it("takes the title and attention from its own page only", async () => {
    const onTitle = vi.fn();
    const onAttention = vi.fn();
    const { win } = await mounted({ fluid: true, onTitle, onAttention });
    await fromPage(window, { fluidHost: 1, type: "title", title: "Sign in to loomboard" });
    await fromPage(null, { fluidHost: 1, type: "attention" });
    expect(onTitle).not.toHaveBeenCalled();
    expect(onAttention).not.toHaveBeenCalled();

    await fromPage(win, { fluidHost: 1, type: "title", title: "Who am I?" });
    await fromPage(win, { fluidHost: 1, type: "attention" });
    expect(onTitle).toHaveBeenCalledWith("Who am I?");
    expect(onAttention).toHaveBeenCalledTimes(1);
  });

  it("ignores a page's request when it is not a FluidUI surface", async () => {
    const onTitle = vi.fn();
    const { win } = await mounted({ onTitle });
    await fromPage(win, { fluidHost: 1, type: "title", title: "Who am I?" });
    expect(onTitle).not.toHaveBeenCalled();
  });
});

