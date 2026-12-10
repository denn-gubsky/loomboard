import { useEffect, useState, type ReactNode } from "react";
import { LoomcycleI18nProvider } from "@loomcycle/i18n";
import type { CatalogBundle } from "@loomcycle/i18n/catalog";
import { loadLoomcycleBundles } from "./loomcycleBundles";
import type { AppLocale } from "../state/locale";

/** Puts the loomcycle components below it in the app's language. They move to
 *  a language only once its bundles have loaded, so a switch never shows a
 *  component half in one language; until then they keep the one before. */
export function LoomcycleLocale({ locale, children }: { locale: AppLocale; children?: ReactNode }) {
  const [rendered, setRendered] = useState<{ locale: AppLocale; catalogs: CatalogBundle[] }>({ locale: "en", catalogs: [] });

  useEffect(() => {
    let live = true;
    loadLoomcycleBundles(locale).then(
      (catalogs) => {
        if (live) setRendered({ locale, catalogs });
      },
      // A chunk that fails to load (offline, a stale deploy) leaves the
      // components in the language they had; the app's own text has switched.
      (err: unknown) => console.warn("loomboard: could not load the", locale, "translations of the loomcycle components", err),
    );
    return () => {
      live = false;
    };
  }, [locale]);

  return (
    <LoomcycleI18nProvider locale={rendered.locale} catalogs={rendered.catalogs}>
      {children}
    </LoomcycleI18nProvider>
  );
}
