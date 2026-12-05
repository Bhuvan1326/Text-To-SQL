import { describe, expect, it } from "vitest";

import { isCloudGenerationBlocked, isCloudProvider } from "./query.js";

/**
 * Regression coverage for the bug found alongside adding GET/PATCH
 * /api/settings: `cloudAiEnabled` was stored and returned to the client
 * but never actually checked before calling a real (cloud) LLM provider
 * — the toggle had no effect. Tested as pure logic (no running server,
 * no network call to a real provider) so it's fast and deterministic;
 * the end-to-end wiring (that the route actually calls this check before
 * generation) is covered by the full HTTP-level test in
 * tests/integration/query-workflow.test.ts's "Settings and cloud-AI
 * enforcement" suite, which runs with LLM_PROVIDER=mock and confirms the
 * check does NOT fire for a non-cloud provider.
 */
describe("isCloudProvider", () => {
  it.each([
    ["anthropic", true],
    ["openai_compatible", true],
    ["mock", false],
    ["ollama", false]
  ] as const)("classifies %s as cloud=%s", (provider, expected) => {
    expect(isCloudProvider(provider)).toBe(expected);
  });
});

describe("isCloudGenerationBlocked", () => {
  it("blocks a cloud provider when cloudAiEnabled is false", () => {
    expect(isCloudGenerationBlocked(false, "anthropic")).toBe(true);
    expect(isCloudGenerationBlocked(false, "openai_compatible")).toBe(true);
  });

  it("does not block a cloud provider when cloudAiEnabled is true", () => {
    expect(isCloudGenerationBlocked(true, "anthropic")).toBe(false);
    expect(isCloudGenerationBlocked(true, "openai_compatible")).toBe(false);
  });

  it("never blocks mock or ollama regardless of the cloudAiEnabled setting", () => {
    expect(isCloudGenerationBlocked(false, "mock")).toBe(false);
    expect(isCloudGenerationBlocked(false, "ollama")).toBe(false);
    expect(isCloudGenerationBlocked(true, "mock")).toBe(false);
    expect(isCloudGenerationBlocked(true, "ollama")).toBe(false);
  });
});
