/**
 * @querypilot/database-adapters
 *
 * Per-dialect connectors. SQLite has full schema-extraction + read-only
 * execution support. PostgreSQL, MySQL, Oracle, and MSSQL adapters are
 * scaffolded for generation-only use (see docs/ARCHITECTURE.md §6). Mongo
 * gets its own dedicated read-only validator since it is not SQL.
 */
export * from "./adapter-interface.js";
export * from "./sqlite-adapter.js";
export * from "./mongodb/readonly-validator.js";

export const PACKAGE_NAME = "@querypilot/database-adapters";
