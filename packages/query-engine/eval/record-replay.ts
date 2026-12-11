import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { LLMProvider } from "../src/llm-provider.js";
import type { GenerationRequest, ProviderResponse } from "../src/types.js";

export interface FixtureEntry {
  request: GenerationRequest;
  response: ProviderResponse;
  recordedAt: string;
}

export interface FixtureFile {
  version: 1;
  provider: string;
  createdAt: string;
  updatedAt: string;
  entries: Record<string, FixtureEntry>;
}

export class FixtureMissError extends Error {
  constructor(readonly requestHash: string) {
    super(
      `No recorded provider fixture for request hash ${requestHash}. ` +
        `Run the eval in record mode first (EVAL_PROVIDER=record:<inner>).`
    );
    this.name = "FixtureMissError";
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

export function hashRequest(request: GenerationRequest): string {
  return createHash("sha256").update(stableStringify(request)).digest("hex");
}

export class FixtureStore {
  readonly provider: string;
  private entries = new Map<string, FixtureEntry>();
  private dirty = false;

  constructor(
    readonly filePath: string,
    provider: string
  ) {
    this.provider = provider;
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, "utf8")) as FixtureFile;
      if (parsed.version !== 1) {
        throw new Error(`Unsupported fixture version ${parsed.version} in ${filePath}`);
      }
      for (const [hash, entry] of Object.entries(parsed.entries ?? {})) {
        this.entries.set(hash, entry);
      }
    }
  }

  get(hash: string): FixtureEntry | undefined {
    return this.entries.get(hash);
  }

  set(hash: string, entry: FixtureEntry): void {
    this.entries.set(hash, entry);
    this.dirty = true;
  }

  get size(): number {
    return this.entries.size;
  }

  save(): void {
    if (!this.dirty) return;
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    const existing: Partial<FixtureFile> = existsSync(this.filePath)
      ? (JSON.parse(readFileSync(this.filePath, "utf8")) as FixtureFile)
      : {};
    const file: FixtureFile = {
      version: 1,
      provider: this.provider,
      createdAt: existing.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      entries: Object.fromEntries(
        [...this.entries.entries()].sort(([a], [b]) => a.localeCompare(b))
      )
    };
    writeFileSync(this.filePath, JSON.stringify(file, null, 2) + "\n", "utf8");
    this.dirty = false;
  }
}

export class RecordingProvider implements LLMProvider {
  readonly name: string;

  constructor(
    private readonly inner: LLMProvider,
    private readonly store: FixtureStore,
    private readonly counters?: ProviderCallStats
  ) {
    this.name = `record:${inner.name}`;
  }

  async generate(request: GenerationRequest): Promise<ProviderResponse> {
    this.counters?.record(request);
    const hash = hashRequest(request);
    const cached = this.store.get(hash);
    if (cached) return cached.response;
    const response = await this.inner.generate(request);
    this.store.set(hash, {
      request,
      response,
      recordedAt: new Date().toISOString()
    });
    this.store.save();
    return response;
  }
}

export class ReplayProvider implements LLMProvider {
  readonly name = "replay";
  hits = 0;
  misses = 0;

  constructor(
    private readonly store: FixtureStore,
    private readonly counters?: ProviderCallStats
  ) {}

  async generate(request: GenerationRequest): Promise<ProviderResponse> {
    this.counters?.record(request);
    const hash = hashRequest(request);
    const entry = this.store.get(hash);
    if (!entry) {
      this.misses += 1;
      throw new FixtureMissError(hash);
    }
    this.hits += 1;
    return entry.response;
  }
}

export class CountingProvider implements LLMProvider {
  readonly name: string;

  constructor(
    private readonly inner: LLMProvider,
    private readonly counters: ProviderCallStats
  ) {
    this.name = inner.name;
  }

  generate(request: GenerationRequest): Promise<ProviderResponse> {
    this.counters.record(request);
    return this.inner.generate(request);
  }
}

export interface ProviderCallStats {
  calls: number;
  retries: number;
  record(request: GenerationRequest): void;
}

export function createCallStats(): ProviderCallStats {
  return {
    calls: 0,
    retries: 0,
    record(request: GenerationRequest) {
      this.calls += 1;
      if (request.correctionContext && request.correctionContext.length > 0) {
        this.retries += 1;
      }
    }
  };
}
