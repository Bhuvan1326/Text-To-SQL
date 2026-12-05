import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { InMemoryMetadataStore, type MetadataStore } from "../store/metadata-store.js";

declare module "fastify" {
  interface FastifyInstance {
    store: MetadataStore;
  }
}

/**
 * See docs/PHASE_3_QUERY_ENGINE_PROGRESS.md decision log: this is an
 * in-memory store for the current build (no reachable Postgres in this
 * environment). Swapping to a Postgres-backed MetadataStore implementation
 * later requires touching only this plugin, not any route.
 */
const storePlugin: FastifyPluginAsync = async (app) => {
  app.decorate("store", new InMemoryMetadataStore());
};

export default fp(storePlugin, { name: "store" });
