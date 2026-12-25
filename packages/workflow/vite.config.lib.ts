import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// Library build for the published @loomboard/workflow package. Emits ESM + CJS
// to dist/; declarations come from `tsc -p tsconfig.lib.json` and styles.css is
// copied in — see the build:lib script. Everything imported by bare specifier
// (react, react-dom, @xyflow/react) is externalized so it isn't duplicated into
// the consumer's bundle; only our own relative source is bundled.
//
// Two entries, built TOGETHER so that what both use is one shared chunk: the
// canvas tells a stale verdict by `instanceof StaleReviewError`, which a second
// copy of the class in ./loomcycle would fail.
export default defineConfig({
  plugins: [react()],
  build: {
    lib: {
      entry: {
        index: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
        "loomcycle/index": fileURLToPath(new URL("./src/loomcycle/index.ts", import.meta.url)),
      },
      formats: ["es", "cjs"],
      fileName: (format, name) => `${name}.${format === "es" ? "js" : "cjs"}`,
    },
    outDir: "dist",
    sourcemap: true,
    emptyOutDir: true,
    rollupOptions: {
      external: (id) => !id.startsWith(".") && !id.startsWith("/"),
    },
  },
});
