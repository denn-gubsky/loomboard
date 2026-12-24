// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSuggestions, setSuggestions, useSuggestions } from "./suggestions";

// This environment has no localStorage of its own; the session one stands in.
beforeEach(() => {
  vi.stubGlobal("localStorage", sessionStorage);
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  setSuggestions(true);
  vi.unstubAllGlobals();
});

describe("suggested messages setting", () => {
  it("is on until turned off, and the choice is what the next load reads", () => {
    expect(loadSuggestions()).toBe(true);
    setSuggestions(false);
    expect(loadSuggestions()).toBe(false);
    setSuggestions(true);
    expect(loadSuggestions()).toBe(true);
  });

  it("reaches every chat that reads it", () => {
    const a = renderHook(() => useSuggestions());
    const b = renderHook(() => useSuggestions());
    act(() => setSuggestions(false));
    expect([a.result.current, b.result.current]).toEqual([false, false]);
  });
});
