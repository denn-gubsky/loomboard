import { describe, expect, it } from "vitest";
import { MIN_NAV_HEIGHT, clampNavHeight } from "./sidebarSplit";

describe("clampNavHeight", () => {
  it("keeps a height between one row and the full menu", () => {
    expect(clampNavHeight(120.4, 300)).toBe(120);
  });

  it("never goes below one menu row", () => {
    expect(clampNavHeight(5, 300)).toBe(MIN_NAV_HEIGHT);
    expect(clampNavHeight(-40, 300)).toBe(MIN_NAV_HEIGHT);
  });

  it("returns to the full height once dragged to it or past it", () => {
    expect(clampNavHeight(300, 300)).toBeNull();
    expect(clampNavHeight(900, 300)).toBeNull();
  });

  it("stays within a menu shorter than one row", () => {
    expect(clampNavHeight(10, 20)).toBe(20);
  });
});
