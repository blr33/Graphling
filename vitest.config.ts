import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 30000,
    include: ["packages/*/test/**/*.test.ts", "apps/app/test/**/*.test.ts", "e2e/**/*.test.ts"],
  },
});
