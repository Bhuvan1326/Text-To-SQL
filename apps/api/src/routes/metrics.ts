import type { FastifyPluginAsync } from "fastify";

/**
 * Prometheus text exposition endpoint. Contains only low-cardinality
 * operational counters/gauges — no session IDs, users, queries, or rows.
 * Restrict at the reverse proxy if public exposure is undesirable.
 */
const metricsRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/metrics", async (_request, reply) => {
    app.metrics.set("qp_db_connections_active", app.connections.activeCount);
    app.metrics.set("qp_db_connections_limit", app.connections.capacity);
    reply
      .header("content-type", "text/plain; version=0.0.4; charset=utf-8")
      .send(app.metrics.exposition());
  });
};

export default metricsRoutes;
