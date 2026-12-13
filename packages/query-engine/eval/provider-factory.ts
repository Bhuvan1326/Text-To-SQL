import path from "node:path";
import { fileURLToPath } from "node:url";

import { AnthropicProvider } from "../src/llm-adapters/anthropic-provider.js";
import { OllamaProvider } from "../src/llm-adapters/ollama-provider.js";
import { OpenAiCompatibleProvider } from "../src/llm-adapters/openai-compatible-provider.js";
import type { LLMProvider } from "../src/llm-provider.js";
import { MockLLMProvider } from "../src/mock-llm-provider.js";

import {
  CountingProvider,
  FixtureStore,
  RecordingProvider,
  ReplayProvider,
  createCallStats,
  type ProviderCallStats
} from "./record-replay.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_FIXTURES_DIR = path.join(__dirname, "fixtures");

export interface ResolvedEvalProvider {
  provider: LLMProvider;
  label: string;
  fixtureStore?: FixtureStore;
  callStats: ProviderCallStats;
  finalize?: () => void;
}

function fixtureFileName(label: string): string {
  return `${label.replace(/[^a-z0-9._-]+/gi, "-").toLowerCase()}.json`;
}

function innerProvider(
  spec: string,
  env: NodeJS.ProcessEnv
): { provider: LLMProvider; label: string } {
  switch (spec) {
    case "mock":
      return { provider: new MockLLMProvider(), label: "mock" };
    case "ollama": {
      const model = env.OLLAMA_MODEL ?? "llama3.1";
      const baseUrl = env.OLLAMA_BASE_URL ?? "http://localhost:11434";
      const timeoutMs = Number(env.OLLAMA_TIMEOUT_MS ?? env.EVAL_PROVIDER_TIMEOUT_MS ?? 300_000);
      return {
        provider: new OllamaProvider({ model, baseUrl, timeoutMs }),
        label: `ollama:${model}`
      };
    }
    case "anthropic": {
      const model = env.ANTHROPIC_MODEL ?? "claude-sonnet-4-6";
      const apiKey = env.ANTHROPIC_API_KEY;
      const baseUrl = env.ANTHROPIC_BASE_URL;
      const timeoutMs = Number(env.ANTHROPIC_TIMEOUT_MS ?? env.EVAL_PROVIDER_TIMEOUT_MS ?? 60_000);
      return {
        provider: new AnthropicProvider({ apiKey, model, baseUrl, timeoutMs }),
        label: `anthropic:${model}`
      };
    }
    case "openai": {
      const model = env.OPENAI_COMPATIBLE_MODEL ?? "gpt-4o-mini";
      const baseUrl = env.OPENAI_COMPATIBLE_BASE_URL ?? "https://api.openai.com/v1";
      const apiKey = env.OPENAI_COMPATIBLE_API_KEY;
      const timeoutMs = Number(env.OPENAI_TIMEOUT_MS ?? env.EVAL_PROVIDER_TIMEOUT_MS ?? 60_000);
      return {
        provider: new OpenAiCompatibleProvider({ apiKey, model, baseUrl, timeoutMs }),
        label: `openai:${model}`
      };
    }
    default:
      throw new Error(
        `Unknown EVAL_PROVIDER '${spec}'. Expected mock | ollama | anthropic | openai | replay[:<inner>] | record:<inner>.`
      );
  }
}

function fixturePathFor(label: string, explicit: string | undefined): string {
  return explicit
    ? path.resolve(explicit)
    : path.join(DEFAULT_FIXTURES_DIR, fixtureFileName(label));
}

export function resolveEvalProvider(
  spec: string | undefined = process.env.EVAL_PROVIDER,
  env: NodeJS.ProcessEnv = process.env
): ResolvedEvalProvider {
  const resolved = spec?.trim() || "mock";
  const callStats = createCallStats();

  if (resolved === "replay" || resolved.startsWith("replay:")) {
    const innerSpec = resolved === "replay" ? null : resolved.slice("replay:".length);
    const label = innerSpec
      ? innerProvider(innerSpec, env).label
      : (env.EVAL_PROVIDER_LABEL ?? "replay");
    const fixturePath = fixturePathFor(label, env.EVAL_FIXTURES);
    const store = new FixtureStore(fixturePath, label);
    return {
      provider: new ReplayProvider(store, callStats),
      label: `replay:${label}`,
      fixtureStore: store,
      callStats
    };
  }

  if (resolved.startsWith("record:")) {
    const innerSpec = resolved.slice("record:".length);
    const inner = innerProvider(innerSpec, env);
    const fixturePath = fixturePathFor(inner.label, env.EVAL_FIXTURES);
    const store = new FixtureStore(fixturePath, inner.label);
    return {
      provider: new RecordingProvider(inner.provider, store, callStats),
      label: `record:${inner.label}`,
      fixtureStore: store,
      callStats,
      finalize: () => store.save()
    };
  }

  const inner = innerProvider(resolved, env);
  return {
    provider: new CountingProvider(inner.provider, callStats),
    label: inner.label,
    callStats
  };
}
