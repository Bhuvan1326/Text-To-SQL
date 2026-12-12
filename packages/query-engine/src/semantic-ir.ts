import type { SemanticIR } from "@text-to-sql/shared";

export type { SemanticIR } from "@text-to-sql/shared";

export function emptyIr(): SemanticIR {
  return {
    intent: "unknown",
    entity: null,
    metric: null,
    sortDirection: null,
    limit: null,
    filters: [],
    groupBy: [],
    dateRange: null
  };
}

export function intentLabel(intent: SemanticIR["intent"]): string {
  const labels: Record<SemanticIR["intent"], string> = {
    filter: "filtering",
    sort: "sorting",
    top_n: "top-N ranking",
    bottom_n: "bottom-N ranking",
    aggregate: "aggregation",
    group: "grouping",
    count: "counting",
    avg_min_max: "average/min/max",
    date_range: "date-range filtering",
    join: "joining related tables",
    distinct: "distinct values",
    pagination: "pagination",
    group_comparison: "comparison between groups",
    unknown: "an unrecognized request"
  };
  return labels[intent];
}
