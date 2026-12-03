import { describe, expect, it } from "vitest";
import { resolveHeader } from "./header";

describe("resolveHeader", () => {
  it("shows every control and no fold when the host says nothing", () => {
    expect(resolveHeader(undefined)).toEqual({
      agent: true,
      config: true,
      model: true,
      metrics: true,
      compact: true,
      collapsible: false,
      defaultCollapsed: false,
    });
  });

  it("renders no bar for false", () => {
    expect(resolveHeader(false)).toBeNull();
  });

  it("keeps the controls the host leaves on and hides the rest", () => {
    const bar = resolveHeader({ agent: false, config: false });
    expect(bar).toMatchObject({ agent: false, config: false, model: true, metrics: true, compact: true });
  });

  it("renders no bar when every control is off, even a collapsible one", () => {
    expect(
      resolveHeader({ agent: false, config: false, model: false, metrics: false, compact: false, collapsible: true }),
    ).toBeNull();
  });

  it("starts collapsed only when the bar is collapsible", () => {
    expect(resolveHeader({ defaultCollapsed: true })?.defaultCollapsed).toBe(false);
    expect(resolveHeader({ collapsible: true, defaultCollapsed: true })?.defaultCollapsed).toBe(true);
  });
});
