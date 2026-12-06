import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { InMemoryMetadataStore, type MetadataStore } from "../store/metadata-store.js";

declare module "fastify" {
  interface FastifyInstance {
    store: MetadataStore;
  }
}

const storePlugin: FastifyPluginAsync = async (app) => {
  app.decorate("store", new InMemoryMetadataStore());
};

export default fp(storePlugin, { name: "store" });
