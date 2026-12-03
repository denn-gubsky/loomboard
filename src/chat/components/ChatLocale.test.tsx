// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ChatLocaleProvider } from "../i18n";
import MetricsHud from "./MetricsHud";
import SurfaceCard from "./SurfaceCard";

afterEach(cleanup);

const metrics = { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, contextTokens: 0, maxContextTokens: 0 };

describe("chat components and their language", () => {
  it("speak English outside any provider", () => {
    render(<MetricsHud metrics={metrics} tokensPerSec={0} running={false} servingModel={null} servingProvider={null} />);
    expect(screen.getByTitle("Input tokens (cumulative)")).toBeTruthy();
  });

  it("take the host's strings from the provider", () => {
    render(
      <ChatLocaleProvider messages={{ hud: { input: "Tokens in" } }}>
        <MetricsHud metrics={metrics} tokensPerSec={0} running={false} servingModel={null} servingProvider={null} />
      </ChatLocaleProvider>,
    );
    expect(screen.getByTitle("Tokens in")).toBeTruthy();
    expect(screen.getByTitle("Output tokens (cumulative)")).toBeTruthy();
  });

  it("word a pure lib's text in the provider's language", () => {
    render(
      <ChatLocaleProvider messages={{ surface: { closedIdle: "Idle, so closed." } }}>
        <SurfaceCard surface={{ exposureId: "x1", title: "Board", kind: "page", state: "closed", closedReason: "idle" }} />
      </ChatLocaleProvider>,
    );
    expect(screen.getByText("Idle, so closed.")).toBeTruthy();
  });
});

describe("a chat component in a shipped language", () => {
  it("speaks Ukrainian for uk-UA", () => {
    render(
      <ChatLocaleProvider locale="uk-UA">
        <MetricsHud metrics={metrics} tokensPerSec={0} running={false} servingModel={null} servingProvider={null} />
      </ChatLocaleProvider>,
    );
    expect(screen.getByTitle("Вхідні токени (усього)")).toBeTruthy();
  });

  it("speaks Russian for ru, with the host's string over it", () => {
    render(
      <ChatLocaleProvider locale="ru" messages={{ hud: { output: "Токены ответа" } }}>
        <MetricsHud metrics={metrics} tokensPerSec={0} running={false} servingModel={null} servingProvider={null} />
      </ChatLocaleProvider>,
    );
    expect(screen.getByTitle("Входные токены (всего)")).toBeTruthy();
    expect(screen.getByTitle("Токены ответа")).toBeTruthy();
  });
});
