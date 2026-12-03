import { describe, expect, it } from "vitest";
import { plural } from "./plural";

describe("plural", () => {
  const files = { one: "файл", few: "файла", many: "файлов", other: "файла" };

  it("takes the one/few/many forms Russian counts with", () => {
    expect([1, 2, 5, 11, 21, 22, 25].map((n) => plural("ru", n, files))).toEqual([
      "файл", "файла", "файлов", "файлов", "файл", "файла", "файлов",
    ]);
  });

  it("takes the one/other forms English counts with", () => {
    const en = { one: "file", other: "files" };
    expect([1, 2, 0].map((n) => plural("en", n, en))).toEqual(["file", "files", "files"]);
  });

  it("falls back to other for a form the message leaves out", () => {
    expect(plural("ru", 5, { other: "x" })).toBe("x");
  });
});
