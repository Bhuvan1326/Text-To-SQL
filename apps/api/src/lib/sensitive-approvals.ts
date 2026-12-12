import { randomUUID } from "node:crypto";

import { isSensitiveColumnName } from "@text-to-sql/security";
import type { SensitiveColumnDependency } from "@text-to-sql/shared";
import type { FastifyInstance } from "fastify";

import type { SchemaSnapshotRecord, SensitiveApprovalGrant } from "../store/metadata-store.js";

import { AppError, ErrorCode } from "./errors.js";

export const SENSITIVE_APPROVAL_TTL_MS = 10 * 60 * 1000;

export async function issueSensitiveApprovalGrant(
  app: FastifyInstance,
  args: {
    sessionId: string;
    schemaId: string;
    question: string;
    columns: SensitiveColumnDependency[];
  }
): Promise<SensitiveApprovalGrant> {
  const now = Date.now();
  const grant: SensitiveApprovalGrant = {
    approvalId: randomUUID(),
    sessionId: args.sessionId,
    schemaId: args.schemaId,
    question: args.question,
    columns: args.columns,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SENSITIVE_APPROVAL_TTL_MS).toISOString()
  };
  return app.store.saveSensitiveApproval(grant);
}

export async function resolveSensitiveColumnApprovals(
  app: FastifyInstance,
  args: {
    sessionId: string;
    schemaId: string;
    question: string;
    approvedSensitiveColumns: string[];
    approvalId?: string | undefined;
    snapshot: SchemaSnapshotRecord;
  }
): Promise<Set<string>> {
  const { approvedSensitiveColumns } = args;
  if (approvedSensitiveColumns.length === 0) return new Set();

  const sensitiveLookup = new Map<string, { table: string; column: string; sensitive: boolean }>();
  for (const table of args.snapshot.tables) {
    for (const col of table.columns) {
      const sensitive = col.sensitive || isSensitiveColumnName(col.name);
      sensitiveLookup.set(`${table.name}.${col.name}`.toLowerCase(), {
        table: table.name,
        column: col.name,
        sensitive
      });
    }
  }

  const approvedCanonical: string[] = [];
  for (const entry of approvedSensitiveColumns) {
    const meta = sensitiveLookup.get(entry.toLowerCase());
    if (!meta) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Approved column '${entry}' does not exist in this schema.`
      );
    }
    if (!meta.sensitive) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `'${meta.table}.${meta.column}' is not a sensitive column and cannot be "approved".`
      );
    }
    approvedCanonical.push(`${meta.table}.${meta.column}`);
  }

  if (!args.approvalId) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      "Sensitive column approvals require a prior approval request for this query."
    );
  }
  const grant = await app.store.getSensitiveApproval(args.approvalId);
  const grantValid =
    grant !== null &&
    grant.sessionId === args.sessionId &&
    grant.schemaId === args.schemaId &&
    grant.question === args.question &&
    new Date(grant.expiresAt).getTime() > Date.now();
  if (!grantValid || !grant) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      "The sensitive-column approval does not apply to this query, session, or schema."
    );
  }

  const offered = new Set(grant.columns.map((c) => `${c.table}.${c.column}`.toLowerCase()));
  for (const col of approvedCanonical) {
    if (!offered.has(col.toLowerCase())) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Column '${col}' was not part of the approval request for this query.`
      );
    }
  }

  return new Set(approvedCanonical);
}
