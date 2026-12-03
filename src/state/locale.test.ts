import { describe, expect, it } from "vitest";
import { parseLocale, pickLocale } from "./locale";

describe("parseLocale", () => {
  it("takes a shipped language by its primary subtag", () => {
    expect(parseLocale("uk-UA")).toBe("uk");
    expect(parseLocale("RU")).toBe("ru");
    expect(parseLocale("en_GB")).toBe("en");
  });

  it("is null for a language the app does not ship, or nothing", () => {
    expect(parseLocale("de-DE")).toBeNull();
    expect(parseLocale("")).toBeNull();
    expect(parseLocale(null)).toBeNull();
  });
});

describe("pickLocale", () => {
  it("keeps the saved choice over the browser's languages", () => {
    expect(pickLocale("en", ["uk-UA", "ru"])).toBe("en");
  });

  it("takes the first of the browser's languages the app ships", () => {
    expect(pickLocale(null, ["de-DE", "uk-UA", "ru"])).toBe("uk");
  });

  it("is English when the browser names none the app ships", () => {
    expect(pickLocale(null, ["de-DE", "fr"])).toBe("en");
    expect(pickLocale(null, [])).toBe("en");
  });
});
