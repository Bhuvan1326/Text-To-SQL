import type { SchemaTable } from "@text-to-sql/shared";
import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";

import { InMemoryMetadataStore, type SchemaSnapshotRecord } from "../store/metadata-store.js";

import { ErrorCode } from "./errors.js";
import {
  issueSensitiveApprovalGrant,
  resolveSensitiveColumnApprovals
} from "./sensitive-approvals.js";

const testTables: SchemaTable[] = [
  {
    name: "employees",
    columns: [
      { name: "id", type: "INTEGER", nullable: false, primaryKey: true, sensitive: false },
      { name: "name", type: "TEXT", nullable: false, primaryKey: false, sensitive: false },
      { name: "salary", type: "NUMERIC", nullable: true, primaryKey: false, sensitive: true },
      { name: "email", type: "TEXT", nullable: true, primaryKey: false, sensitive: true }
    ],
    foreignKeys: [],
    indexes: [],
    approxRowCount: null,
    isView: false
  }
];

function makeApp() {
  const store = new InMemoryMetadataStore();
  return { store, app: { store } as unknown as FastifyInstance };
}

const snapshot: SchemaSnapshotRecord = {
  schemaId: "schema-1",
  sessionId: "session-1",
  dialect: "sqlite",
  sourceType: "manual",
  tables: testTables,
  sqliteFilePath: null,
  createdAt: new Date().toISOString()
};

const QUESTION = "Show the top 10 employees by salary.";

async function issueGrant(app: FastifyInstance, overrides = {}) {
  return issueSensitiveApprovalGrant(app, {
    sessionId: "session-1",
    schemaId: "schema-1",
    question: QUESTION,
    columns: [{ table: "employees", column: "salary", type: "NUMERIC", reason: "sensitive" }],
    ...overrides
  });
}

function resolveArgs(app: FastifyInstance, overrides: Record<string, unknown> = {}) {
  return resolveSensitiveColumnApprovals(app, {
    sessionId: "session-1",
    schemaId: "schema-1",
    question: QUESTION,
    approvedSensitiveColumns: ["employees.salary"],
    snapshot,
    ...overrides
  });
}

describe("resolveSensitiveColumnApprovals", () => {
  it("returns an empty set when no approvals are supplied", async () => {
    const { app } = makeApp();
    const result = await resolveArgs(app, { approvedSensitiveColumns: [] });
    expect(result.size).toBe(0);
  });

  it("rejects approvals with no grant", async () => {
    const { app } = makeApp();
    await expect(resolveArgs(app)).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR
    });
  });

  it("honors a valid grant bound to session+schema+question", async () => {
    const { app } = makeApp();
    const grant = await issueGrant(app);
    const result = await resolveArgs(app, { approvalId: grant.approvalId });
    expect([...result]).toEqual(["employees.salary"]);
  });

  it("rejects reuse across sessions", async () => {
    const { app } = makeApp();
    const grant = await issueGrant(app);
    await expect(
      resolveArgs(app, { sessionId: "session-2", approvalId: grant.approvalId })
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  });

  it("rejects reuse for a different question", async () => {
    const { app } = makeApp();
    const grant = await issueGrant(app);
    await expect(
      resolveArgs(app, {
        question: "Show the top 10 employees by email.",
        approvalId: grant.approvalId
      })
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  });

  it("rejects approving a column that is not sensitive", async () => {
    const { app } = makeApp();
    const grant = await issueGrant(app);
    await expect(
      resolveArgs(app, {
        approvedSensitiveColumns: ["employees.name"],
        approvalId: grant.approvalId
      })
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  });

  it("rejects approving a column outside the grant's offered set", async () => {
    const { app } = makeApp();
    const grant = await issueGrant(app);
    await expect(
      resolveArgs(app, {
        approvedSensitiveColumns: ["employees.email"],
        approvalId: grant.approvalId
      })
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  });

  it("rejects a nonexistent column", async () => {
    const { app } = makeApp();
    const grant = await issueGrant(app);
    await expect(
      resolveArgs(app, {
        approvedSensitiveColumns: ["employees.bonus"],
        approvalId: grant.approvalId
      })
    ).rejects.toMatchObject({ code: ErrorCode.VALIDATION_ERROR });
  });

  it("normalizes casing of approved ids to schema casing", async () => {
    const { app } = makeApp();
    const grant = await issueGrant(app);
    const result = await resolveArgs(app, {
      approvedSensitiveColumns: ["EMPLOYEES.SALARY"],
      approvalId: grant.approvalId
    });
    expect([...result]).toEqual(["employees.salary"]);
  });

  it("expires grants after the TTL", async () => {
    const { app, store } = makeApp();
    const grant = await issueGrant(app);
    await store.saveSensitiveApproval({
      ...grant,
      expiresAt: new Date(Date.now() - 1).toISOString()
    });
    await expect(resolveArgs(app, { approvalId: grant.approvalId })).rejects.toMatchObject({
      name: "AppError"
    });
  });
});
