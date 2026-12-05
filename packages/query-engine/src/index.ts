/**
 * @querypilot/query-engine
 *
 * LLM provider adapters — Mock (deterministic, offline, used by tests and
 * local dev), plus real Anthropic / OpenAI-compatible / Ollama adapters —
 * all implementing the same LLMProvider interface. The semantic IR
 * builder, schema retrieval/redaction, prompt construction, and the
 * query-generation orchestrator are provider-agnostic and unaffected by
 * which adapter is selected.
 */
export * from "./types.js";
export * from "./semantic-ir.js";
export * from "./semantic-ir-builder.js";
export * from "./schema-retriever.js";
export * from "./prompt-builder.js";
export * from "./llm-provider.js";
export * from "./mock-llm-provider.js";
export * from "./query-generator.js";
export * from "./llm-adapters/anthropic-provider.js";
export * from "./llm-adapters/openai-compatible-provider.js";
export * from "./llm-adapters/ollama-provider.js";

export const PACKAGE_NAME = "@querypilot/query-engine";
