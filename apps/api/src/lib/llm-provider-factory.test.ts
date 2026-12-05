import {
  AnthropicProvider,
  MockLLMProvider,
  OllamaProvider,
  OpenAiCompatibleProvider
} from "@querypilot/query-engine";
import { beforeEach, describe, expect, it } from "vitest";

import { __resetEnvCacheForTests, loadEnv } from "../env.js";

import { resolveLlmProvider } from "./llm-provider-factory.js";

/**
 * Regression test for a real bug found and fixed during the "productionize"
 * pass (docs/REMAINING_IMPLEMENTATION_AUDIT.md §2): resolveLlmProvider used
 * to silently return MockLLMProvider for "anthropic"/"openai_compatible"/
 * "ollama", so selecting a real provider had no visible effect. This test
 * proves each selection now constructs the correct, distinct adapter class.
 *
 * A second, smaller bug was caught while writing this file: loadEnv()
 * caches unconditionally on first call regardless of the `source` argument,
 * so a naive per-test-case override helper would silently keep returning
 * the first parsed env forever. __resetEnvCacheForTests() (env.ts) fixes
 * that for tests without changing production caching behavior.
 */
describe("resolveLlmProvider — no silent fallback to Mock", () => {
  beforeEach(() => {
    __resetEnvCacheForTests();
  });

  it("constructs MockLLMProvider when LLM_PROVIDER=mock", () => {
    const env = loadEnvWithOverride({ LLM_PROVIDER: "mock" });
    expect(resolveLlmProvider(env)).toBeInstanceOf(MockLLMProvider);
  });

  it("constructs a real AnthropicProvider (never Mock) when LLM_PROVIDER=anthropic", () => {
    const env = loadEnvWithOverride({
      LLM_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: "sk-ant-test"
    });
    const provider = resolveLlmProvider(env);
    expect(provider).toBeInstanceOf(AnthropicProvider);
    expect(provider).not.toBeInstanceOf(MockLLMProvider);
    expect(provider.name).toBe("anthropic");
  });

  it("constructs a real OpenAiCompatibleProvider (never Mock) when LLM_PROVIDER=openai_compatible", () => {
    const env = loadEnvWithOverride({
      LLM_PROVIDER: "openai_compatible",
      OPENAI_COMPATIBLE_API_KEY: "sk-test"
    });
    const provider = resolveLlmProvider(env);
    expect(provider).toBeInstanceOf(OpenAiCompatibleProvider);
    expect(provider).not.toBeInstanceOf(MockLLMProvider);
    expect(provider.name).toBe("openai_compatible");
  });

  it("constructs a real OllamaProvider (never Mock) when LLM_PROVIDER=ollama", () => {
    const env = loadEnvWithOverride({ LLM_PROVIDER: "ollama" });
    const provider = resolveLlmProvider(env);
    expect(provider).toBeInstanceOf(OllamaProvider);
    expect(provider).not.toBeInstanceOf(MockLLMProvider);
    expect(provider.name).toBe("ollama");
  });

  it("a real provider without credentials fails loudly on generate() rather than silently acting like Mock", async () => {
    const env = loadEnvWithOverride({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: undefined });
    const provider = resolveLlmProvider(env);
    expect(provider).toBeInstanceOf(AnthropicProvider);
    await expect(
      provider.generate({
        question: "Show all employees.",
        inputLanguage: "en",
        outputLanguage: "en",
        dialect: "sqlite",
        schema: { dialect: "sqlite", tables: [], excludedSensitiveColumns: [] },
        priorIr: null
      })
    ).rejects.toThrow(/ANTHROPIC_API_KEY/);
  });
});

function loadEnvWithOverride(overrides: Record<string, string | undefined>) {
  __resetEnvCacheForTests();
  const source: NodeJS.ProcessEnv = { ...process.env, ...overrides };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete source[key];
  }
  return loadEnv(source);
}
