/* eslint-disable no-console -- CLI load-test tool: stdout is the report channel */
// QueryPilot controlled load/concurrency test.
//
//   npx tsx tests/load/load-test.mts --base http://localhost --users 5 --duration 60
//   npx tsx tests/load/load-test.mts --base http://localhost --scenario ratelimit --users 1 --requests 40
//   npx tsx tests/load/load-test.mts --base http://localhost --scenario auth --users 10 --requests 30
//
// Scenarios:
//   generate  — schema-free query generation (default; paced under the
//               20 req/min per-session rate limit unless --flood)
//   mixed     — sessions + generate + validate + history reads
//   ratelimit — single session bursts past the per-session limit; counts 429s
//   auth      — register/login/logout bursts against the 10/min auth limit
//
// Records throughput, latency percentiles, status histogram. Pair with
// `docker stats` and GET /api/metrics for resource/pool evidence.

interface Options {
  base: string;
  users: number;
  duration: number; // seconds, generate/mixed
  requests: number; // total per user for ratelimit/auth
  scenario: string;
  flood: boolean; // ignore pacing (expect 429s)
}

function parseArgs(): Options {
  const args = process.argv.slice(2);
  const get = (k: string, d: string) => {
    const i = args.indexOf(`--${k}`);
    return i >= 0 ? args[i + 1]! : d;
  };
  return {
    base: get("base", "http://localhost").replace(/\/$/, ""),
    users: Number(get("users", "5")),
    duration: Number(get("duration", "60")),
    requests: Number(get("requests", "40")),
    scenario: get("scenario", "generate"),
    flood: args.includes("--flood")
  };
}

interface Sample {
  ms: number;
  status: number;
}

const samples: Sample[] = [];
const statusHist = new Map<number, number>();

async function call(
  base: string,
  method: string,
  path: string,
  body?: unknown,
  cookie?: string
): Promise<{ status: number; ms: number; json?: any }> {
  const t0 = performance.now();
  try {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000)
    });
    const ms = performance.now() - t0;
    let json: any;
    try {
      json = await res.json();
    } catch {
      /* non-json */
    }
    return { status: res.status, ms, json };
  } catch (err) {
    return { status: 0, ms: performance.now() - t0 };
  }
}

function record(r: { status: number; ms: number }) {
  samples.push({ ms: r.ms, status: r.status });
  statusHist.set(r.status, (statusHist.get(r.status) ?? 0) + 1);
}

async function createSession(base: string): Promise<string | null> {
  const r = await call(base, "POST", "/api/sessions", {});
  return r.json?.data?.sessionId ?? null;
}

const QUESTION = "Show the top 5 employees by salary.";

async function genOnce(base: string, sessionId: string) {
  return call(base, "POST", "/api/query/generate", {
    sessionId,
    dialect: "postgresql",
    inputLanguage: "en",
    outputLanguage: "en",
    question: QUESTION
  });
}

async function scenarioGenerate(opts: Options) {
  const sessions: string[] = [];
  for (let i = 0; i < opts.users; i++) {
    const s = await createSession(opts.base);
    if (!s) throw new Error("session creation failed — is the API up?");
    sessions.push(s);
  }
  console.log(`sessions ready: ${sessions.length}`);

  // Pace each virtual user just under the 20/min generate limit (~3.2s) unless flooding.
  const interval = opts.flood ? 0 : 3_200;
  const deadline = Date.now() + opts.duration * 1000;
  const workers = sessions.map(async (sid, idx) => {
    // stagger starts
    await new Promise((r) => setTimeout(r, idx * 120));
    while (Date.now() < deadline) {
      const t0 = performance.now();
      const r = await genOnce(opts.base, sid);
      record(r);
      const elapsed = performance.now() - t0;
      const wait = Math.max(0, interval - elapsed);
      if (wait > 0) await new Promise((r2) => setTimeout(r2, wait));
    }
  });
  await Promise.all(workers);
}

