// The translations of the loomcycle components loomboard embeds (RFC HQ): the
// Library and its def-fields forms, the Documents explorer and its code
// editor, the star map, the Memory console and the Boards views. English is
// built into each package; Ukrainian and Russian ship as `locales/<lang>`
// bundles. One import list per language, so neither reaches the main chunk and
// a reader of one never downloads the other (as loomcycle's own Web UI does).
import type { CatalogBundle } from "@loomcycle/i18n/catalog";
import type { AppLocale } from "../state/locale";

function loadUk(): Promise<CatalogBundle[]> {
  return Promise.all([
    import("@loomcycle/library/locales/uk"),
    import("@loomcycle/def-fields/locales/uk"),
    import("@loomcycle/explorer/locales/uk"),
    import("@loomcycle/code-editor/locales/uk"),
    import("@loomcycle/universe/locales/uk"),
    import("@loomcycle/memory-view/locales/uk"),
    import("@loomcycle/loomboard/locales/uk"),
  ]).then((mods) => mods.map((m) => m.default));
}

function loadRu(): Promise<CatalogBundle[]> {
  return Promise.all([
    import("@loomcycle/library/locales/ru"),
    import("@loomcycle/def-fields/locales/ru"),
    import("@loomcycle/explorer/locales/ru"),
    import("@loomcycle/code-editor/locales/ru"),
    import("@loomcycle/universe/locales/ru"),
    import("@loomcycle/memory-view/locales/ru"),
    import("@loomcycle/loomboard/locales/ru"),
  ]).then((mods) => mods.map((m) => m.default));
}

/** The components' bundles for a language; none for English. */
export function loadLoomcycleBundles(locale: AppLocale): Promise<CatalogBundle[]> {
  if (locale === "uk") return loadUk();
  if (locale === "ru") return loadRu();
  return Promise.resolve([]);
}
