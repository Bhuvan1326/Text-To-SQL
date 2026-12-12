import { randomUUID } from "node:crypto";

import {
  getRemoteAdapter,
  SqliteAdapter,
  validateMongoQuery
} from "@text-to-sql/database-adapters";
import {
  generateQuery,
  ProviderConfigurationError,
  ProviderRequestError,
  ProviderResponseError,
  type LLMProvider
} from "@text-to-sql/query-engine";
import {
  executeQueryRequestSchema,
  followUpQueryRequestSchema,
  generateQueryRequestSchema,
  mongoQuerySpecSchema,
  validateQueryRequestSchema,
  type GeneratedQueryResult
} from "@text-to-sql/shared";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";

import { mapAdapterError } from "../connections/connection-manager.js";
import { AppError, ErrorCode } from "../lib/errors.js";
import { resolveLlmProvider } from "../lib/llm-provider-factory.js";
import type { MetricsRegistry } from "../lib/metrics.js";
import { sessionAwareRateLimitKey } from "../lib/rate-limit-key.js";
import { ok } from "../lib/response.js";
import {
  issueSensitiveApprovalGrant,
  resolveSensitiveColumnApprovals
} from "../lib/sensitive-approvals.js";
import { requireActiveSession, requireSchemaSnapshot } from "../lib/session-guard.js";
import type {
  GeneratedQueryRecord,
  SchemaSnapshotRecord,
  SessionRecord
} from "../store/metadata-store.js";

const sqliteAdapter = new SqliteAdapter();

