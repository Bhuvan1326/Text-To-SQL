import { randomUUID } from "node:crypto";

import { SqliteAdapter } from "@querypilot/database-adapters";
import {
  generateQuery,
  ProviderConfigurationError,
  ProviderRequestError,
  ProviderResponseError
} from "@querypilot/query-engine";
import {
  executeQueryRequestSchema,
  followUpQueryRequestSchema,
  generateQueryRequestSchema,
  validateQueryRequestSchema,
  type GeneratedQueryResult
} from "@querypilot/shared";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";

import { AppError, ErrorCode } from "../lib/errors.js";
import { resolveLlmProvider } from "../lib/llm-provider-factory.js";
import { sessionAwareRateLimitKey } from "../lib/rate-limit-key.js";
import { ok } from "../lib/response.js";
import { requireActiveSession, requireSchemaSnapshot } from "../lib/session-guard.js";
import type {
  GeneratedQueryRecord,
  SchemaSnapshotRecord,
  SessionRecord
} from "../store/metadata-store.js";

const sqliteAdapter = new SqliteAdapter();

const queryRoutes: FastifyPluginAsync = async (app) => {
  // ---------- POST /api/query/generate ----------
  app.post(
    "/api/query/generate",
    {
      config: {
        rateLimit: {
          max: app.config.RATE_LIMIT_GENERATE_PER_MINUTE,
          timeWindow: "1 minute",
          hook: "preHandler",
          keyGenerator: sessionAwareRateLimitKey
        }
      }
    },
    async (request, reply) => {
      const parsed = generateQueryRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid query generation request.",
          parsed.error.flatten()
        );
      }
      const {
        sessionId,
        schemaId,
        dialect,
        inputLanguage,
        outputLanguage,
        question,
        priorQueryId,
        approvedSensitiveColumns
      } = parsed.data;

      if (question.trim().length === 0) {
        throw new AppError(ErrorCode.EMPTY_QUESTION, "The question cannot be empty.");
      }

      const session = requireActiveSession(app, sessionId);
      const snapshot = requireSchemaSnapshot(app, schemaId, sessionId);
      assertCloudAiPermitted(app, session);

      const priorRecord = priorQueryId ? app.store.getGeneratedQuery(priorQueryId) : null;

      const provider = resolveLlmProvider(app.config);
      const { result, ir } = await callProviderOrMapError(() =>
        generateQuery({
          question,
          inputLanguage,
          outputLanguage,
          dialect,
          schema: snapshot.tables,
          provider,
          priorIr: priorRecord?.ir ?? null,
          approvedSensitiveColumns: new Set(approvedSensitiveColumns)
        })
      );

      if (result.status === "success" && result.query) {
        await attachSafetyAndFormatting(app, result, dialect, snapshot);
      }

      const record: GeneratedQueryRecord = {
        queryId: result.queryId,
        sessionId,
        schemaId,
        question,
        result,
        ir,
        createdAt: new Date().toISOString()
      };
      app.store.saveGeneratedQuery(record);

      reply.send(ok(request.requestId, result));
    }
  );

  // ---------- POST /api/query/validate ----------
  app.post("/api/query/validate", async (request, reply) => {
    const parsed = validateQueryRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        "Invalid query validation request.",
        parsed.error.flatten()
      );
    }
    const { sessionId, schemaId, dialect, query } = parsed.data;

    requireActiveSession(app, sessionId);
    const snapshot = requireSchemaSnapshot(app, schemaId, sessionId);

    const authorizedTables = snapshot.tables.map((t) => t.name);
    const validation = await app.sqlEngine.validate({
      sql: query,
      dialect,
      authorizedTables,
      maxRowLimit: app.config.QUERY_MAX_ROW_LIMIT
    });

    reply.send(
      ok(request.requestId, {
        validated: validation.validated,
        readOnly: validation.read_only,
        issues: validation.issues,
        unauthorizedIdentifiers: validation.unauthorized_identifiers,
        tablesUsed: validation.tables_used,
        columnsUsed: validation.columns_used,
        normalizedQuery: validation.normalized_query
      })
    );
  });

  // ---------- POST /api/query/execute ----------
  app.post(
    "/api/query/execute",
    {
      config: {
        rateLimit: {
          max: app.config.RATE_LIMIT_EXECUTE_PER_MINUTE,
          timeWindow: "1 minute",
          hook: "preHandler",
          keyGenerator: sessionAwareRateLimitKey
        }
      }
    },
    async (request, reply) => {
      const parsed = executeQueryRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid query execution request.",
          parsed.error.flatten()
        );
      }
      const { sessionId, query } = parsed.data;
      // `confirm: true` is enforced by the Zod literal(true) schema itself —
      // any other value fails validation above, so reaching this point means
      // the explicit execution confirmation was present (docs/API_CONTRACT.md).

      const session = requireActiveSession(app, sessionId);
      if (!session.executionAllowed || !session.schemaId) {
        throw new AppError(
          ErrorCode.EXECUTION_NOT_ALLOWED,
          "Execution is only available in Private Execution Mode with a connected database."
        );
      }
      const snapshot = requireSchemaSnapshot(app, session.schemaId, sessionId);
      if (!snapshot.sqliteFilePath) {
        throw new AppError(
          ErrorCode.EXECUTION_NOT_ALLOWED,
          "No executable database is attached to this session."
        );
      }

      // Server-side re-validation, independent of any client-supplied
      // "already validated" claim (docs/THREAT_MODEL.md T3) — this is the
      // sole safety gate that actually determines whether execution proceeds.
      const authorizedTables = snapshot.tables.map((t) => t.name);
      const validation = await app.sqlEngine.validate({
        sql: query,
        dialect: snapshot.dialect,
        authorizedTables,
        maxRowLimit: app.config.QUERY_MAX_ROW_LIMIT
      });

      if (!validation.validated || !validation.normalized_query) {
        throw new AppError(
          ErrorCode.UNSAFE_QUERY,
          "The query failed safety validation and was not executed.",
          {
            issues: validation.issues
          }
        );
      }

      let result;
      try {
        result = await sqliteAdapter.executeReadOnly(
          snapshot.sqliteFilePath,
          validation.normalized_query,
          {
            timeoutMs: app.config.QUERY_TIMEOUT_MS,
            maxRows: app.config.QUERY_MAX_ROW_LIMIT
          }
        );
      } catch (err) {
        throw new AppError(ErrorCode.DB_CONNECTION_FAILED, "The query could not be executed.", {
          cause: err instanceof Error ? err.message : String(err)
        });
      }

      // Execution results are returned to the caller only — never logged in
      // full, never sent to any LLM provider (docs/THREAT_MODEL.md T7).
      request.log.info(
        {
          requestId: request.requestId,
          sessionId,
          rowCount: result.rows.length,
          truncated: result.truncated
        },
        "query executed"
      );

      reply.send(
        ok(request.requestId, {
          executionId: randomUUID(),
          columns: result.columns,
          rows: result.rows,
          rowCount: result.rows.length,
          truncated: result.truncated,
          executionTimeMs: result.executionTimeMs,
          chartSuggestion: suggestChart(result.columns)
        })
      );
    }
  );

  // ---------- POST /api/query/follow-up ----------
  app.post(
    "/api/query/follow-up",
    {
      config: {
        rateLimit: {
          max: app.config.RATE_LIMIT_GENERATE_PER_MINUTE,
          timeWindow: "1 minute",
          hook: "preHandler",
          keyGenerator: sessionAwareRateLimitKey
        }
      }
    },
    async (request, reply) => {
      const parsed = followUpQueryRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid follow-up request.",
          parsed.error.flatten()
        );
      }
      const { sessionId, priorQueryId, question, outputLanguage, approvedSensitiveColumns } =
        parsed.data;

      if (question.trim().length === 0) {
        throw new AppError(ErrorCode.EMPTY_QUESTION, "The question cannot be empty.");
      }

      const session = requireActiveSession(app, sessionId);
      const priorRecord = app.store.getGeneratedQuery(priorQueryId);
      if (!priorRecord || priorRecord.sessionId !== sessionId) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          "The prior query for this follow-up could not be found."
        );
      }
      if (!session.schemaId) {
        throw new AppError(
          ErrorCode.SCHEMA_NOT_FOUND,
          "No schema is associated with this session."
        );
      }
      const snapshot = requireSchemaSnapshot(app, session.schemaId, sessionId);
      assertCloudAiPermitted(app, session);

      const provider = resolveLlmProvider(app.config);
      const { result, ir } = await callProviderOrMapError(() =>
        generateQuery({
          question,
          inputLanguage: session.locale as "en" | "hi" | "mr",
          outputLanguage,
          dialect: priorRecord.result.dialect,
          schema: snapshot.tables,
          provider,
          priorIr: priorRecord.ir,
          approvedSensitiveColumns: new Set(approvedSensitiveColumns)
        })
      );

      if (result.status === "success" && result.query) {
        await attachSafetyAndFormatting(app, result, priorRecord.result.dialect, snapshot);
      }

      const record: GeneratedQueryRecord = {
        queryId: result.queryId,
        sessionId,
        schemaId: snapshot.schemaId,
        question,
        result,
        ir,
        createdAt: new Date().toISOString()
      };
      app.store.saveGeneratedQuery(record);

      reply.send(ok(request.requestId, result));
    }
  );
};

