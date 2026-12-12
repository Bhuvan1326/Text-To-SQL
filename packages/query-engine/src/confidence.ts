import type { SemanticIR } from "@text-to-sql/shared";

export interface ConfidenceInput {
  schemaProvided: boolean;
  ir: SemanticIR | null;
  inferredIdentifiers?: string[];
  semanticPassed: boolean | null;
}

export function computeConfidence(input: ConfidenceInput): number | null {
  const { schemaProvided, ir, inferredIdentifiers = [], semanticPassed } = input;
  if (!ir) return null;

  let score = schemaProvided ? 0.45 : 0.22;

  if (ir.entity) score += 0.15;
  else score -= 0.15;

  const needsMetric = [
    "avg_min_max",
    "group",
    "group_comparison",
    "top_n",
    "bottom_n",
    "aggregate"
  ].includes(ir.intent);
  if (needsMetric) {
    score += ir.metric ? 0.08 : -0.08;
  } else {
    score += 0.05;
  }

  if (ir.filters.length > 0) score += 0.03;
  if (ir.groupBy.length > 0) score += 0.03;

  if (!schemaProvided && inferredIdentifiers.length > 0) score -= 0.15;

  const inferredJoins = (ir.joins ?? []).filter((j) => j.inferred).length;
  score -= Math.min(0.3, inferredJoins * 0.1);

  if (semanticPassed === true) score += 0.15;
  if (semanticPassed === false) score = Math.min(score, 0.35);

  return Math.min(0.97, Math.max(0.05, Math.round(score * 100) / 100));
}
