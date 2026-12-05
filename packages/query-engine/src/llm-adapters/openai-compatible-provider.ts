import {
  coerceProviderResponse,
  parseProviderJson,
  ProviderConfigurationError,
  type LLMProvider
} from "../llm-provider.js";
import { buildSystemPrompt, buildUserPrompt } from "../prompt-builder.js";
import type { GenerationRequest, ProviderResponse } from "../types.js";

import { callProviderHttp, type FetchLike } from "./http-client.js";

export interface OpenAiCompatibleProviderConfig {
  apiKey: string | undefined;
  model: string;
  /** Any OpenAI-compatible base URL (OpenAI itself, Azure OpenAI, a self-hosted gateway, etc). No OpenAI-specific assumptions are hard-coded beyond the /chat/completions path shape. */
  baseUrl: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * Real OpenAI-compatible adapter (works with OpenAI itself, Azure OpenAI-
 * compatible gateways, or any self-hosted endpoint implementing the
 * `/chat/completions` shape). Configuration is entirely env-driven
 * (OPENAI_COMPATIBLE_BASE_URL/API_KEY/MODEL) — nothing here assumes the
 * base URL is literally api.openai.com.
 */
export class OpenAiCompatibleProvider implements LLMProvider {
  readonly name = "openai_compatible";

  constructor(private readonly config: OpenAiCompatibleProviderConfig) {}

  async generate(request: GenerationRequest): Promise<ProviderResponse> {
    if (!this.config.apiKey || this.config.apiKey.trim().length === 0) {
      throw new ProviderConfigurationError(
        "OpenAI-compatible provider is selected (LLM_PROVIDER=openai_compatible) but OPENAI_COMPATIBLE_API_KEY is not set."
      );
    }

    const systemPrompt = buildSystemPrompt(request);
    const userPrompt = buildUserPrompt(request);

    const requestBody = JSON.stringify({
      model: this.config.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      // Many, but not all, OpenAI-compatible endpoints support this; it's
      // a hint, not a requirement — coerceProviderResponse() still
      // validates the parsed shape regardless of whether the endpoint
      // honored it.
      response_format: { type: "json_object" }
    });

    const url = new URL("chat/completions", ensureTrailingSlash(this.config.baseUrl)).toString();

    const { body } = await callProviderHttp({
      url,
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.config.apiKey}`
      },
      body: requestBody,
      timeoutMs: this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      fetchImpl: this.config.fetchImpl
    });

    const envelope = JSON.parse(body) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = envelope.choices?.[0]?.message?.content;
    if (!content) {
      throw new ProviderConfigurationError(
        "OpenAI-compatible response contained no message content."
      );
    }

    const parsed = parseProviderJson(content);
    return coerceProviderResponse(parsed, request.dialect);
  }
}

function ensureTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}
