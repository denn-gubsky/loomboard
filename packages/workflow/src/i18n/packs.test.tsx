// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { en, resolveWorkflowMessages, ru, uk, WorkflowLocaleProvider, type WorkflowMessages } from ".";
import { localizeRegistry, teamHandlerRegistry } from "../inspector/registry";
import { PALETTE } from "../lib/palette";
import { TEAM_TEMPLATES } from "../lib/newTeam";
import type { FieldSpec } from "@loomcycle/def-fields";
import { Palette } from "../Palette";
import { Inspector } from "../inspector/Inspector";

afterEach(cleanup);

// Sections that lay text over data the code keeps in English (the registry,
// the palette, the templates): English leaves them empty, every other
// language fills them, so they are checked against that data instead.
const OVERLAYS = new Set(["fields", "groups", "templates"]);

function render_(pack: WorkflowMessages): string[] {
  const out: string[] = [];
  const walk = (v: unknown, at: string) => {
    if (at === "palette.entries") return;
    if (typeof v === "string") out.push(`${at}=${v}`);
    else if (typeof v === "function") {
      const args = Array.from({ length: v.length }, (_, i) => (i === 0 ? 3 : i === 1 ? true : "x"));
      out.push(`${at}=${String((v as (...a: unknown[]) => unknown)(...args))}`);
    } else if (v && typeof v === "object") for (const [k, c] of Object.entries(v)) walk(c, at ? `${at}.${k}` : k);
  };
  for (const [section, v] of Object.entries(pack)) if (!OVERLAYS.has(section)) walk(v, section);
  return out;
}
const keys = (p: WorkflowMessages) => render_(p).map((l) => l.split("=")[0]).sort();

function fieldPaths(fields: readonly FieldSpec[], prefix = ""): string[] {
  return fields.flatMap((f) => [prefix + f.key, ...fieldPaths((f as FieldSpec & { fields?: FieldSpec[] }).fields ?? [], `${prefix}${f.key}.`)]);
}

describe.each([
  ["ru", ru],
  ["uk", uk],
])("the canvas's %s pack", (_, pack) => {
  it("has the English pack's keys and no others", () => {
    expect(keys(pack)).toEqual(keys(en));
  });

  it("says something for every entry", () => {
    for (const line of render_(pack)) {
      const [, text] = line.split(/=(.*)/s);
      expect(text?.trim(), line).toBeTruthy();
      expect(line).not.toMatch(/undefined|NaN|\[object/);
    }
  });

  it("keeps every {mark} the English template has, for rich()", () => {
    const marks = (s: string) => (s.match(/\{(?!\{)\w+\}(?!\})/g) ?? []).sort();
    const enLines = new Map(render_(en).map((l) => l.split(/=(.*)/s) as [string, string]));
    for (const line of render_(pack)) {
      const [key, text] = line.split(/=(.*)/s);
      expect(marks(text), key).toEqual(marks(enLines.get(key) ?? ""));
    }
  });

  it("names and explains every inspector field and group", () => {
    for (const path of fieldPaths(teamHandlerRegistry.fields)) {
      expect(pack.fields[path]?.label, path).toBeTruthy();
      expect(pack.fields[path]?.hint, path).toBeTruthy();
    }
    for (const g of teamHandlerRegistry.groups) expect(pack.groups[g.name]?.name, g.name).toBeTruthy();
    expect(Object.keys(pack.fields).sort()).toEqual(fieldPaths(teamHandlerRegistry.fields).sort());
  });

  it("names and explains every palette entry and team template", () => {
    for (const e of PALETTE) {
      expect(pack.palette.entries[e.id]?.label, e.id).toBeTruthy();
      expect(pack.palette.entries[e.id]?.hint, e.id).toBeTruthy();
    }
    for (const t of TEAM_TEMPLATES) expect(pack.templates[t.id]?.label, t.id).toBeTruthy();
  });
});

describe("localizeRegistry", () => {
  it("keeps English as it is", () => {
    const reg = localizeRegistry(teamHandlerRegistry, en);
    expect(reg.fields.map((f) => f.label)).toEqual(teamHandlerRegistry.fields.map((f) => f.label));
  });

  it("renames each field's group with its group, so every field still finds one", () => {
    const reg = localizeRegistry(teamHandlerRegistry, ru);
    const groups = new Set(reg.groups.map((g) => g.name));
    for (const f of reg.fields) expect(groups.has(f.group), f.key).toBe(true);
    expect(reg.fields.find((f) => f.key === "agent")?.label).toBe("Агент");
  });
});

describe("the canvas's language", () => {
  it("is picked by the tag's primary language, English otherwise", () => {
    expect(resolveWorkflowMessages("uk-UA")).toBe(uk);
    expect(resolveWorkflowMessages("de")).toBe(en);
    expect(resolveWorkflowMessages(undefined)).toBe(en);
  });

  it("reaches the canvas's components through the provider", () => {
    render(
      <WorkflowLocaleProvider locale="ru">
        <Palette onPlace={() => {}} />
      </WorkflowLocaleProvider>,
    );
    expect(screen.getByRole("complementary", { name: "Палитра узлов" })).toBeTruthy();
    expect(screen.getByText("Стартер")).toBeTruthy();
  });

  it("reaches the inspector's own hint, and the hook editor another package draws", () => {
    render(
      <WorkflowLocaleProvider locale="ru">
        <Inspector node={null} findings={[]} onPatch={() => {}} onRename={() => {}} onWalkHooksChange={() => {}} />
      </WorkflowLocaleProvider>,
    );
    expect(screen.getByText("Выберите узел, чтобы изменить его.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /добавить хук/i })).toBeTruthy();
  });
});
