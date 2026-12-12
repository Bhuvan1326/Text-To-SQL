import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Pool } from "pg";

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "migrations");

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export async function runMigrations(pool: Pool): Promise<MigrationResult> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];
  const skipped: string[] = [];

  const reg = await pool.query("SELECT to_regclass('public.schema_migrations') AS t");
  let hasTable = (reg.rows[0] as { t: string | null } | undefined)?.t !== null;

  for (const file of files) {
    if (hasTable) {
      const already = await pool.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
      if (already.rows.length > 0) {
        skipped.push(file);
        continue;
      }
    }

    const sql = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      if (!hasTable) {
        hasTable = true;
      }
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      applied.push(file);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
  return { applied, skipped };
}
