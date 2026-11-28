import { describe, expect, it } from "vitest";
import { describeSurfaceClosed, describeSurfaceState } from "./surface";

describe("describeSurfaceClosed", () => {
  it("names each reason the runtime sends, and falls back to a plain line", () => {
    expect(describeSurfaceClosed("unexposed")).toBe("The agent closed it.");
    expect(describeSurfaceClosed("released")).toMatch(/workspace was released/);
    expect(describeSurfaceClosed("idle")).toMatch(/without use/);
    expect(describeSurfaceClosed("lost")).toMatch(/worker .* went away/);
    expect(describeSurfaceClosed("something-new")).toBe("It closed.");
    expect(describeSurfaceClosed(undefined)).toBe("It closed.");
  });
});

describe("describeSurfaceState", () => {
  it("says a live page runs but cannot be shown yet, where it would show", () => {
    expect(describeSurfaceState({ state: "live", kind: "page" })).toMatch(/cannot show it here yet/);
    expect(describeSurfaceState({ state: "live", kind: "panel" })).toMatch(/beside the chat/);
  });

  it("gives a closed page's reason", () => {
    expect(describeSurfaceState({ state: "closed", kind: "page", closedReason: "idle" })).toMatch(/without use/);
  });
});
