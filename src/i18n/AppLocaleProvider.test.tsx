// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useT } from "@loomcycle/i18n";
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

// A string of two embedded loomcycle components, read the way they read it.
function ComponentsProbe() {
  const explorer = useT("explorer", { "tree.pathTree": "Path tree" });
  const memory = useT("memory-view", { "tabs.entries": "Entries" });
  const { setLocale } = useAppI18n();
  return (
    <>
      <span data-testid="explorer">{explorer("tree.pathTree")}</span>
      <span data-testid="memory">{memory("tabs.entries")}</span>
      <button onClick={() => setLocale("en")}>en</button>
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

  it("puts the embedded loomcycle components in the app's language, and back", async () => {
    render(
      <AppLocaleProvider initial="uk">
        <ComponentsProbe />
      </AppLocaleProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("explorer").textContent).toBe("Дерево шляхів"));
    expect(screen.getByTestId("memory").textContent).toBe("Записи");
    act(() => screen.getByRole("button").click());
    await waitFor(() => expect(screen.getByTestId("explorer").textContent).toBe("Path tree"));
    expect(screen.getByTestId("memory").textContent).toBe("Entries");
  });
});
