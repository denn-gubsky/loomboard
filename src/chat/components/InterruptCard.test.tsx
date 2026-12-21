// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import InterruptCard from "./InterruptCard";
import type { InterruptionInfo } from "../lib/events";

afterEach(cleanup);

const ask = (extra: Partial<InterruptionInfo> = {}): InterruptionInfo => ({
  interrupt_id: "i1",
  kind: "question",
  question: "Which plan?",
  options: ["A", "B", "C", "D"],
  priority: "normal",
  ...extra,
});

const card = (interrupt: InterruptionInfo) =>
  render(<InterruptCard interrupt={interrupt} onResolve={vi.fn(async () => {})} onCancel={vi.fn()} />);

describe("InterruptCard recommended options (RFC IQ)", () => {
  it("marks each option by its level and says so in words", () => {
    card(ask({ recommended: { A: 1, B: 0.7, C: 0.2 } }));
    const a = screen.getByRole("button", { name: /^A/ });
    expect(a.className).toBe("opt rec-strong");
    expect(a.textContent).toBe("ARecommended");
    expect(a.title).toBe("Recommended by the agent: 1 of 1");
    const b = screen.getByRole("button", { name: /^B/ });
    expect(b.className).toBe("opt rec-good");
    expect(b.textContent).toBe("BAcceptable");
    const c = screen.getByRole("button", { name: "C" });
    expect(c.className).toBe("opt rec-slight");
    expect(c.textContent).toBe("C");
    const d = screen.getByRole("button", { name: "D" });
    expect(d.className).toBe("opt");
    expect(d.title).toBe("");
  });

  it("draws a question with no levels as it always was", () => {
    card(ask());
    for (const o of ["A", "B", "C", "D"]) {
      const b = screen.getByRole("button", { name: o });
      expect(b.className).toBe("opt");
      expect(b.textContent).toBe(o);
    }
  });
});
