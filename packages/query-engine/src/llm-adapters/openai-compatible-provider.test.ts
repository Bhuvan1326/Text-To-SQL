import { createServer, type Server } from "node:http";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ProviderConfigurationError, ProviderRequestError } from "../llm-provider.js";
import { retrieveRelevantSchema } from "../schema-retriever.js";
import { sampleSchema } from "../test-fixtures.js";
import type { GenerationRequest } from "../types.js";

import { OpenAiCompatibleProvider } from "./openai-compatible-provider.js";

let server: Server;
let baseUrl: string;
let lastRequest: {
  headers: Record<string, string | string[] | undefined>;
  url?: string;
  body: string;
} | null = null;
let responder: (body: string) => { status: number; body: string } = () => ({
  status: 200,
  body: JSON.stringify({ choices: [{ message: { content: "{}" } }] })
});

beforeEach(async () => {
  lastRequest = null;
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf-8");
      lastRequest = { headers: req.headers, url: req.url, body };
      const { status, body: respBody } = responder(body);
      res.writeHead(status, { "content-type": "application/json" });
      res.end(respBody);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address && typeof address === "object") baseUrl = `http://127.0.0.1:${address.port}`;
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

describe("OpenAiCompatibleProvider", () => {
  it("throws ProviderConfigurationError when no API key is configured", async () => {
    const provider = new OpenAiCompatibleProvider({
      apiKey: undefined,
      model: "gpt-4o-mini",
      baseUrl: "http://example.invalid"
    });
    await expect(provider.generate(baseRequest())).rejects.toThrow(ProviderConfigurationError);
  });

  it("hits the /chat/completions path with a Bearer token against a non-OpenAI base URL", async () => {
    responder = () => ({
      status: 200,
      body: JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                status: "success",
                query: "SELECT name FROM employees LIMIT 10",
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
          }
        ]
      })
    });

    // Proves no OpenAI-specific hard-coding: baseUrl is a local, non-OpenAI endpoint.
    const provider = new OpenAiCompatibleProvider({
      apiKey: "sk-test",
      model: "llama-3-70b-instruct",
      baseUrl
    });
    const result = await provider.generate(baseRequest());

    expect(result.status).toBe("success");
    expect(lastRequest?.url).toContain("/chat/completions");
    expect(lastRequest?.headers.authorization).toBe("Bearer sk-test");
    const sentBody = JSON.parse(lastRequest!.body) as { model: string };
    expect(sentBody.model).toBe("llama-3-70b-instruct");
  });

  it("throws ProviderRequestError on a 500 after retries are exhausted", async () => {
    responder = () => ({ status: 500, body: JSON.stringify({ error: "internal error" }) });
    const provider = new OpenAiCompatibleProvider({
      apiKey: "sk-test",
      model: "gpt-4o-mini",
      baseUrl
    });
    await expect(provider.generate(baseRequest())).rejects.toThrow(ProviderRequestError);
  });
});
