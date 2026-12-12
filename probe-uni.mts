import { MockLLMProvider } from "./packages/query-engine/src/mock-llm-provider.js";
import { generateQuery } from "./packages/query-engine/src/query-generator.js";
import { sampleSchema } from "./packages/query-engine/src/test-fixtures.js";
const provider = new MockLLMProvider();
for (const q of [
  "Show employees in 北京",
  "Show students named 李明",
  "Show transactions of type 'credit'"
]) {
  const { result } = await generateQuery({
    question: q, inputLanguage: "en", outputLanguage: "en",
    dialect: "mssql", schema: sampleSchema, provider,
    approvedSensitiveColumns: new Set()
  });
  console.log("Q:", q, "->", result.status, "|", (result.query ?? result.clarification ?? "").slice(0, 200));
}
process.exit(0);
