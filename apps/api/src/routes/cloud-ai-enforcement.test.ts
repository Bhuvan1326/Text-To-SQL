import { describe, expect, it } from "vitest";

import { isCloudGenerationBlocked, isCloudProvider } from "./query.js";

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
