import { defineConfig } from "vitest/config";

/**
 * Integration tests spin up a real Postgres via the docker-compose test
 * profile (see docs/TEST_PLAN.md). Run separately from unit tests because
 * they require that external dependency and are slower.
 */
export default defineConfig({
  test: {
    name: "integration",
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    server: {
      deps: {
        external: [/^node:/]
      }
    },
    testTimeout: 30000,
    hookTimeout: 30000
  }
});
