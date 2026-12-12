export default async function globalSetup(): Promise<void> {
  await import("../../sample-data/generate-demo-db.mjs");
}
