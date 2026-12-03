import { describe, expect, it } from "vitest";
import { en, resolveMessages, ru, uk, type ChatMessages } from ".";

// Every entry of every pack, called with sample values where it takes some:
// the typecheck proves each pack HAS the keys, this proves each one says
// something — no empty string, no "undefined" leaking from a missed argument.
// Entries whose arguments are not a count and strings.
const SAMPLES: Record<string, unknown[]> = {
  "notices.budgetReached": ["user alice", true, { used: 1200, limit: 1000 }],
};

function render(pack: ChatMessages): string[] {
  const out: string[] = [];
  for (const [section, entries] of Object.entries(pack)) {
    for (const [key, v] of Object.entries(entries as Record<string, unknown>)) {
      const at = `${section}.${key}`;
      if (typeof v === "string") out.push(`${at}=${v}`);
      else if (Array.isArray(v)) out.push(`${at}=${v.join("…")}`);
      else if (typeof v === "function") {
        const args = SAMPLES[at] ?? Array.from({ length: v.length }, (_, i) => (i === 0 ? 3 : "x"));
        out.push(`${at}=${String((v as (...a: unknown[]) => unknown)(...args))}`);
      } else if (v && typeof v === "object") {
        for (const [k, s] of Object.entries(v)) out.push(`${at}.${k}=${String(s)}`);
      }
    }
  }
  return out;
}

describe.each([
  ["ru", ru],
  ["uk", uk],
])("the %s pack", (_, pack) => {
  it("has the English pack's keys and no others", () => {
    const keys = (p: ChatMessages) => render(p).map((l) => l.split("=")[0]).sort();
    expect(keys(pack)).toEqual(keys(en));
  });

  it("says something for every entry", () => {
    for (const line of render(pack)) {
      const [, text] = line.split(/=(.*)/s);
      expect(text?.trim(), line).toBeTruthy();
      expect(line).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it("shows a priority it does not know as it came, even a key of Object's prototype", () => {
    // The priority is the agent's text; a lookup that reached the prototype
    // would hand React an object and take the chat down.
    for (const p of ["__proto__", "constructor", "toString", "critical"]) expect(pack.interrupt.priority(p)).toBe(p);
    expect(pack.interrupt.priority("high")).not.toBe("high");
  });

  it("is translated, not English", () => {
    expect(pack.composer.send).not.toBe(en.composer.send);
    expect(pack.voice.noSpeech).not.toBe(en.voice.noSpeech);
  });
});

describe("the shipped languages", () => {
  it("are picked by tag", () => {
    expect(resolveMessages("ru")).toBe(ru);
    expect(resolveMessages("ru-RU")).toBe(ru);
    expect(resolveMessages("uk-UA")).toBe(uk);
  });

  it("count in their own plural forms", () => {
    expect(ru.notices.keepPinsAll(2, 1)).toContain("1 сообщение");
    expect(ru.notices.keepPinsAll(2, 3)).toContain("3 сообщения");
    expect(ru.notices.keepPinsAll(2, 12)).toContain("12 сообщений");
    expect(uk.notices.budgetReached("", true, { used: 10, limit: 2 })).toContain("2 токени");
    expect(uk.notices.budgetReached("", true, { used: 10, limit: 5 })).toContain("5 токенів");
    expect(ru.overrides.inertHead(1)).toMatch(/^Одна настройка/);
    expect(ru.overrides.inertHead(5)).toContain("5 настроек");
  });
});
