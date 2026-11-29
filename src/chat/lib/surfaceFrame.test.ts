import { describe, expect, it } from "vitest";
import { frameApiOf, frameUrl, frameValidUntil } from "./surfaceFrame";

describe("frameUrl", () => {
  const path = "/v1/workspaces/exposures/e1/~f/cap/";

  it("joins the runtime's address and the frame path, whatever the trailing slash", () => {
    expect(frameUrl("https://lc.example", path)).toBe(`https://lc.example${path}`);
    expect(frameUrl("https://lc.example/", path)).toBe(`https://lc.example${path}`);
    expect(frameUrl("", path)).toBe(path);
  });

  it("refuses a path that would leave the runtime's address", () => {
    expect(frameUrl("", "javascript:alert(1)")).toBeNull();
    expect(frameUrl("", "//evil.example/x")).toBeNull();
    expect(frameUrl("", "https://evil.example/x")).toBeNull();
    expect(frameUrl("", "/\\evil.example")).toBeNull();
  });
});

describe("frameValidUntil", () => {
  it("is the later of the frame's own end and the lease's", () => {
    expect(frameValidUntil(100, 200)).toBe(200);
    expect(frameValidUntil(300, 200)).toBe(300);
    expect(frameValidUntil(100, undefined)).toBe(100);
    expect(frameValidUntil(undefined, 200)).toBe(200);
    expect(frameValidUntil(undefined, undefined)).toBeUndefined();
  });
});

describe("frameApiOf", () => {
  it("finds the frame call on a client that has it, and none on an older one", () => {
    expect(frameApiOf({ exposureFrame: () => Promise.resolve() })).not.toBeNull();
    expect(frameApiOf({})).toBeNull();
  });
});
