// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Splitter } from "./Splitter";
import { COLLAPSE_SLACK, dragTo, readPanel, writePanel } from "./lib/panel";

// Ours, not jsdom's: Node 25 and later has a localStorage of its own, which is
// undefined without a file and hides jsdom's.
let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const limits = { min: 240, max: 760 };

describe("a panel's size", () => {
  it("is held within its limits, and closes the panel well under the minimum", () => {
    expect(dragTo(300, limits)).toEqual({ open: true, size: 300 });
    expect(dragTo(2000, limits)).toEqual({ open: true, size: 760 });
    expect(dragTo(230, limits)).toEqual({ open: true, size: 240 });
    expect(dragTo(240 - COLLAPSE_SLACK - 1, limits)).toEqual({ open: false });
  });

  it("is remembered per panel, and an unreadable record is the default", () => {
    expect(readPanel("side")).toEqual({ open: true });
    writePanel("side", { open: false, size: 400 });
    expect(readPanel("side")).toEqual({ open: false, size: 400 });
    expect(readPanel("trace")).toEqual({ open: true });
    localStorage.setItem("loomboard.workflow.panel.side", "{not json");
    expect(readPanel("side")).toEqual({ open: true });
    localStorage.setItem("loomboard.workflow.panel.side", JSON.stringify({ size: "wide", open: "yes" }));
    expect(readPanel("side")).toEqual({ open: true });
  });
});

describe("Splitter", () => {
  function bar(axis: "x" | "y" = "x") {
    const onChange = vi.fn();
    const onReset = vi.fn();
    render(<Splitter axis={axis} label="Resize the side panel" {...limits} size={() => 320} onChange={onChange} onReset={onReset} />);
    return { el: screen.getByRole("separator", { name: "Resize the side panel" }), onChange, onReset };
  }

  it("says what it is and where it stands", () => {
    const { el } = bar();
    expect(el.getAttribute("aria-orientation")).toBe("vertical");
    expect(el.getAttribute("aria-valuenow")).toBe("320");
    expect(el.getAttribute("aria-valuemin")).toBe("240");
    expect(el.getAttribute("aria-valuemax")).toBe("760");
    expect(el.tabIndex).toBe(0);
  });

  it("widens a panel on the right when dragged left, and closes it when dragged far right", () => {
    const { el, onChange } = bar();
    fireEvent.pointerDown(el, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 440, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith({ open: true, size: 380 });
    fireEvent.pointerMove(el, { clientX: 700, pointerId: 1 });
    // Closed, with the size it was given before the drag: none here.
    expect(onChange).toHaveBeenLastCalledWith({ open: false, size: undefined });
    // The drag ended with the panel: a further move does nothing.
    onChange.mockClear();
    fireEvent.pointerMove(el, { clientX: 300, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does nothing on a move that no press began", () => {
    const { el, onChange } = bar();
    fireEvent.pointerMove(el, { clientX: 100, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("moves by the keyboard: arrows by a step, Home and End to the limits, Enter closes", () => {
    const { el, onChange } = bar();
    fireEvent.keyDown(el, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith({ open: true, size: 336 });
    fireEvent.keyDown(el, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith({ open: true, size: 304 });
    fireEvent.keyDown(el, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith({ open: true, size: 240 });
    fireEvent.keyDown(el, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith({ open: true, size: 760 });
    fireEvent.keyDown(el, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith({ open: false });
  });

  it("goes back to the panel's own size on a double click", () => {
    const { el, onReset } = bar();
    fireEvent.doubleClick(el);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("uses the up and down arrows for a panel at the bottom", () => {
    const { el, onChange } = bar("y");
    expect(el.getAttribute("aria-orientation")).toBe("horizontal");
    fireEvent.keyDown(el, { key: "ArrowUp" });
    expect(onChange).toHaveBeenLastCalledWith({ open: true, size: 336 });
  });
});

describe("a drag that closes the panel", () => {
  it("hands back the size the panel had before it", () => {
    const onChange = vi.fn();
    render(<Splitter axis="x" label="Resize" {...limits} size={() => 400} held={400} onChange={onChange} onReset={() => undefined} />);
    const el = screen.getByRole("separator", { name: "Resize" });
    fireEvent.pointerDown(el, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(el, { clientX: 600, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith({ open: true, size: 300 });
    fireEvent.pointerMove(el, { clientX: 900, pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith({ open: false, size: 400 });
  });
});