async function attachSafetyAndFormatting(
  app: Parameters<FastifyPluginAsync>[0],
  result: GeneratedQueryResult,
  dialect: string,
  snapshot: SchemaSnapshotRecord
): Promise<void> {
  if (!result.query) return;
  const authorizedTables = snapshot.tables.map((t) => t.name);
  const validation = await app.sqlEngine.validate({
    sql: result.query,
    dialect,
    authorizedTables,
    maxRowLimit: app.config.QUERY_MAX_ROW_LIMIT
  });

  result.safety = {
    validated: validation.validated,
    readOnly: validation.read_only,
    issues: validation.issues,
    unauthorizedIdentifiers: validation.unauthorized_identifiers
  };

  if (!validation.validated) {
    // The generated candidate failed safety validation — never surface it
    // as an executable/trustworthy query. Downgrade to an error status
    // rather than silently returning an unsafe query with a "safety" flag
    // the caller might not check.
    result.status = "error";
    result.query = null;
    result.formattedQuery = null;
    result.warnings = [...result.warnings, ...validation.issues];
    return;
  }

  result.query = validation.normalized_query;
  try {
    const formatted = await app.sqlEngine.format(validation.normalized_query!, dialect);
    result.formattedQuery = formatted.formatted;
  } catch {
    result.formattedQuery = validation.normalized_query;
  }
}

