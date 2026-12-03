import { describe, expect, it } from "vitest";
import { en, type AppMessages } from "./en";
import { ru } from "./ru";
import { uk } from "./uk";

// Every entry of every pack, called with sample values where it takes some:
// the typecheck proves each pack HAS the keys, this proves each one says
// something — no empty string, no "undefined" leaking from a missed argument.
function render(pack: AppMessages): string[] {
  const out: string[] = [];
  const walk = (v: unknown, at: string) => {
    if (typeof v === "string") out.push(`${at}=${v}`);
    else if (typeof v === "function") {
      const args = Array.from({ length: v.length }, (_, i) => (i === 0 ? 3 : "x"));
      out.push(`${at}=${String((v as (...a: unknown[]) => unknown)(...args))}`);
    } else if (v && typeof v === "object") {
      for (const [k, child] of Object.entries(v)) walk(child, `${at}.${k}`);
    }
  };
  for (const [section, entries] of Object.entries(pack)) walk(entries, section);
  return out;
}

const keys = (p: AppMessages) => render(p).map((l) => l.split("=")[0]).sort();

describe.each([
  ["ru", ru],
  ["uk", uk],
])("the app's %s pack", (_, pack) => {
  it("has the English pack's keys and no others", () => {
    expect(keys(pack)).toEqual(keys(en));
  });

  it("says something for every entry", () => {
    for (const line of render(pack)) {
      const [, text] = line.split(/=(.*)/s);
      expect(text?.trim(), line).toBeTruthy();
      expect(line).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it("keeps every {mark} the English template has, for rich()", () => {
    const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    const enLines = new Map(render(en).map((l) => l.split(/=(.*)/s) as [string, string]));
    for (const line of render(pack)) {
      const [key, text] = line.split(/=(.*)/s);
      expect(marks(text), key).toEqual(marks(enLines.get(key) ?? ""));
    }
  });
});
