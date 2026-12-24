// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Composer from "./Composer";

afterEach(cleanup);

type Suggestion = { text: string } | null;

function show(first: Suggestion, over: { disabled?: boolean; history?: string[] } = {}) {
  const onSend = vi.fn();
  const ui = (suggestion: Suggestion) => (
    <section className="loomchat">
      <Composer
        suggestion={suggestion}
        placeholder="Message chat…"
        disabled={over.disabled ?? false}
        running={false}
        freeTokens={null}
        history={over.history ?? []}
        onSend={onSend}
        onStop={vi.fn()}
      />
    </section>
  );
  const { rerender } = render(ui(first));
  const input = screen.getByRole("textbox") as HTMLTextAreaElement;
  return { onSend, input, suggest: (s: Suggestion) => rerender(ui(s)) };
}

describe("Composer suggested message (RFC IS)", () => {
  it("shows the suggestion as the empty input's placeholder", () => {
    const { input } = show({ text: "run the tests" });
    expect(input.placeholder).toBe("run the tests");
    expect(input.value).toBe("");
  });

  it.each(["Tab", "ArrowRight"])("takes it with %s and sends it only on Enter", (key) => {
    const { input, onSend } = show({ text: "run the tests" });
    // fireEvent returns false when the key's default (moving focus) is prevented.
    expect(fireEvent.keyDown(input, { key })).toBe(false);
    expect(input.value).toBe("run the tests");
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("run the tests", [], { voice: false });
  });

  it("takes it with the button, for touch", () => {
    const { input, onSend } = show({ text: "run the tests" });
    fireEvent.click(screen.getByRole("button", { name: /run the tests/ }));
    expect(input.value).toBe("run the tests");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends nothing on Enter in the empty input", () => {
    const { input, onSend } = show({ text: "run the tests" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it("leaves Shift+Tab, and Tab with no suggestion, to move focus", () => {
    const { input, suggest } = show({ text: "run the tests" });
    expect(fireEvent.keyDown(input, { key: "Tab", shiftKey: true })).toBe(true);
    suggest(null);
    expect(fireEvent.keyDown(input, { key: "Tab" })).toBe(true);
    expect(input.value).toBe("");
  });

  it("closes it with Escape, without the host's window listener seeing the key", () => {
    const host = vi.fn();
    window.addEventListener("keydown", host);
    try {
      const { input } = show({ text: "run the tests" });
      fireEvent.keyDown(input, { key: "Escape" });
      expect(input.placeholder).toBe("Message chat…");
      expect(host).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: "Escape" }); // nothing left to close: the host's again
      expect(host).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", host);
    }
  });

  it("does not bring it back once typed over, but shows the next one, even with the same words", () => {
    const { input, suggest } = show({ text: "run the tests" });
    fireEvent.change(input, { target: { value: "no" } });
    expect(screen.queryByRole("button", { name: /run the tests/ })).toBeNull();
    fireEvent.change(input, { target: { value: "" } });
    expect(input.placeholder).toBe("Message chat…");
    suggest({ text: "run the tests" });
    expect(input.placeholder).toBe("run the tests");
  });

  it("does not show it while the input is disabled or a file is attached", async () => {
    const { input } = show({ text: "run the tests" }, { disabled: true });
    expect(input.placeholder).toBe("Message chat…");
    cleanup();
    const open = show({ text: "run the tests" });
    const paste = createEvent.paste(open.input, {
      clipboardData: { items: [{ kind: "file", getAsFile: () => new File(["x"], "a.txt", { type: "text/plain" }) }] },
    });
    fireEvent(open.input, paste);
    await screen.findByText("a.txt");
    expect(open.input.placeholder).toBe("Message chat…");
  });
});
