import { describe, expect, it } from "vitest";
import { en, resolveMessages } from ".";

describe("resolveMessages", () => {
  it("is English when the host names no language", () => {
    expect(resolveMessages(undefined)).toBe(en);
  });

  it("is English for a language the chat does not ship", () => {
    expect(resolveMessages("de-DE")).toBe(en);
  });

  it("picks the pack by the tag's primary language", () => {
    expect(resolveMessages("en-GB")).toBe(en);
  });

  it("puts the host's strings over the pack and keeps the rest of the section", () => {
    const t = resolveMessages("en", { composer: { send: "Go" } });
    expect(t.composer.send).toBe("Go");
    expect(t.composer.stop).toBe(en.composer.stop);
    expect(t.voice).toBe(en.voice);
  });

  it("leaves the shipped pack untouched", () => {
    resolveMessages("en", { composer: { send: "Go" } });
    expect(en.composer.send).toBe("Send");
  });
});
