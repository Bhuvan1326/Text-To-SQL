import type { RemoteConnectionConfig, RemoteDialectId } from "@text-to-sql/shared";

import type { RemoteDatabaseAdapter, RemoteConnection } from "./adapter-interface.js";
import { MongoAdapter } from "./mongodb/adapter.js";
import { MysqlAdapter } from "./mysql/adapter.js";
import { OracleAdapter } from "./oracle/adapter.js";
import { PostgresAdapter } from "./postgresql/adapter.js";
import { SqlServerAdapter } from "./sqlserver/adapter.js";

const adapters: Record<RemoteDialectId, RemoteDatabaseAdapter> = {
  postgresql: new PostgresAdapter(),
  mysql: new MysqlAdapter(),
  oracle: new OracleAdapter(),
  mssql: new SqlServerAdapter(),
  mongodb: new MongoAdapter()
};

export function getRemoteAdapter(dialect: RemoteDialectId): RemoteDatabaseAdapter {
  const adapter = adapters[dialect];
  if (!adapter) {
    throw new Error(`No remote adapter registered for dialect '${dialect}'`);
  }
  return adapter;
}

export function getRemoteAdapterFor<C extends RemoteConnectionConfig>(
  config: C
): RemoteDatabaseAdapter<C, RemoteConnection> {
  return getRemoteAdapter(config.dialect) as RemoteDatabaseAdapter<C, RemoteConnection>;
}
