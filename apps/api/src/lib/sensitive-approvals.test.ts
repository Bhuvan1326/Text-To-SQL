import type { SchemaTable } from "@querypilot/shared";
import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";

import { InMemoryMetadataStore, type SchemaSnapshotRecord } from "../store/metadata-store.js";

import { AppError, ErrorCode } from "./errors.js";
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

function issueGrant(app: FastifyInstance, overrides = {}) {
  return issueSensitiveApprovalGrant(app, {
    sessionId: "session-1",
    schemaId: "schema-1",
    question: QUESTION,
    columns: [{ table: "employees", column: "salary", type: "NUMERIC", reason: "sensitive" }],
    ...overrides
  });
}

describe("resolveSensitiveColumnApprovals", () => {
  it("returns an empty set when no approvals are supplied", () => {
    const { app } = makeApp();
    const result = resolveSensitiveColumnApprovals(app, {
      sessionId: "session-1",
      schemaId: "schema-1",
      question: QUESTION,
      approvedSensitiveColumns: [],
      snapshot
    });
    expect(result.size).toBe(0);
  });

  it("rejects approvals with no grant", () => {
    const { app } = makeApp();
    expect(() =>
      resolveSensitiveColumnApprovals(app, {
        sessionId: "session-1",
        schemaId: "schema-1",
        question: QUESTION,
        approvedSensitiveColumns: ["employees.salary"],
        snapshot
      })
    ).toThrowError(expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }));
  });

  it("honors a valid grant bound to session+schema+question", () => {
    const { app } = makeApp();
    const grant = issueGrant(app);
    const result = resolveSensitiveColumnApprovals(app, {
      sessionId: "session-1",
      schemaId: "schema-1",
      question: QUESTION,
      approvedSensitiveColumns: ["employees.salary"],
      approvalId: grant.approvalId,
      snapshot
    });
    expect([...result]).toEqual(["employees.salary"]);
  });

  it("rejects reuse across sessions", () => {
    const { app } = makeApp();
    const grant = issueGrant(app);
    expect(() =>
      resolveSensitiveColumnApprovals(app, {
        sessionId: "session-2",
        schemaId: "schema-1",
        question: QUESTION,
        approvedSensitiveColumns: ["employees.salary"],
        approvalId: grant.approvalId,
        snapshot
      })
    ).toThrowError(expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }));
  });

  it("rejects reuse for a different question", () => {
    const { app } = makeApp();
    const grant = issueGrant(app);
    expect(() =>
      resolveSensitiveColumnApprovals(app, {
        sessionId: "session-1",
        schemaId: "schema-1",
        question: "Show the top 10 employees by email.",
        approvedSensitiveColumns: ["employees.salary"],
        approvalId: grant.approvalId,
        snapshot
      })
    ).toThrowError(expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }));
  });

  it("rejects approving a column that is not sensitive", () => {
    const { app } = makeApp();
    const grant = issueGrant(app);
    expect(() =>
      resolveSensitiveColumnApprovals(app, {
        sessionId: "session-1",
        schemaId: "schema-1",
        question: QUESTION,
        approvedSensitiveColumns: ["employees.name"],
        approvalId: grant.approvalId,
        snapshot
      })
    ).toThrowError(expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }));
  });

  it("rejects approving a column outside the grant's offered set", () => {
    const { app } = makeApp();
    const grant = issueGrant(app);
    expect(() =>
      resolveSensitiveColumnApprovals(app, {
        sessionId: "session-1",
        schemaId: "schema-1",
        question: QUESTION,
        approvedSensitiveColumns: ["employees.email"],
        approvalId: grant.approvalId,
        snapshot
      })
    ).toThrowError(expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }));
  });

  it("rejects a nonexistent column", () => {
    const { app } = makeApp();
    const grant = issueGrant(app);
    expect(() =>
      resolveSensitiveColumnApprovals(app, {
        sessionId: "session-1",
        schemaId: "schema-1",
        question: QUESTION,
        approvedSensitiveColumns: ["employees.bonus"],
        approvalId: grant.approvalId,
        snapshot
      })
    ).toThrowError(expect.objectContaining({ code: ErrorCode.VALIDATION_ERROR }));
  });

  it("normalizes casing of approved ids to schema casing", () => {
    const { app } = makeApp();
    const grant = issueGrant(app);
    const result = resolveSensitiveColumnApprovals(app, {
      sessionId: "session-1",
      schemaId: "schema-1",
      question: QUESTION,
      approvedSensitiveColumns: ["EMPLOYEES.SALARY"],
      approvalId: grant.approvalId,
      snapshot
    });
    expect([...result]).toEqual(["employees.salary"]);
  });

  it("expires grants after the TTL", () => {
    const { app, store } = makeApp();
    const grant = issueGrant(app);
    store.saveSensitiveApproval({ ...grant, expiresAt: new Date(Date.now() - 1).toISOString() });
    expect(() =>
      resolveSensitiveColumnApprovals(app, {
        sessionId: "session-1",
        schemaId: "schema-1",
        question: QUESTION,
        approvedSensitiveColumns: ["employees.salary"],
        approvalId: grant.approvalId,
        snapshot
      })
    ).toThrowError(AppError);
  });
});
