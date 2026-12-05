import { z } from "zod";

import { APP_MODES, SUPPORTED_DIALECTS, SUPPORTED_LANGUAGES } from "../types/index.js";

export const dialectSchema = z.enum(SUPPORTED_DIALECTS);
export const languageSchema = z.enum(SUPPORTED_LANGUAGES);
export const appModeSchema = z.enum(APP_MODES);

// ---------- Sessions ----------
export const createSessionRequestSchema = z.object({
  locale: languageSchema.optional().default("en")
});

// ---------- Schema ----------
export const schemaColumnInputSchema = z.object({
  name: z.string().min(1).max(128),
  type: z.string().min(1).max(64),
  nullable: z.boolean().default(true),
  primaryKey: z.boolean().default(false)
});

export const schemaTableInputSchema = z.object({
  name: z.string().min(1).max(128),
  columns: z.array(schemaColumnInputSchema).min(1),
  foreignKeys: z
    .array(
      z.object({
        column: z.string(),
        referencesTable: z.string(),
        referencesColumn: z.string()
      })
    )
    .default([])
});

export const parseSchemaRequestSchema = z.object({
  sessionId: z.string().uuid(),
  dialect: dialectSchema,
  input: z.discriminatedUnion("type", [
    z.object({ type: z.literal("ddl_text"), content: z.string().min(1).max(200_000) }),
    z.object({ type: z.literal("manual"), tables: z.array(schemaTableInputSchema).min(1) })
  ])
});

// ---------- Query ----------

/** "table.column" identifiers, e.g. "employees.salary" — the user has explicitly reviewed and approved sending these normally-excluded sensitive columns to the LLM for this request (product spec §10: excluded by default, not blocked outright). */
const approvedSensitiveColumnsSchema = z.array(z.string().min(1).max(256)).max(100).default([]);

export const generateQueryRequestSchema = z.object({
  sessionId: z.string().uuid(),
  schemaId: z.string().uuid(),
  dialect: dialectSchema,
  inputLanguage: languageSchema.default("en"),
  outputLanguage: languageSchema.default("en"),
  question: z.string().min(1).max(2000),
  priorQueryId: z.string().uuid().nullable().optional(),
  approvedSensitiveColumns: approvedSensitiveColumnsSchema
});

export const validateQueryRequestSchema = z.object({
  sessionId: z.string().uuid(),
  schemaId: z.string().uuid(),
  dialect: dialectSchema,
  query: z.string().min(1).max(20_000)
});

export const executeQueryRequestSchema = z.object({
  sessionId: z.string().uuid(),
  queryId: z.string().uuid(),
  query: z.string().min(1).max(20_000),
  confirm: z.literal(true)
});

export const followUpQueryRequestSchema = z.object({
  sessionId: z.string().uuid(),
  priorQueryId: z.string().uuid(),
  question: z.string().min(1).max(2000),
  outputLanguage: languageSchema.default("en"),
  approvedSensitiveColumns: approvedSensitiveColumnsSchema
});

export type CreateSessionRequest = z.infer<typeof createSessionRequestSchema>;
export type ParseSchemaRequest = z.infer<typeof parseSchemaRequestSchema>;
export type GenerateQueryRequest = z.infer<typeof generateQueryRequestSchema>;
export type ValidateQueryRequest = z.infer<typeof validateQueryRequestSchema>;
export type ExecuteQueryRequest = z.infer<typeof executeQueryRequestSchema>;
export type FollowUpQueryRequest = z.infer<typeof followUpQueryRequestSchema>;
