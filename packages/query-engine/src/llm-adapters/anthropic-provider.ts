import {
  coerceProviderResponse,
  parseProviderJson,
  ProviderConfigurationError,
  type LLMProvider
} from "../llm-provider.js";
import { buildSystemPrompt, buildUserPrompt } from "../prompt-builder.js";
import type { GenerationRequest, ProviderResponse } from "../types.js";

import { callProviderHttp, type FetchLike } from "./http-client.js";

export interface AnthropicProviderConfig {
  apiKey: string | undefined;
  model: string;
  /** Defaults to the real Anthropic API; overridable so tests can point at a local double. */
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

const ANTHROPIC_API_VERSION = "2023-06-01";
const DEFAULT_BASE_URL = "https://api.anthropic.com/v1/messages";
const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * Real Anthropic Claude adapter. Constructing this class does NOT
 * validate configuration — that happens on first `generate()` call, and
 * a missing API key throws `ProviderConfigurationError` rather than
 * silently returning a mock/empty response (this is the exact failure
 * mode found and fixed in docs/REMAINING_IMPLEMENTATION_AUDIT.md §2:
 * selecting "anthropic" must actually call Anthropic or fail clearly,
 * never silently fall back to MockLLMProvider).
 *
 * No API key or other secret is ever logged — see the redaction config
 * in apps/api/src/server.ts, and note this class never calls `console.*`
 * itself.
 */
export class AnthropicProvider implements LLMProvider {
  readonly name = "anthropic";

  constructor(private readonly config: AnthropicProviderConfig) {}

  async generate(request: GenerationRequest): Promise<ProviderResponse> {
    if (!this.config.apiKey || this.config.apiKey.trim().length === 0) {
      throw new ProviderConfigurationError(
        "Anthropic provider is selected (LLM_PROVIDER=anthropic) but ANTHROPIC_API_KEY is not set."
      );
    }

    const systemPrompt = buildSystemPrompt(request);
    const userPrompt = buildUserPrompt(request);

    const requestBody = JSON.stringify({
      model: this.config.model,
      max_tokens: 1024,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }]
    });

    const { body } = await callProviderHttp({
      url: this.config.baseUrl ?? DEFAULT_BASE_URL,
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.config.apiKey,
        "anthropic-version": ANTHROPIC_API_VERSION
      },
      body: requestBody,
      timeoutMs: this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      fetchImpl: this.config.fetchImpl
    });

    const envelope = JSON.parse(body) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const textBlock = envelope.content?.find(
      (block) => block.type === "text" && typeof block.text === "string"
    );
    if (!textBlock?.text) {
      throw new ProviderConfigurationError("Anthropic response contained no text content block.");
    }

    const parsed = parseProviderJson(textBlock.text);
    return coerceProviderResponse(parsed, request.dialect);
  }
}
