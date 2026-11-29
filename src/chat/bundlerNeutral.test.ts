import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// src/chat is published as @loomboard/chat and built by the HOST's bundler.
// A Vite-only import suffix (`?url`, `?raw`, `?worker`, `?inline`) survives into
// dist/ and fails a Next.js (Turbopack) or webpack build: chat 0.11.0 shipped
// `pdf.worker.min.mjs?url` and broke `next build`.
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("published chat source", () => {
  it("has no Vite-only import suffix", () => {
    const dir = fileURLToPath(new URL(".", import.meta.url));
    const files = sources(dir);
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((f) =>
      /from\s+["'][^"']+\?(url|raw|worker|inline)["']|import\(\s*["'][^"']+\?(url|raw|worker|inline)["']/.test(
        readFileSync(f, "utf8"),
      ),
    );
    expect(offenders).toEqual([]);
  });
});