const queryRoutes: FastifyPluginAsync = async (app) => {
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
        approvedSensitiveColumns,
        approvalId
      } = parsed.data;

      if (question.trim().length === 0) {
        throw new AppError(ErrorCode.EMPTY_QUESTION, "The question cannot be empty.");
      }

      const session = await requireActiveSession(app, sessionId, request);
      const snapshot = schemaId ? await requireSchemaSnapshot(app, schemaId, sessionId) : null;
      assertCloudAiPermitted(app, session);

      const approvedColumns = snapshot
        ? await resolveSensitiveColumnApprovals(app, {
            sessionId,
            schemaId: snapshot.schemaId,
            question,
            approvedSensitiveColumns,
            approvalId,
            snapshot
          })
        : new Set<string>();

      const priorRecord = priorQueryId ? await app.store.getGeneratedQuery(priorQueryId) : null;

      const provider = withProviderMetrics(app.metrics, resolveLlmProvider(app.config));
      const genLabels = {
        dialect,
        schema_mode: snapshot ? "schema" : "schema_free"
      };
      const { result, ir, pendingSensitiveApprovals } = await app.metrics.timed(
        "qp_query_generation_duration_seconds",
        genLabels,
        () =>
          callProviderOrMapError(() =>
            generateQuery({
              question,
              inputLanguage,
              outputLanguage,
              dialect,
              schema: snapshot?.tables ?? [],
              provider,
              priorIr: priorRecord?.ir ?? null,
              approvedSensitiveColumns: approvedColumns
            })
          )
      );
      app.metrics.inc("qp_query_generations_total", {
        ...genLabels,
        result: result.status
      });
      if (result.semanticValidation && !result.semanticValidation.passed) {
        app.metrics.inc("qp_semantic_validation_failures_total", { dialect });
      }

      if (pendingSensitiveApprovals.length > 0 && snapshot) {
        const grant = await issueSensitiveApprovalGrant(app, {
          sessionId,
          schemaId: snapshot.schemaId,
          question,
          columns: pendingSensitiveApprovals
        });
        result.approvalRequest = {
          approvalId: grant.approvalId,
          expiresAt: grant.expiresAt,
          columns: pendingSensitiveApprovals
        };
      }

      if (result.status === "success" && result.query) {
        await attachSafetyAndFormatting(app, result, dialect, snapshot);
      }

      const record: GeneratedQueryRecord = {
        queryId: result.queryId,
        sessionId,
        schemaId: snapshot?.schemaId ?? null,
        question,
        result,
        ir,
        createdAt: new Date().toISOString()
      };
      await app.store.saveGeneratedQuery(record);

      reply.send(ok(request.requestId, result));
    }
  );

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

    await requireActiveSession(app, sessionId, request);
    const snapshot = schemaId ? await requireSchemaSnapshot(app, schemaId, sessionId) : null;

    if (dialect === "mongodb") {
      const mongoValidation = validateMongoQueryText(query, snapshot);
      reply.send(
        ok(request.requestId, {
          validated: mongoValidation.validated,
          readOnly: true,
          issues: mongoValidation.issues,
          unauthorizedIdentifiers: mongoValidation.unauthorizedIdentifiers,
          tablesUsed: mongoValidation.tablesUsed,
          columnsUsed: [],
          normalizedQuery: mongoValidation.normalizedQuery
        })
      );
      return;
    }

    const authorizedTables = snapshot?.tables.map((t) => t.name) ?? [];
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
      const { sessionId, queryId, query } = parsed.data;

      const session = await requireActiveSession(app, sessionId, request);
      if (!session.executionAllowed || !session.schemaId) {
        throw new AppError(
          ErrorCode.EXECUTION_NOT_ALLOWED,
          "Execution is only available in Private Execution Mode with a connected database."
        );
      }
      const snapshot = await requireSchemaSnapshot(app, session.schemaId, sessionId);

      const sourceRecord = await app.store.getGeneratedQuery(queryId);
      if (sourceRecord && sourceRecord.sessionId === sessionId) {
        const targetDialect =
          snapshot.sourceType === "remote_connection"
            ? (app.connections.get(sessionId)?.connection.dialect ?? snapshot.dialect)
            : snapshot.dialect;
        if (sourceRecord.result.dialect !== targetDialect) {
          throw new AppError(
            ErrorCode.EXECUTION_NOT_ALLOWED,
            `This query was generated for ${sourceRecord.result.dialect} but the connected database uses ${targetDialect}. Regenerate it for the target dialect before executing.`
          );
        }
        if (sourceRecord.result.executionEligible === false) {
          throw new AppError(
            ErrorCode.EXECUTION_NOT_ALLOWED,
            "This query was not eligible for execution because semantic validation could not confirm it preserves the requested intent. Regenerate the query and try again."
          );
        }
      }

      const remote =
        snapshot.sourceType === "remote_connection" ? app.connections.get(session.sessionId) : null;
      if (snapshot.sourceType === "remote_connection" && !remote) {
        throw new AppError(
          ErrorCode.EXECUTION_NOT_ALLOWED,
          "The remote database connection for this session is no longer active. Reconnect and try again."
        );
      }
      if (remote && remote.connection.dialect !== snapshot.dialect) {
        throw new AppError(
          ErrorCode.EXECUTION_NOT_ALLOWED,
          "The active connection does not match the schema's database dialect."
        );
      }
      if (!snapshot.sqliteFilePath && !remote) {
        throw new AppError(
          ErrorCode.EXECUTION_NOT_ALLOWED,
          "No executable database is attached to this session."
        );
      }

      const execOptions = {
        timeoutMs: app.config.QUERY_TIMEOUT_MS,
        maxRows: app.config.QUERY_MAX_ROW_LIMIT,
        maxResultBytes: app.config.QUERY_RESULT_MAX_BYTES
      };

      let result;
      try {
        if (snapshot.dialect === "mongodb" && remote) {
          const specResult = validateMongoQueryText(query, snapshot);
          if (!specResult.validated || !specResult.normalizedQuery) {
            throw new AppError(
              ErrorCode.UNSAFE_QUERY,
              "The MongoDB query failed safety validation and was not executed.",
              {
                issues: specResult.issues
              }
            );
          }
          const adapter = getRemoteAdapter("mongodb");
          result = await app.metrics.timed(
            "qp_query_execution_duration_seconds",
            { dialect: "mongodb" },
            () =>
              adapter.executeReadOnly(remote.connection, specResult.normalizedQuery!, execOptions)
          );
        } else {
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

          if (remote) {
            if (snapshot.dialect === "sqlite") {
              throw new AppError(
                ErrorCode.EXECUTION_NOT_ALLOWED,
                "A remote connection cannot execute a SQLite schema."
              );
            }
            const adapter = getRemoteAdapter(snapshot.dialect);
            result = await app.metrics.timed(
              "qp_query_execution_duration_seconds",
              { dialect: snapshot.dialect },
              () =>
                adapter.executeReadOnly(
                  remote.connection,
                  validation.normalized_query!,
                  execOptions
                )
            );
          } else {
            result = await app.metrics.timed(
              "qp_query_execution_duration_seconds",
              { dialect: snapshot.dialect },
              () =>
                sqliteAdapter.executeReadOnly(
                  snapshot.sqliteFilePath!,
                  validation.normalized_query!,
                  execOptions
                )
            );
          }
        }
      } catch (err) {
        const mapped = err instanceof AppError ? err : mapAdapterError(err);
        const execResult =
          mapped.code === ErrorCode.QUERY_TIMEOUT
            ? "timeout"
            : mapped.code === ErrorCode.UNSAFE_QUERY ||
                mapped.code === ErrorCode.EXECUTION_NOT_ALLOWED
              ? "rejected"
              : "error";
        app.metrics.inc("qp_query_executions_total", {
          dialect: snapshot.dialect,
          result: execResult
        });
        if (mapped.code === ErrorCode.QUERY_TIMEOUT) {
          app.metrics.inc("qp_query_timeouts_total", { dialect: snapshot.dialect });
        }
        throw mapped;
      }
      app.metrics.inc("qp_query_executions_total", {
        dialect: snapshot.dialect,
        result: "success"
      });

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
      const {
        sessionId,
        priorQueryId,
        question,
        outputLanguage,
        approvedSensitiveColumns,
        approvalId
      } = parsed.data;

      if (question.trim().length === 0) {
        throw new AppError(ErrorCode.EMPTY_QUESTION, "The question cannot be empty.");
      }

      const session = await requireActiveSession(app, sessionId, request);
      const priorRecord = await app.store.getGeneratedQuery(priorQueryId);
      if (!priorRecord || priorRecord.sessionId !== sessionId) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          "The prior query for this follow-up could not be found."
        );
      }
      const effectiveSchemaId = priorRecord.schemaId ?? session.schemaId;
      const snapshot = effectiveSchemaId
        ? await requireSchemaSnapshot(app, effectiveSchemaId, sessionId)
        : null;
      assertCloudAiPermitted(app, session);

      const approvedColumns = snapshot
        ? await resolveSensitiveColumnApprovals(app, {
            sessionId,
            schemaId: snapshot.schemaId,
            question,
            approvedSensitiveColumns,
            approvalId,
            snapshot
          })
        : new Set<string>();

      const provider = withProviderMetrics(app.metrics, resolveLlmProvider(app.config));
      const genLabels = {
        dialect: priorRecord.result.dialect,
        schema_mode: snapshot ? "schema" : "schema_free"
      };
      const { result, ir, pendingSensitiveApprovals } = await app.metrics.timed(
        "qp_query_generation_duration_seconds",
        genLabels,
        () =>
          callProviderOrMapError(() =>
            generateQuery({
              question,
              inputLanguage: session.locale as "en" | "hi" | "mr",
              outputLanguage,
              dialect: priorRecord.result.dialect,
              schema: snapshot?.tables ?? [],
              provider,
              priorIr: priorRecord.ir,
              approvedSensitiveColumns: approvedColumns
            })
          )
      );
      app.metrics.inc("qp_query_generations_total", {
        ...genLabels,
        result: result.status
      });
      if (result.semanticValidation && !result.semanticValidation.passed) {
        app.metrics.inc("qp_semantic_validation_failures_total", {
          dialect: priorRecord.result.dialect
        });
      }

      if (pendingSensitiveApprovals.length > 0 && snapshot) {
        const grant = await issueSensitiveApprovalGrant(app, {
          sessionId,
          schemaId: snapshot.schemaId,
          question,
          columns: pendingSensitiveApprovals
        });
        result.approvalRequest = {
          approvalId: grant.approvalId,
          expiresAt: grant.expiresAt,
          columns: pendingSensitiveApprovals
        };
      }

      if (result.status === "success" && result.query) {
        await attachSafetyAndFormatting(app, result, priorRecord.result.dialect, snapshot);
      }

      const record: GeneratedQueryRecord = {
        queryId: result.queryId,
        sessionId,
        schemaId: snapshot?.schemaId ?? null,
        question,
        result,
        ir,
        createdAt: new Date().toISOString()
      };
      await app.store.saveGeneratedQuery(record);

      reply.send(ok(request.requestId, result));
    }
  );
};

