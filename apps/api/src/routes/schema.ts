import { randomUUID } from "node:crypto";
import path from "node:path";

import { SqliteAdapter } from "@text-to-sql/database-adapters";
import {
  detectSensitiveColumns,
  sanitizeDisplayFilename,
  validateUpload
} from "@text-to-sql/security";
import { parseSchemaRequestSchema, type SchemaTable } from "@text-to-sql/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";

import { AppError, ErrorCode } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireActiveSession } from "../lib/session-guard.js";
import {
  buildSqliteFromTabularData,
  parseCsv,
  parseJsonRecords,
  TabularImportError
} from "../lib/tabular-import.js";
import type { SchemaSnapshotRecord } from "../store/metadata-store.js";

const sqliteAdapter = new SqliteAdapter();

const schemaRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/schema/parse", async (request, reply) => {
    const parsed = parseSchemaRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "Invalid schema parse request.",
        parsed.error.flatten()
      );
    }
    const { sessionId, dialect, input } = parsed.data;

    await requireActiveSession(app, sessionId, request);

    let tables: SchemaTable[];
    let warnings: string[] = [];

    if (input.type === "ddl_text") {
      const result = await app.sqlEngine.parseDdl(input.content, dialect);
      warnings = result.warnings;
      if (result.tables.length === 0) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "No CREATE TABLE statements were found in the provided text.",
          { warnings: result.warnings }
        );
      }
      tables = result.tables.map((t) => {
        const sensitiveNames = new Set(detectSensitiveColumns(t.columns.map((c) => c.name)));
        return {
          name: t.name,
          columns: t.columns.map((c) => ({
            name: c.name,
            type: c.type,
            nullable: c.nullable,
            primaryKey: c.primary_key,
            sensitive: sensitiveNames.has(c.name)
          })),
          foreignKeys: t.foreign_keys.map((fk) => ({
            column: fk.column,
            referencesTable: fk.references_table,
            referencesColumn: fk.references_column
          })),
          indexes: [],
          approxRowCount: null,
          isView: false
        };
      });
    } else {
      tables = input.tables.map((t) => {
        const sensitiveNames = new Set(detectSensitiveColumns(t.columns.map((c) => c.name)));
        return {
          name: t.name,
          columns: t.columns.map((c) => ({
            name: c.name,
            type: c.type,
            nullable: c.nullable,
            primaryKey: c.primaryKey,
            sensitive: sensitiveNames.has(c.name)
          })),
          foreignKeys: t.foreignKeys,
          indexes: [],
          approxRowCount: null,
          isView: false
        };
      });
    }

    const snapshot: SchemaSnapshotRecord = {
      schemaId: randomUUID(),
      sessionId,
      dialect,
      sourceType: input.type,
      tables,
      sqliteFilePath: null,
      createdAt: new Date().toISOString()
    };
    await app.store.saveSchemaSnapshot(snapshot);
    await app.store.updateSession(sessionId, { schemaId: snapshot.schemaId, dialect });

    reply.send(ok(request.requestId, toSchemaView(snapshot, warnings)));
  });

  app.post(
    "/api/schema/upload",
    {
      config: {
        rateLimit: {
          max: app.config.RATE_LIMIT_UPLOAD_PER_MINUTE,
          timeWindow: "1 minute"
        }
      }
    },
    async (request, reply) => {
      const file = await request.file();
      if (!file) {
        throw new AppError(ErrorCode.INVALID_FILE, "No file was uploaded.");
      }

      const sessionIdField = file.fields.sessionId;
      const sessionId =
        sessionIdField && "value" in sessionIdField && typeof sessionIdField.value === "string"
          ? sessionIdField.value
          : null;

      if (!sessionId) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Missing required 'sessionId' field in the upload."
        );
      }
      await requireActiveSession(app, sessionId, request);

      const buffer = await file.toBuffer();
      const displayName = sanitizeDisplayFilename(file.filename);

      const validation = validateUpload(buffer, {
        maxSizeBytes: app.config.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024,
        allowedKinds: ["sqlite", "csv", "json"]
      });
      if (!validation.ok) {
        throw new AppError(
          ErrorCode.INVALID_FILE,
          validation.reason ?? "The uploaded file is not a supported type.",
          { displayName }
        );
      }

      if (validation.kind === "sqlite") {
        const filePath = await app.workspace.writeFile(sessionId, buffer, "sqlite");

        let tables: SchemaTable[];
        try {
          tables = await sqliteAdapter.extractSchema(filePath);
        } catch (err) {
          throw new AppError(
            ErrorCode.CORRUPT_DATABASE,
            "The uploaded SQLite file could not be read.",
            {
              cause: err instanceof Error ? err.message : String(err)
            }
          );
        }

        if (tables.length === 0) {
          throw new AppError(
            ErrorCode.CORRUPT_DATABASE,
            "The uploaded database contains no tables."
          );
        }

        const snapshot: SchemaSnapshotRecord = {
          schemaId: randomUUID(),
          sessionId,
          dialect: "sqlite",
          sourceType: "sqlite_upload",
          tables,
          sqliteFilePath: filePath,
          createdAt: new Date().toISOString()
        };
        await app.store.saveSchemaSnapshot(snapshot);
        await app.store.updateSession(sessionId, {
          schemaId: snapshot.schemaId,
          dialect: "sqlite",
          executionAllowed: true,
          workspaceDir: path.dirname(filePath)
        });

        reply.send(
          ok(request.requestId, {
            ...toSchemaView(snapshot, []),
            displayName,
            requiresApproval: false
          })
        );
        return;
      }

      const text = buffer.toString("utf-8");
      let parsedData;
      try {
        parsedData = validation.kind === "csv" ? parseCsv(text) : parseJsonRecords(text);
      } catch (err) {
        if (err instanceof TabularImportError) {
          throw new AppError(ErrorCode.INVALID_FILE, err.message, { displayName });
        }
        throw err;
      }

      const filePath = await app.workspace.allocateFilePath(sessionId, "sqlite");
      let importInfo;
      try {
        importInfo = buildSqliteFromTabularData(
          filePath,
          displayName,
          parsedData,
          app.config.UPLOAD_MAX_ROWS
        );
      } catch (err) {
        if (err instanceof TabularImportError) {
          throw new AppError(ErrorCode.INVALID_FILE, err.message, { displayName });
        }
        throw err;
      }

      let tables: SchemaTable[];
      try {
        tables = await sqliteAdapter.extractSchema(filePath);
      } catch (err) {
        throw new AppError(
          ErrorCode.CORRUPT_DATABASE,
          "The imported data could not be read back.",
          {
            cause: err instanceof Error ? err.message : String(err)
          }
        );
      }

      const warnings: string[] = [];
      if (importInfo.truncated) {
        warnings.push(
          `The file had more rows than the ${app.config.UPLOAD_MAX_ROWS}-row import limit; only the first ${importInfo.rowCount} rows were imported.`
        );
      }

      const snapshot: SchemaSnapshotRecord = {
        schemaId: randomUUID(),
        sessionId,
        dialect: "sqlite",
        sourceType: validation.kind === "csv" ? "csv_import" : "json_import",
        tables,
        sqliteFilePath: filePath,
        createdAt: new Date().toISOString()
      };
      await app.store.savePendingSchema(snapshot);

      reply.send(
        ok(request.requestId, {
          ...toSchemaView(snapshot, warnings),
          displayName,
          requiresApproval: true
        })
      );
    }
  );

  const approveBodySchema = z.object({ sessionId: z.string().uuid() });

  app.post<{ Params: { schemaId: string } }>(
    "/api/schema/:schemaId/approve",
    async (request, reply) => {
      const parsedBody = approveBodySchema.safeParse(request.body);
      if (!parsedBody.success) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "A sessionId is required to approve a schema."
        );
      }
      const { sessionId } = parsedBody.data;
      await requireActiveSession(app, sessionId, request);

      const pending = await app.store.getPendingSchema(request.params.schemaId);
      if (!pending || pending.sessionId !== sessionId) {
        throw new AppError(
          ErrorCode.SCHEMA_NOT_FOUND,
          "No pending import found for that schema ID."
        );
      }

      const approved = await app.store.approvePendingSchema(request.params.schemaId);
      if (!approved) {
        throw new AppError(
          ErrorCode.SCHEMA_NOT_FOUND,
          "No pending import found for that schema ID."
        );
      }

      await app.store.updateSession(sessionId, {
        schemaId: approved.schemaId,
        dialect: approved.dialect,
        executionAllowed: true,
        workspaceDir: approved.sqliteFilePath ? path.dirname(approved.sqliteFilePath) : null
      });

      reply.send(ok(request.requestId, toSchemaView(approved, [])));
    }
  );

  app.get<{ Params: { sessionId: string } }>("/api/schema/:sessionId", async (request, reply) => {
    await requireActiveSession(app, request.params.sessionId, request);

    const snapshot = await app.store.getLatestSchemaForSession(request.params.sessionId);
    if (!snapshot)
      throw new AppError(
        ErrorCode.SCHEMA_NOT_FOUND,
        "No schema has been provided for this session."
      );

    reply.send(ok(request.requestId, toSchemaView(snapshot, [])));
  });
};

function toSchemaView(snapshot: SchemaSnapshotRecord, warnings: string[]) {
  return {
    schemaId: snapshot.schemaId,
    sourceType: snapshot.sourceType,
    dialect: snapshot.dialect,
    tables: snapshot.tables,
    warnings
  };
}

export default schemaRoutes;
