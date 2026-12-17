// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SurfaceCard from "./SurfaceCard";
import { SurfacePinsContext } from "../hooks/useSurfacePins";
import { SurfaceHostContext } from "../hooks/useSurfaceFrame";
import type { SurfaceItem } from "../lib/eventReducer";

afterEach(cleanup);

describe("SurfaceCard", () => {
  it("names the page, its maker and that it is live", () => {
    render(<SurfaceCard surface={{ exposureId: "e1", kind: "page", state: "live", title: "Sales chart" }} agent="chat/analyst" />);
    expect(screen.getByText("Sales chart")).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("Interactive page by chat/analyst")).toBeTruthy();
  });

  it("shows a closed page with the reason it closed, and an untitled one by a placeholder", () => {
    const { container } = render(
      <SurfaceCard surface={{ exposureId: "e2", kind: "page", state: "closed", closedReason: "unexposed" }} />,
    );
    expect(screen.getByText("Untitled page")).toBeTruthy();
    expect(screen.getByText("Closed")).toBeTruthy();
    expect(screen.getByText("The agent closed it.")).toBeTruthy();
    expect(screen.getByText("Interactive page by the agent")).toBeTruthy();
    expect(container.querySelector(".surface-card.closed")).toBeTruthy();
  });

  it("says a parked persistent page is kept, not live, and why a kept page closed", () => {
    render(<SurfaceCard surface={{ exposureId: "e3", kind: "page", state: "live", parked: true }} />);
    expect(screen.getByText("Kept").getAttribute("title")).toMatch(/agent is away/);
    cleanup();
    render(<SurfaceCard surface={{ exposureId: "e3", kind: "page", state: "closed", closedReason: "expired" }} />);
    expect(screen.getByText("It closed after days without use.")).toBeTruthy();
  });

  describe("pinning", () => {
    const live: SurfaceItem = { exposureId: "e1", kind: "page", state: "live", title: "Chart" };
    const withPins = (surface: SurfaceItem, pinned: string[]) => {
      const toggle = vi.fn();
      render(
        <SurfacePinsContext.Provider value={{ pinned: new Set(pinned), toggle }}>
          <SurfaceCard surface={surface} />
        </SurfacePinsContext.Provider>,
      );
      return toggle;
    };

    it("pins a live page through the host, and unpins a pinned one", () => {
      const toggle = withPins(live, []);
      fireEvent.click(screen.getByRole("button", { name: "Pin" }));
      expect(toggle).toHaveBeenCalledWith(live, true);
      cleanup();
      const again = withPins(live, ["e1"]);
      const unpin = screen.getByRole("button", { name: "Unpin" });
      expect(unpin.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(unpin);
      expect(again).toHaveBeenCalledWith(live, false);
    });

    it("offers no pin for a closed page, but still lets a pinned one be unpinned", () => {
      const closed: SurfaceItem = { ...live, state: "closed", closedReason: "idle" };
      withPins(closed, []);
      expect(screen.queryByRole("button", { name: "Pin" })).toBeNull();
      cleanup();
      withPins(closed, ["e1"]);
      expect(screen.getByRole("button", { name: "Unpin" })).toBeTruthy();
    });

    it("has no pin control when the host keeps no pins", () => {
      render(<SurfaceCard surface={live} />);
      expect(screen.queryByRole("button")).toBeNull();
    });
  });

  describe("showing the page", () => {
    const live: SurfaceItem = { exposureId: "c1", kind: "page", state: "live", title: "Chart" };
    // A client that mints a frame but never answers, enough to see where it goes.
    const frameClient = {
      exposureFrame: vi.fn(() => new Promise(() => {})),
      leaseExposure: vi.fn(() => new Promise(() => {})),
      releaseExposureLease: vi.fn(() => Promise.resolve()),
    };
    const show = (surface: SurfaceItem, client: unknown, pinned: string[] = []) =>
      render(
        <SurfacePinsContext.Provider value={{ pinned: new Set(pinned), toggle: vi.fn() }}>
          <SurfaceHostContext.Provider value={{ client, frameBase: "" }}>
            <SurfaceCard surface={surface} agent="chat/analyst" />
          </SurfaceHostContext.Provider>
        </SurfacePinsContext.Provider>,
      );

    it("opens a live page in a frame where the client can mint one", () => {
      show(live, frameClient);
      expect(screen.getByText("Opening the page…")).toBeTruthy();
      expect(frameClient.exposureFrame).toHaveBeenCalledWith("c1");
    });

    it("leaves a pinned page to the app panel, so the app does not run twice", () => {
      frameClient.exposureFrame.mockClear();
      show(live, frameClient, ["c1"]);
      expect(screen.getByText("It is open in the app panel beside the chat.")).toBeTruthy();
      expect(frameClient.exposureFrame).not.toHaveBeenCalled();
    });

    it("names a live page without showing it when the client predates frames", () => {
      show(live, { getTranscript() {} });
      expect(screen.getByText(/cannot show it here yet/)).toBeTruthy();
    });
  });
});
