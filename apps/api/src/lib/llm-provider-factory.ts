import {
  AnthropicProvider,
  MockLLMProvider,
  OllamaProvider,
  OpenAiCompatibleProvider,
  type LLMProvider
} from "@text-to-sql/query-engine";

import type { Env } from "../env.js";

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
      const exhaustiveCheck: never = env.LLM_PROVIDER;
      throw new Error(`Unhandled LLM_PROVIDER value: ${String(exhaustiveCheck)}`);
    }
  }
}
