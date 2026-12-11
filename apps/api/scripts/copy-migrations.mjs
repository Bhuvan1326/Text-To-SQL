// Copies SQL migration files into dist/ so the compiled server can find them
// at runtime (tsc only emits .js). Runs as part of `pnpm build`.
import { cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src", "db", "migrations");
const dest = join(root, "dist", "db", "migrations");

if (existsSync(src)) {
  cpSync(src, dest, { recursive: true });
  console.log(`copied migrations -> ${dest}`);
} else {
  console.warn(`migrations dir not found: ${src}`);
}
