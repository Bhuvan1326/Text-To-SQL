import { createServer, type Server } from "node:http";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ProviderRequestError } from "../llm-provider.js";
import { retrieveRelevantSchema } from "../schema-retriever.js";
import { sampleSchema } from "../test-fixtures.js";
import type { GenerationRequest } from "../types.js";

import { OllamaProvider } from "./ollama-provider.js";

let server: Server;
let baseUrl: string;
let lastRequest: {
  headers: Record<string, string | string[] | undefined>;
  url?: string;
  body: string;
} | null = null;
let responder: (body: string) => { status: number; body: string } = () => ({
  status: 200,
  body: JSON.stringify({ response: "{}" })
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

describe("OllamaProvider", () => {
  it("requires no API key — only a base URL — and calls /api/generate", async () => {
    responder = () => ({
      status: 200,
      body: JSON.stringify({
        response: JSON.stringify({
          status: "success",
          query: "SELECT name FROM employees LIMIT 10",
          explanation: "ok",
          tablesUsed: ["employees"],
          columnsUsed: ["name"],
          assumptions: [],
          needsClarification: false,
          clarificationQuestion: null,
          confidence: 0.85,
          warnings: []
        })
      })
    });

    const provider = new OllamaProvider({ model: "llama3.1", baseUrl });
    const result = await provider.generate(baseRequest());

    expect(result.status).toBe("success");
    expect(lastRequest?.url).toContain("/api/generate");
    expect(lastRequest?.headers.authorization).toBeUndefined();
    const sentBody = JSON.parse(lastRequest!.body) as { model: string; stream: boolean };
    expect(sentBody.model).toBe("llama3.1");
    expect(sentBody.stream).toBe(false);
  });

  it("throws ProviderRequestError when the local Ollama server is unreachable (connection refused)", async () => {
    const provider = new OllamaProvider({ model: "llama3.1", baseUrl: "http://127.0.0.1:1" });
    await expect(provider.generate(baseRequest())).rejects.toThrow(ProviderRequestError);
  });
});