function suggestChart(columns: Array<{ name: string; type: string }>): {
  type: "bar" | "line" | "pie" | "none";
  x: string | null;
  y: string | null;
} {
  const numericCol = columns.find((c) => c.type === "integer" || c.type === "real");
  const labelCol = columns.find((c) => c.type === "text");
  const dateCol = columns.find((c) => /date/i.test(c.name));

  if (dateCol && numericCol) {
    return { type: "line", x: dateCol.name, y: numericCol.name };
  }
  if (labelCol && numericCol) {
    return { type: "bar", x: labelCol.name, y: numericCol.name };
  }
  return { type: "none", x: null, y: null };
}

/**
 * Cloud providers ("anthropic", "openai_compatible") send the schema
 * slice + question off this machine; "mock" never leaves the process and
 * "ollama" is a locally-hosted model — neither counts as "cloud" for the
 * purpose of this check.
 */
export function isCloudProvider(providerName: string): boolean {
  return providerName === "anthropic" || providerName === "openai_compatible";
}

/** Pure decision logic, kept separate from the AppError-throwing wrapper below so it's directly unit-testable without a running server or any network call. */
export function isCloudGenerationBlocked(cloudAiEnabled: boolean, providerName: string): boolean {
  return !cloudAiEnabled && isCloudProvider(providerName);
}

/**
 * Enforces the per-session `cloudAiEnabled` privacy toggle before any
 * generation call. Previously this flag was stored and returned by the
 * API (and shown in the frontend's Privacy panel) but never actually
 * checked anywhere — disabling it had no effect, which is exactly the
 * kind of privacy control that must not be decorative. Found and fixed
 * alongside adding GET/PATCH /api/settings (docs/REMAINING_IMPLEMENTATION_AUDIT.md).
 */
function assertCloudAiPermitted(app: FastifyInstance, session: SessionRecord): void {
  if (!isCloudGenerationBlocked(session.privacy.cloudAiEnabled, app.config.LLM_PROVIDER)) return;
  throw new AppError(
    ErrorCode.CLOUD_AI_DISABLED,
    "Cloud AI is disabled in this session's privacy settings, and this deployment has no local model configured. Enable cloud AI in Privacy settings, or ask your administrator to configure a local (Ollama) provider."
  );
}

/**
 * Maps real-provider failures (misconfiguration, network/HTTP errors,
 * unparseable model output) to the safe, typed AppError envelope — never
 * lets a raw provider exception (which could include request/response
 * internals) reach the client. See docs/API_CONTRACT.md §9.
 */
async function callProviderOrMapError<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ProviderConfigurationError) {
      throw new AppError(ErrorCode.CLOUD_AI_DISABLED, err.message);
    }
    if (err instanceof ProviderRequestError) {
      throw new AppError(
        ErrorCode.PROVIDER_UNAVAILABLE,
        "The configured AI provider is currently unreachable or returned an error. Please try again."
      );
    }
    if (err instanceof ProviderResponseError) {
      throw new AppError(
        ErrorCode.LLM_INVALID_RESPONSE,
        "The AI provider returned a response QueryPilot could not understand."
      );
    }
    throw err;
  }
}

export default queryRoutes;
