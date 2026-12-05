import {
  coerceProviderResponse,
  parseProviderJson,
  ProviderConfigurationError,
  type LLMProvider
} from "../llm-provider.js";
import { buildSystemPrompt, buildUserPrompt } from "../prompt-builder.js";
import type { GenerationRequest, ProviderResponse } from "../types.js";

import { callProviderHttp, type FetchLike } from "./http-client.js";

export interface OllamaProviderConfig {
  model: string;
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

const DEFAULT_TIMEOUT_MS = 30_000; // local models on modest hardware can be slower than a hosted API

/**
 * Real Ollama adapter for fully local/offline deployments. No API key is
 * required or accepted — that's the point of this provider (product spec
 * requirement: "Allow local-only deployments. No API key required for
 * Ollama."). Only `OLLAMA_BASE_URL`/`OLLAMA_MODEL` are needed.
 */
export class OllamaProvider implements LLMProvider {
  readonly name = "ollama";

  constructor(private readonly config: OllamaProviderConfig) {}

  async generate(request: GenerationRequest): Promise<ProviderResponse> {
    if (!this.config.baseUrl || this.config.baseUrl.trim().length === 0) {
      throw new ProviderConfigurationError(
        "Ollama provider is selected (LLM_PROVIDER=ollama) but OLLAMA_BASE_URL is not set."
      );
    }

    const systemPrompt = buildSystemPrompt(request);
    const userPrompt = buildUserPrompt(request);

    const requestBody = JSON.stringify({
      model: this.config.model,
      stream: false,
      format: "json",
      system: systemPrompt,
      prompt: userPrompt
    });

    const url = new URL("api/generate", ensureTrailingSlash(this.config.baseUrl)).toString();

    const { body } = await callProviderHttp({
      url,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: requestBody,
      timeoutMs: this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      fetchImpl: this.config.fetchImpl
    });

    const envelope = JSON.parse(body) as { response?: string };
    if (!envelope.response) {
      throw new ProviderConfigurationError("Ollama response contained no 'response' field.");
    }

    const parsed = parseProviderJson(envelope.response);
    return coerceProviderResponse(parsed, request.dialect);
  }
}

function ensureTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}
