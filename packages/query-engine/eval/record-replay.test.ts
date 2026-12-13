import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { GenerationRequest, ProviderResponse } from "../src/types.js";

import { resolveEvalProvider } from "./provider-factory.js";
import {
  FixtureMissError,
  FixtureStore,
  RecordingProvider,
  ReplayProvider,
  createCallStats,
  hashRequest
} from "./record-replay.js";

const tmpDirs: string[] = [];
function tmpFile(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "qp-fixtures-"));
  tmpDirs.push(dir);
  return path.join(dir, "fixtures.json");
}

afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function request(overrides: Partial<GenerationRequest> = {}): GenerationRequest {
  return {
    question: "Show total revenue by region.",
    inputLanguage: "en",
    outputLanguage: "en",
    dialect: "sqlite",
    schema: {
      dialect: "sqlite",
      tables: [
        {
          name: "orders",
          columns: [
            { name: "id", type: "INTEGER", nullable: false, primaryKey: true },
            { name: "total", type: "REAL", nullable: true, primaryKey: false }
          ],
          foreignKeys: []
        }
      ],
      excludedSensitiveColumns: []
    },
    priorIr: null,
    planHint: null,
    ...overrides
  };
}

function response(overrides: Partial<ProviderResponse> = {}): ProviderResponse {
  return {
    status: "success",
    dialect: "sqlite",
    queryType: "SELECT",
    query: "SELECT region, SUM(total) FROM orders GROUP BY region",
    explanation: null,
    tablesUsed: ["orders"],
    columnsUsed: ["total", "region"],
    assumptions: [],
    needsClarification: false,
    clarificationQuestion: null,
    confidence: 0.9,
    warnings: [],
    ir: null,
    ...overrides
  };
}

describe("hashRequest", () => {
  it("is deterministic regardless of object key order", () => {
    const a = request();
    const b = request({
      schema: {
        excludedSensitiveColumns: [],
        tables: a.schema.tables,
        dialect: "sqlite"
      }
    });
    expect(hashRequest(a)).toBe(hashRequest(b));
  });

  it("changes when correctionContext differs (retry gets its own entry)", () => {
    const base = request();
    const retry = request({ correctionContext: ["missing GROUP BY"] });
    expect(hashRequest(base)).not.toBe(hashRequest(retry));
  });
});

describe("FixtureStore", () => {
  it("round-trips entries through disk", async () => {
    const file = tmpFile();
    const store = new FixtureStore(file, "test-provider");
    const req = request();
    const hash = hashRequest(req);
    store.set(hash, { request: req, response: response(), recordedAt: new Date().toISOString() });
    store.save();

    const reloaded = new FixtureStore(file, "test-provider");
    expect(reloaded.get(hash)?.response.query).toContain("SUM(total)");
    expect(reloaded.size).toBe(1);
  });

  it("never persists credentials or connection details", async () => {
    const file = tmpFile();
    const store = new FixtureStore(file, "ollama:test");
    const stats = createCallStats();
    const inner = {
      name: "fake",
      generate: async () => response()
    };
    const recorder = new RecordingProvider(inner, store, stats);
    await recorder.generate(request());
    store.save();

    const raw = readFileSync(file, "utf8");
    expect(raw).not.toMatch(/api[_-]?key|password|secret|baseUrl|localhost:11434/i);
    const parsed = JSON.parse(raw);
    expect(parsed.provider).toBe("ollama:test");
    expect(Object.keys(parsed.entries)).toHaveLength(1);
  });
});

describe("RecordingProvider / ReplayProvider", () => {
  it("records live responses and replays them without calling the inner provider", async () => {
    const file = tmpFile();
    const store = new FixtureStore(file, "fake");
    let liveCalls = 0;
    const inner = {
      name: "fake",
      generate: async () => {
        liveCalls += 1;
        // eslint-disable-next-line no-restricted-syntax -- canned fixture SQL, not user query building
        return response({ query: `SELECT ${liveCalls}` });
      }
    };
    const stats = createCallStats();
    const recorder = new RecordingProvider(inner, store, stats);

    const req = request();
    const first = await recorder.generate(req);
    expect(first.query).toBe("SELECT 1");
    store.save();

    const replayStore = new FixtureStore(file, "fake");
    const replayer = new ReplayProvider(replayStore, stats);
    const second = await replayer.generate(req);
    expect(second.query).toBe("SELECT 1");
    expect(liveCalls).toBe(1);
    expect(replayer.hits).toBe(1);
    expect(stats.calls).toBe(2);
  });

  it("throws FixtureMissError on replay of an unrecorded request", async () => {
    const store = new FixtureStore(tmpFile(), "fake");
    const replayer = new ReplayProvider(store);
    await expect(replayer.generate(request())).rejects.toBeInstanceOf(FixtureMissError);
    expect(replayer.misses).toBe(1);
  });

  it("counts retries via correctionContext", async () => {
    const stats = createCallStats();
    const inner = { name: "fake", generate: async () => response() };
    const recorder = new RecordingProvider(inner, new FixtureStore(tmpFile(), "fake"), stats);
    await recorder.generate(request());
    await recorder.generate(request({ correctionContext: ["issue"] }));
    expect(stats.calls).toBe(2);
    expect(stats.retries).toBe(1);
  });
});

describe("resolveEvalProvider", () => {
  it("defaults to the mock provider", () => {
    const resolved = resolveEvalProvider(undefined, {});
    expect(resolved.label).toBe("mock");
    expect(resolved.fixtureStore).toBeUndefined();
  });

  it("resolves ollama with env-driven model label", () => {
    const resolved = resolveEvalProvider("ollama", {
      OLLAMA_MODEL: "qwen2.5-coder:7b",
      OLLAMA_BASE_URL: "http://localhost:11434"
    });
    expect(resolved.label).toBe("ollama:qwen2.5-coder:7b");
  });

  it("resolves anthropic with env-driven model label", () => {
    const resolved = resolveEvalProvider("anthropic", {
      ANTHROPIC_MODEL: "claude-sonnet-4-6",
      ANTHROPIC_API_KEY: "test-key"
    });
    expect(resolved.label).toBe("anthropic:claude-sonnet-4-6");
  });

  it("wraps record:<inner> with a model-specific fixture path", () => {
    const resolved = resolveEvalProvider("record:ollama", {
      OLLAMA_MODEL: "qwen2.5-coder:7b",
      OLLAMA_BASE_URL: "http://localhost:11434",
      EVAL_FIXTURES: undefined
    });
    expect(resolved.label).toBe("record:ollama:qwen2.5-coder:7b");
    expect(resolved.fixtureStore?.filePath).toContain("ollama-qwen2.5-coder-7b.json");
    expect(typeof resolved.finalize).toBe("function");
  });

  it("resolves replay:<inner> to the same fixture file record wrote", () => {
    const env = { OLLAMA_MODEL: "qwen2.5-coder:7b", OLLAMA_BASE_URL: "http://localhost:11434" };
    const recorded = resolveEvalProvider("record:ollama", env);
    const replayed = resolveEvalProvider("replay:ollama", env);
    expect(replayed.fixtureStore?.filePath).toBe(recorded.fixtureStore?.filePath);
    expect(replayed.label).toBe("replay:ollama:qwen2.5-coder:7b");
  });
});
