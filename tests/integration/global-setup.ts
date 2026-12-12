export default async function setup(): Promise<void> {
  await import("../../sample-data/generate-demo-db.mjs");
}