async function scenarioMixed(opts: Options) {
  const sessions: string[] = [];
  for (let i = 0; i < opts.users; i++) sessions.push((await createSession(opts.base))!);
  const deadline = Date.now() + opts.duration * 1000;
  const workers = sessions.map(async (sid, idx) => {
    await new Promise((r) => setTimeout(r, idx * 150));
    let n = 0;
    while (Date.now() < deadline) {
      n++;
      if (n % 4 === 0) record(await call(opts.base, "GET", `/api/sessions/${sid}`));
      else if (n % 4 === 1) record(await genOnce(opts.base, sid));
      else if (n % 4 === 2)
        record(
          await call(opts.base, "POST", "/api/query/validate", {
            sessionId: sid,
            dialect: "postgresql",
            query: "SELECT id, name FROM employees LIMIT 5"
          })
        );
      else record(await call(opts.base, "GET", "/api/history?sessionId=" + sid));
      await new Promise((r) => setTimeout(r, 400));
    }
  });
  await Promise.all(workers);
}

async function scenarioRatelimit(opts: Options) {
  const sid = await createSession(opts.base);
  if (!sid) throw new Error("session creation failed");
  const perUser = Math.ceil(opts.requests / opts.users);
  const workers = Array.from({ length: opts.users }, async () => {
    for (let i = 0; i < perUser; i++) {
      record(await genOnce(opts.base, sid)); // same session → shared bucket
      await new Promise((r) => setTimeout(r, 50));
    }
  });
  await Promise.all(workers);
}

async function scenarioAuth(opts: Options) {
  const stamp = Date.now();
  const workers = Array.from({ length: opts.users }, async (_, u) => {
    for (let i = 0; i < opts.requests; i++) {
      const email = `load-${stamp}-${u}-${i}@example.com`;
      const reg = await call(opts.base, "POST", "/api/auth/register", {
        email,
        password: "LoadTest!234"
      });
      record(reg);
      if (reg.status === 201 || reg.status === 200) {
        const login = await call(opts.base, "POST", "/api/auth/login", {
          email,
          password: "LoadTest!234"
        });
        record(login);
        const cookie = login.json?.data?.sessionToken ?? login.json?.data?.token;
        if (cookie) {
          record(await call(opts.base, "POST", "/api/auth/logout", {}, cookie));
        }
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  });
  await Promise.all(workers);
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

async function main() {
  const opts = parseArgs();
  console.log(
    `load-test base=${opts.base} scenario=${opts.scenario} users=${opts.users} ` +
      (opts.scenario === "generate" || opts.scenario === "mixed"
        ? `duration=${opts.duration}s`
        : `requests/user=${opts.requests}`) +
      (opts.flood ? " FLOOD" : "")
  );

  const t0 = performance.now();
  if (opts.scenario === "generate") await scenarioGenerate(opts);
  else if (opts.scenario === "mixed") await scenarioMixed(opts);
  else if (opts.scenario === "ratelimit") await scenarioRatelimit(opts);
  else if (opts.scenario === "auth") await scenarioAuth(opts);
  else throw new Error(`unknown scenario ${opts.scenario}`);
  const wallMs = performance.now() - t0;

  const ok = samples.filter((s) => s.status >= 200 && s.status < 400);
  const sorted = samples.map((s) => s.ms).sort((a, b) => a - b);
  const rps = samples.length / (wallMs / 1000);

  console.log("\n=== RESULTS ===");
  console.log(`wall time:        ${(wallMs / 1000).toFixed(1)}s`);
  console.log(`requests:         ${samples.length} (${rps.toFixed(1)} req/s)`);
  console.log(`2xx/3xx:          ${ok.length} (${((ok.length / samples.length) * 100).toFixed(1)}%)`);
  console.log(`errors (4xx/5xx): ${samples.filter((s) => s.status >= 400).length}`);
  console.log(`network errors:  ${samples.filter((s) => s.status === 0).length}`);
  console.log(
    `latency ms  p50=${pct(sorted, 50).toFixed(0)} p95=${pct(sorted, 95).toFixed(0)} p99=${pct(sorted, 99).toFixed(0)} max=${sorted[sorted.length - 1]?.toFixed(0) ?? 0}`
  );
  console.log("status histogram:");
  for (const [st, n] of [...statusHist.entries()].sort()) {
    console.log(`  ${st}: ${n}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
