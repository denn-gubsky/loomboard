// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AppPanel from "./AppPanel";
import type { PinnedApp } from "../state/pinnedApps";
import { createLoomcycleClient, type SurfaceHost } from "../chat";

afterEach(cleanup);

const pin = (id: string, extra: Partial<PinnedApp> = {}): PinnedApp => ({
  exposureId: id,
  kind: "page",
  state: "live",
  title: `App ${id}`,
  conversationId: `c-${id}`,
  pinnedAt: 1,
  ...extra,
});

function show(pins: PinnedApp[], over: Partial<Parameters<typeof AppPanel>[0]> = {}) {
  const props = {
    pins,
    host: null,
    onClosed: vi.fn(),
    width: 320,
    collapsed: false,
    onCollapsedChange: vi.fn(),
    chatTitle: (id: string) => (id === "c-gone" ? undefined : `Chat ${id}`),
    onOpenChat: vi.fn(),
    onUnpin: vi.fn(),
    ...over,
  };
  const view = render(<AppPanel {...props} />);
  return { ...props, ...view };
}

describe("AppPanel", () => {
  it("shows one tab per pin, the first selected, with its maker and chat", () => {
    show([pin("a", { agent: "chat/analyst" }), pin("b")]);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["App a", "App b"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/Interactive page by chat\/analyst/).textContent).toContain("in “Chat c-a”");
  });

  it("switches tabs, and opens the chat or unpins the shown app", () => {
    const props = show([pin("a"), pin("b")]);
    fireEvent.click(screen.getByRole("tab", { name: "App b" }));
    expect(screen.getByRole("tab", { name: "App b" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Open the chat" }));
    expect(props.onOpenChat).toHaveBeenCalledWith("c-b");
    fireEvent.click(screen.getByRole("button", { name: "Unpin" }));
    expect(props.onUnpin).toHaveBeenCalledWith("b");
  });

  it("says why a closed app closed, and offers no chat this browser no longer has", () => {
    show([pin("a", { state: "closed", closedReason: "idle", conversationId: "c-gone" })]);
    expect(screen.getByText(/closed after a while without use/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open the chat" })).toBeNull();
  });

  it("offers no way to open the chat that is already on screen", () => {
    show([pin("a")], { currentChatId: "c-a" });
    expect(screen.queryByRole("button", { name: "Open the chat" })).toBeNull();
    expect(screen.getByRole("button", { name: "Unpin" })).toBeTruthy();
  });

  it("folds to a rail with the pin count, and unfolds from it", () => {
    const props = show([pin("a"), pin("b")], { collapsed: true });
    expect(screen.queryByRole("tab")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the app panel (2 pinned)" }));
    expect(props.onCollapsedChange).toHaveBeenCalledWith(false);
  });

  describe("showing pinned pages", () => {
    // Mints a frame per page, and leases it.
    const host = {
      frameBase: "https://lc.example",
      client: {
        exposureFrame: vi.fn(async (id: string) => ({
          frame_path: `/v1/workspaces/exposures/${id}/~f/cap/`,
          expires_at: new Date(Date.now() + 600_000).toISOString(),
        })),
        leaseExposure: vi.fn(async () => ({ lease_expires_at: new Date(Date.now() + 600_000).toISOString() })),
        releaseExposureLease: vi.fn(async () => {}),
      },
    };

    it("keeps every live page's frame mounted across tab switches and folding, so its app keeps its state", async () => {
      const r = show([pin("p1"), pin("p2"), pin("p3", { state: "closed" })], { host });
      const { container, rerender } = r;
      const props = { pins: r.pins, onClosed: r.onClosed, width: r.width, onCollapsedChange: r.onCollapsedChange, chatTitle: r.chatTitle, onOpenChat: r.onOpenChat, onUnpin: r.onUnpin };
      await waitFor(() => expect(container.querySelectorAll("iframe")).toHaveLength(2));
      const [first, second] = Array.from(container.querySelectorAll("iframe"));
      expect(first.getAttribute("src")).toBe("https://lc.example/v1/workspaces/exposures/p1/~f/cap/");
      fireEvent.click(screen.getByRole("tab", { name: "App p2" }));
      rerender(<AppPanel {...props} host={host} collapsed />);
      rerender(<AppPanel {...props} host={host} collapsed={false} />);
      const after = Array.from(container.querySelectorAll("iframe"));
      expect(after[0]).toBe(first);
      expect(after[1]).toBe(second);
      expect(screen.getByRole("tab", { name: "App p2" }).getAttribute("aria-selected")).toBe("true");
    });
  });
});

describe("AppPanel — a FluidUI page asking for attention (RFC HM §7)", () => {
  // A runtime that mints a frame for any page and grants any lease.
  function frameHost(): SurfaceHost {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : (input as Request).url);
      const id = url.pathname.split("/").pop();
      if (url.pathname.startsWith("/v1/workspaces/exposure-frames/")) {
        return json({ frame_path: `/v1/workspaces/exposures/${id}/~f/cap/`, expires_at: new Date(Date.now() + 600_000).toISOString() });
      }
      if (url.pathname.startsWith("/v1/workspaces/exposure-leases/")) {
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        return json({ lease_expires_at: new Date(Date.now() + 600_000).toISOString() });
      }
      return new Response("{}", { status: 404 });
    };
    return { client: createLoomcycleClient({ baseUrl: "https://lc.example", token: "t", fetch: fetchImpl }), frameBase: "https://lc.example" };
  }

  async function panel() {
    const view = show([pin("a", { fluid: true }), pin("b", { fluid: true })], { host: frameHost() });
    const frames = await waitFor(() => {
      const f = view.container.querySelectorAll("iframe");
      if (f.length < 2) throw new Error("frames not ready");
      return f;
    });
    // A frame is in the DOM before the effect that listens to it has run, and
    // a message sent in between is lost. So greet the host as a real page
    // does, with `ready`, until it answers.
    for (const { contentWindow } of Array.from(frames)) {
      const answer = vi.spyOn(contentWindow!, "postMessage").mockImplementation(() => {});
      await waitFor(() => {
        window.dispatchEvent(new MessageEvent("message", { data: { fluidHost: 1, type: "ready" }, source: contentWindow }));
        expect(answer).toHaveBeenCalled();
      });
    }
    const attention = (i: number) =>
      act(() => {
        window.dispatchEvent(new MessageEvent("message", { data: { fluidHost: 1, type: "attention" }, source: frames[i].contentWindow }));
      });
    const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(name) });
    return { attention, tab };
  }

  it("marks the tab of a page that changed while another tab was open, until it is opened", async () => {
    const { attention, tab } = await panel();
    await attention(1);
    expect(tab("App b").className).toContain("attention");
    expect(tab("App b").title).toBe("App b — changed while you were away");

    fireEvent.click(tab("App b"));
    expect(tab("App b").className).not.toContain("attention");
  });

  it("does not mark the tab that is on screen", async () => {
    const { attention, tab } = await panel();
    await attention(0);
    expect(tab("App a").className).not.toContain("attention");
  });
});
