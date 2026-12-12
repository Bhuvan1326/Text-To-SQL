import { getRemoteAdapter } from "./packages/database-adapters/src/registry.js";
const adapter = getRemoteAdapter("mssql" as never);
const conn = await adapter.connect({
  dialect: "mssql", server: "127.0.0.1", port: 11433, database: "master",
  user: "sa", password: "Str0ng!Passw0rd", encrypt: false, trustServerCertificate: true
} as never);
console.log("conn keys:", Object.keys(conn as object));
const r = await adapter.executeReadOnly(conn, "SELECT TOP 5 name, gpa FROM students", { timeoutMs: 10000, maxRows: 10, maxResultBytes: 1e6 } as never);
console.log(JSON.stringify(r).slice(0, 1500));
process.exit(0);
