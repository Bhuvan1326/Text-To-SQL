import {
  AnthropicProvider,
  MockLLMProvider,
  OllamaProvider,
  OpenAiCompatibleProvider,
  type LLMProvider
} from "@querypilot/query-engine";

import type { Env } from "../env.js";

/**
 * Resolves the LLM provider to use, based on config.LLM_PROVIDER.
 *
 * IMPORTANT: this must never silently substitute MockLLMProvider for a
 * real provider selection. Earlier in this project's history it did
 * exactly that for "anthropic"/"openai_compatible"/"ollama" — a real bug,
 * documented and fixed in docs/REMAINING_IMPLEMENTATION_AUDIT.md. Each
 * real adapter validates its own configuration (e.g. a missing API key)
 * lazily on first `generate()` call and throws `ProviderConfigurationError`
 * rather than ever falling through to Mock; the route layer maps that to
 * a clear `PROVIDER_UNAVAILABLE`/`CLOUD_AI_DISABLED` response instead of a
 * silently-wrong answer.
 */
export function resolveLlmProvider(env: Env): LLMProvider {
  switch (env.LLM_PROVIDER) {
    case "mock":
      return new MockLLMProvider();
    case "anthropic":
      return new AnthropicProvider({
        apiKey: env.ANTHROPIC_API_KEY,
        model: env.ANTHROPIC_MODEL
      });
    case "openai_compatible":
      return new OpenAiCompatibleProvider({
        apiKey: env.OPENAI_COMPATIBLE_API_KEY,
        model: env.OPENAI_COMPATIBLE_MODEL,
        baseUrl: env.OPENAI_COMPATIBLE_BASE_URL
      });
    case "ollama":
      return new OllamaProvider({
        model: env.OLLAMA_MODEL,
        baseUrl: env.OLLAMA_BASE_URL
      });
    default: {
      // Exhaustiveness check: if a new provider is ever added to the
      // LLM_PROVIDER env enum without a case here, this is a compile error
      // rather than a silent runtime fallback.
      const exhaustiveCheck: never = env.LLM_PROVIDER;
      throw new Error(`Unhandled LLM_PROVIDER value: ${String(exhaustiveCheck)}`);
    }
  }
}
