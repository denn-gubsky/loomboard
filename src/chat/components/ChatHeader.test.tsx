// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ChatHeader from "./ChatHeader";
import { resolveHeader, type ChatHeaderOptions } from "../lib/header";

afterEach(cleanup);

function Harness({ options }: { options: ChatHeaderOptions }) {
  const bar = resolveHeader(options)!;
  const [collapsed, setCollapsed] = useState(bar.defaultCollapsed);
  return (
    <ChatHeader
      options={bar}
      collapsed={collapsed}
      onCollapsedChange={setCollapsed}
      start={<span>picker</span>}
      end={<span>hud</span>}
    />
  );
}

describe("ChatHeader", () => {
  it("offers no fold control on a bar the host did not make collapsible", () => {
    render(<Harness options={{}} />);
    expect(screen.getByText("picker")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /top bar/ })).toBeNull();
  });

  it("collapses to a strip holding only the control that expands it", () => {
    render(<Harness options={{ collapsible: true }} />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse the top bar" }));
    expect(screen.queryByText("picker")).toBeNull();
    expect(screen.queryByText("hud")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the top bar" }));
    expect(screen.getByText("picker")).toBeTruthy();
    expect(screen.getByText("hud")).toBeTruthy();
  });

  it("starts as a strip when the host asks for it collapsed", () => {
    render(<Harness options={{ collapsible: true, defaultCollapsed: true }} />);
    expect(screen.queryByText("picker")).toBeNull();
    expect(screen.getByRole("button", { name: "Show the top bar" })).toBeTruthy();
  });
});
