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

  it("shows a person's event as theirs only when the runtime says the person published it", () => {
    const ev = { fluid: 1, kind: "event", rev: 3, node: "answer-yes", name: "choose", value: true };
    render(
      <ChannelRow
        message={{ role: "channel", deliveries: [{ messageId: "m", channel: "@game/events", preview: JSON.stringify(ev), wake: true, publisherKind: "person", payload: ev }] }}
      />,
    );
    expect(screen.getByText("You, in the page · game")).toBeTruthy();
    expect(screen.getByText("choose: true")).toBeTruthy();
  });

  it("names the control the person used when the event carries its label", () => {
    const ev = { fluid: 1, kind: "event", node: "answer-yes", name: "choose", value: true, label: "Yes" };
    render(
      <ChannelRow message={{ role: "channel", deliveries: [{ messageId: "m", channel: "@game/events", preview: "", wake: true, publisherKind: "person", payload: ev }] }} />,
    );
    expect(screen.getByText("choose: Yes")).toBeTruthy();
  });

  it("shows what the person typed or picked under the control's label", () => {
    const person = (ev: object): ChannelDelivery => ({ messageId: JSON.stringify(ev), channel: "@weather/events", preview: "", wake: true, publisherKind: "person", payload: ev });
    row(
      person({ fluid: 1, kind: "event", node: "add", name: "add_city", value: "Lviv", label: "Add a city" }),
      person({ fluid: 1, kind: "event", node: "units", name: "units", value: "c", label: "Units", value_label: "Celsius" }),
      person({ fluid: 1, kind: "event", node: "red", name: "pick", value: "red", label: "Red" }),
    );
    expect(screen.getByText("Add a city: Lviv")).toBeTruthy();
    expect(screen.getByText("Units: Celsius")).toBeTruthy();
    expect(screen.getByText("pick: Red")).toBeTruthy();
  });

  it("names another person of a shared surface, and an agent acting for one, never as you", () => {
    const ev = { fluid: 1, kind: "event", node: "take", name: "take", value: true, label: "Take this task" };
    const from = (extra: Partial<ChannelDelivery>): ChannelDelivery => ({
      messageId: JSON.stringify(extra),
      channel: "@plan/events",
      preview: "",
      wake: true,
      payload: ev,
      ...extra,
    });
    row(
      from({ publisherKind: "person", publisher: "ann", publisherRole: "owner" }),
      from({ publisherKind: "person", publisher: "bob", publisherRole: "participant" }),
      from({ publisherKind: "agent", publisher: "_agent:run_9", publisherRole: "agent", actingFor: "carol" }),
    );
    expect(screen.getByText("You, in the page · plan")).toBeTruthy();
    expect(screen.getByText("bob, in the page · plan")).toBeTruthy();
    expect(screen.getByText("An agent for carol, in the page · plan")).toBeTruthy();
    expect(screen.queryAllByText(/^You/)).toHaveLength(1);
  });

  it("keeps an event any other publisher sent the app's, never 'You'", () => {
    const ev = { fluid: 1, kind: "event", node: "answer-yes", name: "choose", value: true };
    for (const publisherKind of ["app", "component", "subject", undefined]) {
      cleanup();
      render(
        <ChannelRow
          message={{ role: "channel", deliveries: [{ messageId: "m", channel: "@game/events", preview: JSON.stringify(ev), wake: true, ...(publisherKind && { publisherKind }), payload: ev }] }}
        />,
      );
      expect(screen.getByText("App in game · events")).toBeTruthy();
      expect(screen.queryByText(/^You/)).toBeNull();
    }
  });

  it("shows the whole message when expanded, when the runtime sent it", () => {
    const payload = { ok: true, result: "x".repeat(300) };
    render(
      <ChannelRow
        message={{ role: "channel", deliveries: [{ messageId: "m", channel: "@job/done", preview: JSON.stringify(payload).slice(0, 200) + "…", wake: true, publisherKind: "app", payload }] }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText((_, el) => el?.tagName === "PRE" && (el.textContent ?? "").includes("x".repeat(300)))).toBeTruthy();
  });

  it("reads out a FluidUI page event but keeps it the app's, never the person's", () => {
    // Any program in the workspace can publish this shape, and the event names
    // no publisher (G40): it must not be shown as something the person did.
    row(d("@game/events", '{"fluid":1,"kind":"event","rev":3,"node":"answer-yes","name":"choose","value":true}', true));
    expect(screen.getByText("App in game · events")).toBeTruthy();
    expect(screen.getByText("Page event: choose: true")).toBeTruthy();
    expect(screen.queryByText(/^You/)).toBeNull();
  });

  it("falls back to the app's raw message when a surface event's preview was cut", () => {
    const cut = '{"fluid":1,"kind":"event","node":"q","name":"typed","value":"xxxx…';
    row(d("@game/input", cut));
    expect(screen.getByText("App in game · input")).toBeTruthy();
    expect(screen.getByText(cut)).toBeTruthy();
  });
});
