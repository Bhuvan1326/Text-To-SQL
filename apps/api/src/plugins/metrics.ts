import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";

import { MetricsRegistry } from "../lib/metrics.js";

declare module "fastify" {
  interface FastifyInstance {
    metrics: MetricsRegistry;
  }
}

const metricsPlugin: FastifyPluginAsync = async (app) => {
  app.decorate("metrics", new MetricsRegistry());

  app.addHook("onResponse", (request, reply, done) => {
    const route = request.routeOptions?.url;
    // Skip self-scrape noise; unmatched requests share one low-cardinality label.
    if (route === "/api/metrics") {
      done();
      return;
    }
    const routeLabel = route ?? "unmatched";
    const method = request.method;
    const statusClass = `${Math.floor(reply.statusCode / 100)}xx`;
    app.metrics.inc("qp_http_requests_total", {
      method,
      route: routeLabel,
      status_class: statusClass
    });
    const elapsed = reply.elapsedTime / 1000;
    app.metrics.observe("qp_http_request_duration_seconds", elapsed, {
      method,
      route: routeLabel
    });
    done();
  });
};

export default fp(metricsPlugin, { name: "metrics" });