function validateMongoQueryText(
  query: string,
  snapshot: SchemaSnapshotRecord | null
): {
  validated: boolean;
  issues: string[];
  unauthorizedIdentifiers: string[];
  tablesUsed: string[];
  normalizedQuery: string | null;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(query);
  } catch {
    return {
      validated: false,
      issues: ["The MongoDB query is not valid JSON."],
      unauthorizedIdentifiers: [],
      tablesUsed: [],
      normalizedQuery: null
    };
  }

  const shape = mongoQuerySpecSchema.safeParse(raw);
  if (!shape.success) {
    return {
      validated: false,
      issues: shape.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      unauthorizedIdentifiers: [],
      tablesUsed: [],
      normalizedQuery: null
    };
  }

  const spec = shape.data;
  const knownCollections = snapshot ? new Set(snapshot.tables.map((t) => t.name)) : null;
  const unauthorized =
    knownCollections && !knownCollections.has(spec.collection) ? [spec.collection] : [];

  const result = validateMongoQuery(spec);
  const issues = [...result.issues];
  for (const name of unauthorized) {
    issues.push(`Collection '${name}' is not part of the authorized schema for this session.`);
  }

  return {
    validated: result.validated && unauthorized.length === 0,
    issues,
    unauthorizedIdentifiers: unauthorized,
    tablesUsed: unauthorized.length === 0 ? [spec.collection] : [],
    normalizedQuery: result.validated ? JSON.stringify(spec) : null
  };
}

