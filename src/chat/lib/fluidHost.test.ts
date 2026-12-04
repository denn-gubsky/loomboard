import { describe, expect, it } from "vitest";
import { contextMessage, MAX_PAGE_HEIGHT, parsePageMessage, readTokens, visibilityMessage } from "./fluidHost";

describe("parsePageMessage", () => {
  it("takes the three page requests", () => {
    expect(parsePageMessage({ fluidHost: 1, type: "size", height: 312.6 })).toEqual({ type: "size", height: 313 });
    expect(parsePageMessage({ fluidHost: 1, type: "title", title: "Who am I?" })).toEqual({ type: "title", title: "Who am I?" });
    expect(parsePageMessage({ fluidHost: 1, type: "attention" })).toEqual({ type: "attention" });
  });

  it("caps a size at the tallest inline height", () => {
    expect(parsePageMessage({ fluidHost: 1, type: "size", height: 1e9 })).toEqual({ type: "size", height: MAX_PAGE_HEIGHT });
  });

  it("makes a title one plain line of bounded length", () => {
    expect(parsePageMessage({ fluidHost: 1, type: "title", title: "  a\nb\u0007c  " })).toEqual({ type: "title", title: "a b c" });
    const long = parsePageMessage({ fluidHost: 1, type: "title", title: "x".repeat(500) });
    expect(long?.type === "title" && long.title.length).toBe(120);
  });

  it("drops anything else: another version, a command, a bad value, not an object", () => {
    for (const data of [
      { fluidHost: 2, type: "size", height: 100 },
      { type: "size", height: 100 },
      { fluidHost: 1, type: "navigate", url: "https://evil.example" },
      { fluidHost: 1, type: "size", height: -5 },
      { fluidHost: 1, type: "size", height: "100" },
      { fluidHost: 1, type: "size", height: Number.NaN },
      { fluidHost: 1, type: "title", title: "   " },
      { fluidHost: 1, type: "title", title: 5 },
      "size",
      null,
      [1],
    ]) {
      expect(parsePageMessage(data)).toBeNull();
    }
  });
});

describe("host messages", () => {
  it("carries the context and the visibility with the protocol version", () => {
    expect(
      contextMessage({ color_scheme: "dark", locale: "uk", width: 600, height: 400, reduced_motion: false }),
    ).toEqual({ fluidHost: 1, type: "context", color_scheme: "dark", locale: "uk", width: 600, height: 400, reduced_motion: false });
    expect(visibilityMessage(false)).toEqual({ fluidHost: 1, type: "visibility", visible: false });
  });
});

describe("readTokens", () => {
  it("reads the chat's CSS variables by token name, leaving out empty ones", () => {
    const vars: Record<string, string> = { "--bg": " #0f1115", "--accent": "#6ea8fe", "--text": "" };
    expect(readTokens((v) => vars[v] ?? "")).toEqual({ bg: "#0f1115", accent: "#6ea8fe" });
  });

  it("gives nothing when no variable is set", () => {
    expect(readTokens(() => "")).toBeUndefined();
  });
});
