// Plural forms for a count: English has two (one / other); Russian and
// Ukrainian three (one / few / many). The same helper as @loomboard/chat's,
// kept here because this package depends on no other loomboard package.

export type PluralForms = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;

const rulesCache = new Map<string, Intl.PluralRules>();

/** The form of `forms` the locale uses for `n`, falling back to `other`. */
export function plural(locale: string, n: number, forms: PluralForms): string {
  let r = rulesCache.get(locale);
  if (!r) {
    r = new Intl.PluralRules(locale);
    rulesCache.set(locale, r);
  }
  return forms[r.select(n)] ?? forms.other;
}
