import os from "node:os";
import { monitorEventLoopDelay } from "node:perf_hooks";

/**
 * Minimal in-process metrics registry (Phase 20 observability).
 *
 * Exposes Prometheus text exposition via GET /api/metrics. Labels are
 * restricted to low-cardinality operational dimensions (route pattern,
 * method, status class, dialect, provider name, result) — never session
 * IDs, user IDs, questions, SQL text, or row data.
 */

type Labels = Record<string, string>;

const BUCKETS_SECONDS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const MAX_LABEL_VALUE = 64;

function sanitizeLabelValue(value: string): string {
  const cleaned = value.replace(/[\\"\n]/g, " ").slice(0, MAX_LABEL_VALUE);
  return cleaned === "" ? "unknown" : cleaned;
}

function labelsKey(labels: Labels | undefined): string {
  if (!labels) return "";
  return Object.keys(labels)
    .sort()
    .map((k) => `${k}="${sanitizeLabelValue(labels[k] ?? "")}"`)
    .join(",");
}

function escapeHelp(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\n/g, " ");
}

interface CounterEntry {
  type: "counter";
  help: string;
  values: Map<string, number>;
}

interface HistogramEntry {
  type: "histogram";
  help: string;
  buckets: number[];
  counts: Map<string, number[]>;
  sums: Map<string, number>;
  countsTotal: Map<string, number>;
}

interface GaugeEntry {
  type: "gauge";
  help: string;
  values: Map<string, number>;
}

type MetricEntry = CounterEntry | HistogramEntry | GaugeEntry;

export class MetricsRegistry {
  private readonly metrics = new Map<string, MetricEntry>();
  private readonly eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
  private eventLoopDelayEnabled = false;

  private entry(name: string, help: string, type: MetricEntry["type"]): MetricEntry {
    let entry = this.metrics.get(name);
    if (!entry) {
      if (type === "counter") {
        entry = { type, help, values: new Map() };
      } else if (type === "gauge") {
        entry = { type, help, values: new Map() };
      } else {
        entry = {
          type,
          help,
          buckets: BUCKETS_SECONDS,
          counts: new Map(),
          sums: new Map(),
          countsTotal: new Map()
        };
      }
      this.metrics.set(name, entry);
    }
    return entry;
  }

  inc(name: string, labels?: Labels, by = 1): void {
    const entry = this.entry(name, name, "counter") as CounterEntry;
    const key = labelsKey(labels);
    entry.values.set(key, (entry.values.get(key) ?? 0) + by);
  }

  observe(name: string, seconds: number, labels?: Labels): void {
    const entry = this.entry(name, name, "histogram") as HistogramEntry;
    const key = labelsKey(labels);
    let bucketCounts = entry.counts.get(key);
    if (!bucketCounts) {
      bucketCounts = new Array(entry.buckets.length + 1).fill(0);
      entry.counts.set(key, bucketCounts);
    }
    // Prometheus `le` buckets are cumulative: record only into the smallest
    // bucket >= value; exposition sums cumulatively. Last slot is +Inf.
    const idx = entry.buckets.findIndex((b) => seconds <= b);
    bucketCounts[idx === -1 ? entry.buckets.length : idx]!++;
    entry.sums.set(key, (entry.sums.get(key) ?? 0) + seconds);
    entry.countsTotal.set(key, (entry.countsTotal.get(key) ?? 0) + 1);
  }

  set(name: string, value: number, labels?: Labels): void {
    const entry = this.entry(name, name, "gauge") as GaugeEntry;
    entry.values.set(labelsKey(labels), value);
  }

  /** Time an async function into a histogram; rethrows unchanged. */
  async timed<T>(name: string, labels: Labels | undefined, fn: () => Promise<T>): Promise<T> {
    const start = process.hrtime.bigint();
    try {
      return await fn();
    } finally {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      this.observe(name, seconds, labels);
    }
  }

  exposition(): string {
    this.recordResourceGauges();
    const lines: string[] = [];

    for (const [name, entry] of this.metrics) {
      lines.push(`# HELP ${name} ${escapeHelp(entry.help)}`);
      lines.push(`# TYPE ${name} ${entry.type}`);
      if (entry.type === "counter" || entry.type === "gauge") {
        for (const [key, value] of entry.values) {
          lines.push(`${name}${key ? `{${key}}` : ""} ${value}`);
        }
      } else {
        for (const [key, bucketCounts] of entry.counts) {
          const withLe = (le: string) =>
            `{${key ? `${key},` : ""}le="${le}"}`;
          const suffix = key ? `{${key}}` : "";
          let cumulative = 0;
          for (let i = 0; i < entry.buckets.length; i++) {
            cumulative += bucketCounts[i]!;
            lines.push(`${name}_bucket${withLe(String(entry.buckets[i]))} ${cumulative}`);
          }
          lines.push(`${name}_bucket${withLe("+Inf")} ${entry.countsTotal.get(key) ?? 0}`);
          lines.push(`${name}_sum${suffix} ${entry.sums.get(key) ?? 0}`);
          lines.push(`${name}_count${suffix} ${entry.countsTotal.get(key) ?? 0}`);
        }
      }
    }
    return lines.join("\n") + "\n";
  }

  private recordResourceGauges(): void {
    if (!this.eventLoopDelayEnabled) {
      this.eventLoopDelay.enable();
      this.eventLoopDelayEnabled = true;
    }
    const mem = process.memoryUsage();
    this.set("qp_process_resident_memory_bytes", mem.rss);
    this.set("qp_process_heap_used_bytes", mem.heapUsed);
    this.set("qp_nodejs_uptime_seconds", process.uptime());
    this.set("qp_system_load1", os.loadavg()[0] ?? 0);
    const p50 = this.eventLoopDelay.percentile(50) / 1e6;
    const p99 = this.eventLoopDelay.percentile(99) / 1e6;
    this.set("qp_nodejs_eventloop_delay_p50_ms", p50);
    this.set("qp_nodejs_eventloop_delay_p99_ms", p99);
    this.eventLoopDelay.reset();
  }
}
