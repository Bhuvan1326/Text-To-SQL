export interface MongoFindSpec {
  operation: "find";
  collection: string;
  filter?: Record<string, unknown>;
  projection?: Record<string, unknown>;
  sort?: Record<string, unknown>;
  limit?: number;
  skip?: number;
  cursor?: string;
}

export interface MongoAggregateSpec {
  operation: "aggregate";
  collection: string;
  pipeline: Array<Record<string, unknown>>;
}

export type MongoQuerySpec = MongoFindSpec | MongoAggregateSpec;
