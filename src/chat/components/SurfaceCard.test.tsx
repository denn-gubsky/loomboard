// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SurfaceCard from "./SurfaceCard";
import { SurfacePinsContext } from "../hooks/useSurfacePins";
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
});
