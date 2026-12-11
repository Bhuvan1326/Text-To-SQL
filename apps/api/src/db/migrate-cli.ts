/* eslint-disable no-console -- CLI entrypoint: stdout is the interface. */
import { Pool } from "pg";

import { loadEnv } from "../env.js";

import { runMigrations } from "./migrate.js";

const env = loadEnv();
const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });
try {
  const result = await runMigrations(pool);
  console.log(
    `migrations applied: ${result.applied.length > 0 ? result.applied.join(", ") : "none"}`
  );
  console.log(`already applied: ${result.skipped.join(", ") || "none"}`);
} finally {
  await pool.end();
}
