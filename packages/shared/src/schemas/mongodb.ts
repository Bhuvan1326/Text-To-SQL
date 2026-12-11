import { z } from "zod";

import type { MongoAggregateSpec, MongoFindSpec, MongoQuerySpec } from "../types/mongodb.js";

type MongoJsonValue =
  string | number | boolean | null | MongoJsonValue[] | { [key: string]: MongoJsonValue };

const mongoJsonValue: z.ZodType<MongoJsonValue> = z.lazy(() =>
  z.union([
    z.string().max(10_000),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(mongoJsonValue).max(100),
    z.record(z.string(), mongoJsonValue)
  ])
);

const mongoObject = z.record(z.string(), mongoJsonValue);

export const mongoFindSpecSchema = z.object({
  operation: z.literal("find"),
  collection: z.string().min(1).max(200),
  filter: mongoObject.optional(),
  projection: mongoObject.optional(),
  sort: mongoObject.optional(),
  limit: z.number().int().min(1).max(10_000).optional(),
  skip: z.number().int().min(0).max(1_000_000).optional(),
  cursor: z.string().max(4_000).optional()
}) satisfies z.ZodType<MongoFindSpec>;

export const mongoAggregateSpecSchema = z.object({
  operation: z.literal("aggregate"),
  collection: z.string().min(1).max(200),
  pipeline: z.array(mongoObject).min(1).max(50)
}) satisfies z.ZodType<MongoAggregateSpec>;

export const mongoQuerySpecSchema = z.discriminatedUnion("operation", [
  mongoFindSpecSchema,
  mongoAggregateSpecSchema
]) satisfies z.ZodType<MongoQuerySpec>;
