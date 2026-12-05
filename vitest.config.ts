import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "unit",
    include: ["packages/**/*.test.ts", "apps/api/src/**/*.test.ts", "apps/web/src/**/*.test.ts"],
    environment: "node",
    server: {
      // node:sqlite is a newer Node built-in that Vite's dependency
      // optimizer doesn't yet recognize automatically; force it (and any
      // other node: import) to be treated as an external Node module
      // rather than something to bundle/resolve from node_modules.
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