async function attachSafetyAndFormatting(
  app: Parameters<FastifyPluginAsync>[0],
  result: GeneratedQueryResult,
  dialect: string,
  snapshot: SchemaSnapshotRecord | null
): Promise<void> {
  if (!result.query) return;

  if (dialect === "mongodb") {
    const v = validateMongoQueryText(result.query, snapshot);
    result.safety = {
      validated: v.validated,
      readOnly: true,
      issues: v.issues,
      unauthorizedIdentifiers: v.unauthorizedIdentifiers,
      identifierScope: snapshot ? "schema" : "syntax_only"
    };
    if (!v.validated || !v.normalizedQuery) {
      result.status = "error";
      result.query = null;
      result.formattedQuery = null;
      result.warnings = [...result.warnings, ...v.issues];
      return;
    }
    result.query = v.normalizedQuery;
    try {
      result.formattedQuery = JSON.stringify(JSON.parse(v.normalizedQuery), null, 2);
    } catch {
      result.formattedQuery = v.normalizedQuery;
    }
    return;
  }

  const authorizedTables = snapshot?.tables.map((t) => t.name) ?? [];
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
    unauthorizedIdentifiers: validation.unauthorized_identifiers,
    identifierScope: snapshot ? "schema" : "syntax_only"
  };

  if (!validation.validated) {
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

export function isCloudProvider(providerName: string): boolean {
  return providerName === "anthropic" || providerName === "openai_compatible";
}

export function isCloudGenerationBlocked(cloudAiEnabled: boolean, providerName: string): boolean {
  return !cloudAiEnabled && isCloudProvider(providerName);
}

function assertCloudAiPermitted(app: FastifyInstance, session: SessionRecord): void {
  if (!isCloudGenerationBlocked(session.privacy.cloudAiEnabled, app.config.LLM_PROVIDER)) return;
  throw new AppError(
    ErrorCode.CLOUD_AI_DISABLED,
    "Cloud AI is disabled in this session's privacy settings, and this deployment has no local model configured. Enable cloud AI in Privacy settings, or ask your administrator to configure a local (Ollama) provider."
  );
}

function withProviderMetrics(metrics: MetricsRegistry, provider: LLMProvider): LLMProvider {
  return {
    name: provider.name,
    generate: async (request) => {
      const start = process.hrtime.bigint();
      try {
        const response = await provider.generate(request);
        metrics.inc("qp_llm_provider_calls_total", { provider: provider.name, result: "ok" });
        return response;
      } catch (err) {
        metrics.inc("qp_llm_provider_calls_total", { provider: provider.name, result: "error" });
        throw err;
      } finally {
        metrics.observe(
          "qp_llm_provider_duration_seconds",
          Number(process.hrtime.bigint() - start) / 1e9,
          { provider: provider.name }
        );
      }
    }
  };
}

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
        "The AI provider returned a response Text-To-SQL could not understand."
      );
    }
    throw err;
  }
}

export default queryRoutes;
