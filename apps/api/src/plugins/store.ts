import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { runMigrations } from "../db/migrate.js";
import { InMemoryMetadataStore, type MetadataStore } from "../store/metadata-store.js";
import { PostgresMetadataStore } from "../store/postgres-store.js";

declare module "fastify" {
  interface FastifyInstance {
    store: MetadataStore;
  }
}

const storePlugin: FastifyPluginAsync = async (app) => {
  if (app.config.METADATA_STORE === "postgres") {
    const result = await runMigrations(app.pg);
    app.log.info(
      { applied: result.applied, skipped: result.skipped.length },
      "metadata store migrations complete"
    );
    app.decorate("store", new PostgresMetadataStore(app.pg));
  } else {
    app.decorate("store", new InMemoryMetadataStore());
  }
};

export default fp(storePlugin, {
  name: "store",
  dependencies: ["config", "postgres"]
});
