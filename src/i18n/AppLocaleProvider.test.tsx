// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppLocaleProvider, useAppI18n } from ".";

function Probe() {
  const { t, chatT, locale, setLocale } = useAppI18n();
  return (
    <>
      <span data-testid="label">{t.chats.newChat}</span>
      <span data-testid="chat">{chatT.composer.send}</span>
      <button onClick={() => setLocale("uk")}>{locale}</button>
    </>
  );
}

// This environment has no localStorage of its own; the session one stands in.
beforeEach(() => {
  vi.stubGlobal("localStorage", sessionStorage);
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AppLocaleProvider", () => {
  it("speaks the language it starts in, the chat's text included, and marks <html>", () => {
    render(
      <AppLocaleProvider initial="ru">
        <Probe />
      </AppLocaleProvider>,
    );
    expect(screen.getByTestId("label").textContent).toBe("Новый чат");
    expect(screen.getByTestId("chat").textContent).toBe("Отправить");
    expect(document.documentElement.lang).toBe("ru");
  });

  it("switches on a pick and remembers it for the next visit", () => {
    render(
      <AppLocaleProvider initial="en">
        <Probe />
      </AppLocaleProvider>,
    );
    act(() => screen.getByRole("button").click());
    expect(screen.getByTestId("label").textContent).toBe("Новий чат");
    expect(document.documentElement.lang).toBe("uk");
    expect(localStorage.getItem("loomboard.locale")).toBe("uk");
  });

  it("starts from the saved choice", () => {
    localStorage.setItem("loomboard.locale", "uk");
    render(
      <AppLocaleProvider>
        <Probe />
      </AppLocaleProvider>,
    );
    expect(screen.getByRole("button").textContent).toBe("uk");
  });
});
