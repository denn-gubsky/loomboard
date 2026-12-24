import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// NODE is the default: the pure lib/ tests need no DOM. The render tests opt
// in per file with `// @vitest-environment jsdom`.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
  },
});
