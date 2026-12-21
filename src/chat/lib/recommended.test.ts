import { describe, expect, it } from "vitest";
import { recommendedBand } from "./recommended";

describe("recommendedBand", () => {
  const levels = { Yes: 1, Maybe: 0.7, Later: 0.2, Edge: 0.9, Mid: 0.5, No: 0 };

  it("bands a level by the Web UI's edges", () => {
    expect(recommendedBand(levels, "Yes")).toBe("strong");
    expect(recommendedBand(levels, "Edge")).toBe("strong");
    expect(recommendedBand(levels, "Maybe")).toBe("good");
    expect(recommendedBand(levels, "Mid")).toBe("good");
    expect(recommendedBand(levels, "Later")).toBe("slight");
  });

  it("leaves an option unmarked at 0, with no level, or with no map", () => {
    expect(recommendedBand(levels, "No")).toBeUndefined();
    expect(recommendedBand(levels, "Other")).toBeUndefined();
    expect(recommendedBand(undefined, "Yes")).toBeUndefined();
  });

  it("ignores a level that is not a number, and inherited keys", () => {
    expect(recommendedBand({ Yes: "1" }, "Yes")).toBeUndefined();
    expect(recommendedBand({ Yes: Number.NaN }, "Yes")).toBeUndefined();
    expect(recommendedBand({}, "toString")).toBeUndefined();
  });
});
