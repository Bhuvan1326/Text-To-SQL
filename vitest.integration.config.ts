import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "integration",
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    globalSetup: ["./tests/integration/global-setup.ts"],
    server: {
      deps: {
        external: [/^node:/]
      }
    },
    testTimeout: 30000,
    hookTimeout: 30000
  }
});
