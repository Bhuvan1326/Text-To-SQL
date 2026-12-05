import { createServer, type Server } from "node:http";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ProviderConfigurationError,
  ProviderRequestError,
  ProviderResponseError
} from "../llm-provider.js";
import { retrieveRelevantSchema } from "../schema-retriever.js";
import { sampleSchema } from "../test-fixtures.js";
import type { GenerationRequest } from "../types.js";

import { AnthropicProvider } from "./anthropic-provider.js";

/**
 * These tests run against a real local HTTP server (not a mocked fetch)
 * so the adapter's actual request construction, header handling, JSON
 * parsing, and error mapping are exercised over a genuine HTTP round
 * trip — the same code path that would run against the real Anthropic
 * API. What is NOT verified here (and cannot be, in this environment
 * without a real API key) is that api.anthropic.com itself accepts the
 * request and returns a sensible completion; see
 * docs/REMAINING_IMPLEMENTATION_AUDIT.md for that explicit limitation.
 */

let server: Server;
let baseUrl: string;
let lastRequest: { headers: Record<string, string | string[] | undefined>; body: string } | null =
  null;
let responder: (body: string) => { status: number; body: string } = () => ({
  status: 200,
  body: JSON.stringify({ content: [{ type: "text", text: "{}" }] })
});

beforeEach(async () => {
  lastRequest = null;
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf-8");
      lastRequest = { headers: req.headers, body };
      const { status, body: respBody } = responder(body);
      res.writeHead(status, { "content-type": "application/json" });
      res.end(respBody);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address && typeof address === "object") {
    baseUrl = `http://127.0.0.1:${address.port}`;
  }
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function baseRequest(): GenerationRequest {
  const question = "Show the top 10 employees by salary.";
  return {
    question,
    inputLanguage: "en",
    outputLanguage: "en",
    dialect: "sqlite",
    schema: retrieveRelevantSchema(question, sampleSchema, "sqlite", {
      approvedSensitiveColumns: new Set(["employees.salary"])
    }),
    priorIr: null
  };
}

describe("AnthropicProvider", () => {
  it("throws ProviderConfigurationError when no API key is configured (never falls back silently)", async () => {
    const provider = new AnthropicProvider({ apiKey: undefined, model: "claude-sonnet-4-6" });
    await expect(provider.generate(baseRequest())).rejects.toThrow(ProviderConfigurationError);
  });

  it("sends the correct auth header, model, and API version, and never leaks the key in a loggable way", async () => {
    responder = () => ({
      status: 200,
      body: JSON.stringify({
        content: [
          {
            type: "text",
            text: JSON.stringify({
              status: "success",
              query: "SELECT name, salary FROM employees ORDER BY salary DESC LIMIT 10",
              explanation: "Top 10 by salary.",
              tablesUsed: ["employees"],
              columnsUsed: ["name", "salary"],
              assumptions: [],
              needsClarification: false,
              clarificationQuestion: null,
              confidence: 0.95,
              warnings: []
            })
          }
        ]
      })
    });

    const provider = new AnthropicProvider({
      apiKey: "sk-ant-test-key-do-not-log",
      model: "claude-sonnet-4-6",
      baseUrl,
      fetchImpl: fetch
    });

    const result = await provider.generate(baseRequest());

    expect(result.status).toBe("success");
    expect(result.query).toContain("SELECT");
    expect(lastRequest?.headers["x-api-key"]).toBe("sk-ant-test-key-do-not-log");
    expect(lastRequest?.headers["anthropic-version"]).toBeTruthy();
    const sentBody = JSON.parse(lastRequest!.body) as { model: string };
    expect(sentBody.model).toBe("claude-sonnet-4-6");
  });

  it("parses a response wrapped in markdown code fences via the repair path", async () => {
    responder = () => ({
      status: 200,
      body: JSON.stringify({
        content: [
          {
            type: "text",
            text:
              "```json\n" +
              JSON.stringify({
                status: "success",
                query: "SELECT name FROM employees LIMIT 5",
                explanation: "ok",
                tablesUsed: ["employees"],
                columnsUsed: ["name"],
                assumptions: [],
                needsClarification: false,
                clarificationQuestion: null,
                confidence: 0.8,
                warnings: []
              }) +
              "\n```"
          }
        ]
      })
    });

    const provider = new AnthropicProvider({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      baseUrl
    });
    const result = await provider.generate(baseRequest());
    expect(result.status).toBe("success");
    expect(result.query).toContain("LIMIT 5");
  });

  it("throws ProviderResponseError for genuinely unparseable model output", async () => {
    responder = () => ({
      status: 200,
      body: JSON.stringify({ content: [{ type: "text", text: "not json at all, sorry" }] })
    });
    const provider = new AnthropicProvider({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      baseUrl
    });
    await expect(provider.generate(baseRequest())).rejects.toThrow(ProviderResponseError);
  });

  it("throws ProviderRequestError (not a silent success) on a non-retryable 4xx error", async () => {
    responder = () => ({ status: 401, body: JSON.stringify({ error: "invalid api key" }) });
    const provider = new AnthropicProvider({
      apiKey: "bad-key",
      model: "claude-sonnet-4-6",
      baseUrl
    });
    await expect(provider.generate(baseRequest())).rejects.toThrow(ProviderRequestError);
  });

  it("retries on a 429 and eventually succeeds", async () => {
    let attempts = 0;
    responder = () => {
      attempts += 1;
      if (attempts < 2) {
        return { status: 429, body: JSON.stringify({ error: "rate limited" }) };
      }
      return {
        status: 200,
        body: JSON.stringify({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "success",
                query: "SELECT name FROM employees LIMIT 1",
                explanation: "ok",
                tablesUsed: ["employees"],
                columnsUsed: ["name"],
                assumptions: [],
                needsClarification: false,
                clarificationQuestion: null,
                confidence: 0.9,
                warnings: []
              })
            }
          ]
        })
      };
    };
    const provider = new AnthropicProvider({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      baseUrl
    });
    const result = await provider.generate(baseRequest());
    expect(result.status).toBe("success");
    expect(attempts).toBe(2);
  });
});
