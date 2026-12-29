// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatLocaleProvider } from "../i18n";
import type { ChatMessage } from "../lib/eventReducer";
import MessageList from "./MessageList";

// jsdom lays nothing out: the transcript is a 1000px column in a 300px view.
let height = 1000;
const scrollTo = vi.fn();
let resized: () => void = () => undefined;
beforeEach(() => {
  height = 1000;
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(() => height);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  HTMLElement.prototype.scrollTo = scrollTo;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: () => void) {
        resized = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  scrollTo.mockReset();
});

const said = (...texts: string[]): ChatMessage[] => texts.map((text) => ({ role: "user", text }));
const list = (...texts: string[]) => <MessageList messages={said(...texts)} running={false} />;
const button = () => screen.queryByRole("button", { name: "Jump to the latest message" });

function show() {
  const { container, rerender } = render(list("one"));
  const el = container.querySelector(".messages") as HTMLElement;
  const scroll = (top: number) => {
    el.scrollTop = top;
    fireEvent.scroll(el);
  };
  return { el, scroll, rerender };
}

describe("MessageList jump to latest", () => {
  it("shows the button only while the transcript is away from its end", () => {
    const { scroll } = show();
    expect(button()).toBeNull();
    scroll(100);
    expect(button()).toBeTruthy();
    scroll(650); // 50px short of the end still counts as the end
    expect(button()).toBeNull();
  });

  it("scrolls smoothly to the end on a click, and hides on arrival", () => {
    const { scroll } = show();
    scroll(100);
    fireEvent.click(button()!);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: "smooth" });
    scroll(700);
    expect(button()).toBeNull();
  });

  it("keeps the position and the button when a message arrives while scrolled up", () => {
    const { el, scroll, rerender } = show();
    scroll(100);
    height = 1400;
    rerender(list("one", "two"));
    expect(el.scrollTop).toBe(100);
    expect(button()).toBeTruthy();
  });

  it("follows output that arrives during the jump, until the user turns back up", () => {
    const { el, scroll, rerender } = show();
    scroll(100);
    fireEvent.click(button()!);
    scroll(300); // on its way
    height = 1400;
    rerender(list("one", "two"));
    expect(el.scrollTop).toBe(1400);

    scroll(100);
    fireEvent.click(button()!);
    scroll(300);
    scroll(250); // the user's own scroll
    rerender(list("one", "two", "three"));
    expect(el.scrollTop).toBe(250);
  });

  it("shows the button when content grows past the view with no scroll", () => {
    const { el } = show();
    el.scrollTop = 700;
    height = 1600; // an image loaded
    act(() => resized());
    expect(button()).toBeTruthy();
  });

  it("is named in the chat's language", () => {
    const { container } = render(<ChatLocaleProvider locale="ru">{list("one")}</ChatLocaleProvider>);
    const el = container.querySelector(".messages") as HTMLElement;
    el.scrollTop = 0;
    fireEvent.scroll(el);
    expect(screen.getByRole("button", { name: "К последнему сообщению" })).toBeTruthy();
  });
});
