import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * Three workstreams independently hit the same wall: the `@/*` alias exists in
 * tsconfig (so tsc and Next resolve it) but had no runtime counterpart, so any
 * value import through `@/` compiled and then failed under the test runner.
 * They each worked around it with relative imports. This is the fix.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    passWithNoTests: true,
    environment: "node",
  },
});
