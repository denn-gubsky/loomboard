// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ChannelRow from "./ChannelRow";
import type { ChannelDelivery } from "../lib/channelDelivery";

afterEach(cleanup);

const row = (...deliveries: ChannelDelivery[]) => render(<ChannelRow message={{ role: "channel", deliveries }} />);
const d = (channel: string, preview: string, wake = false): ChannelDelivery => ({ messageId: channel + preview, channel, preview, wake });

describe("ChannelRow", () => {
  it("shows an app's message as plain text, never as markup", () => {
    const { container } = row(d("@job/done", '<img src=x onerror="alert(1)"> **done**', true));
    expect(screen.getByText("App in job · done")).toBeTruthy();
    expect(screen.getByText('<img src=x onerror="alert(1)"> **done**')).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTitle("Woke the agent")).toBeTruthy();
  });

  it("shows a runtime notice as a sentence, and the raw message when expanded", () => {
    row(d("@job/_runtime", '{"notice":"exited","server":"srv-1","exit_code":1,"output_tail":"boom"}'));
    expect(screen.getByText("Server srv-1 stopped (exit code 1).")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText(/"output_tail":"boom"/)).toBeTruthy();
  });

  it("shows what the person did in a FluidUI surface as theirs", () => {
    row(d("@game/events", '{"fluid":1,"kind":"event","rev":3,"node":"answer-yes","name":"choose","value":true}', true));
    expect(screen.getByText("You, in the page · game")).toBeTruthy();
    expect(screen.getByText("choose: true")).toBeTruthy();
  });

  it("falls back to the app's raw message when a surface event's preview was cut", () => {
    const cut = '{"fluid":1,"kind":"event","node":"q","name":"typed","value":"xxxx…';
    row(d("@game/input", cut));
    expect(screen.getByText("App in game · input")).toBeTruthy();
    expect(screen.getByText(cut)).toBeTruthy();
  });
});
