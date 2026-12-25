import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// @loomcycle/client is an OPTIONAL peer: a host that binds WorkflowDataLayer
// itself (loomcycle's console) does not install it. One import of it, or of
// this folder, from the canvas would break that host's build.
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the canvas entry", () => {
  it("imports neither @loomcycle/client nor the binding to it", () => {
    const src = fileURLToPath(new URL("..", import.meta.url));
    const files = sources(src).filter((f) => !f.includes(`${sep}loomcycle${sep}`));
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((f) =>
      /(from|import)\s*\(?\s*["'](@loomcycle\/client|\.{1,2}\/(.*\/)?loomcycle(\/.*)?)["']/.test(readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
