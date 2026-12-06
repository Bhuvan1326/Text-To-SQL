import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "unit",
    include: ["packages/**/*.test.ts", "apps/api/src/**/*.test.ts", "apps/web/src/**/*.test.ts"],
    environment: "node",
    server: {
      deps: {
        external: [/^node:/]
      }
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      exclude: ["**/*.d.ts", "**/dist/**", "**/*.config.ts", "apps/sql-engine/**"]
    }
  }
});
