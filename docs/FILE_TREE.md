# QueryPilot — Initial File Tree (Phase 1 planning)

This is the proposed structure to be scaffolded in Phase 2. Nothing here
exists yet except `/docs`.

```
querypilot/
├── apps/
│   ├── web/                          # React + TS + Tailwind SPA
│   │   ├── src/
│   │   │   ├── app/                  # routing, providers, theme
│   │   │   ├── pages/                # Landing, Workspace
│   │   │   ├── components/
│   │   │   │   ├── mode-selector/
│   │   │   │   ├── dialect-selector/
│   │   │   │   ├── upload-panel/
│   │   │   │   ├── schema-editor/
│   │   │   │   ├── schema-explorer/
│   │   │   │   ├── query-editor/           # NL input + language selectors
│   │   │   │   ├── sql-editor/             # Monaco wrapper
│   │   │   │   ├── clarification-dialog/
│   │   │   │   ├── query-result-panel/
│   │   │   │   ├── safety-indicator/
│   │   │   │   ├── execution-confirm-dialog/
│   │   │   │   ├── result-table/
│   │   │   │   ├── chart-panel/
│   │   │   │   ├── history-panel/
│   │   │   │   ├── privacy-settings/
│   │   │   │   ├── app-settings/
│   │   │   │   └── toast/
│   │   │   ├── i18n/                 # en / hi / mr label sets
│   │   │   ├── api-client/           # typed client generated from shared schemas
│   │   │   ├── hooks/
│   │   │   └── styles/
│   │   ├── public/
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   ├── tailwind.config.ts
│   │   ├── tsconfig.json
│   │   └── package.json
│   │
│   ├── api/                          # Node/TS/Fastify REST API
│   │   ├── src/
│   │   │   ├── routes/
│   │   │   │   ├── sessions.ts
│   │   │   │   ├── schema.ts
│   │   │   │   ├── query.ts
│   │   │   │   ├── history.ts
│   │   │   │   ├── settings.ts
│   │   │   │   ├── auth.ts
│   │   │   │   └── health.ts
│   │   │   ├── services/
│   │   │   │   ├── session-service.ts
│   │   │   │   ├── schema-service.ts       # extraction, retrieval/trimming
│   │   │   │   ├── generation-service.ts   # orchestrates IR → LLM → validate
│   │   │   │   ├── execution-service.ts
│   │   │   │   ├── history-service.ts
│   │   │   │   └── audit-service.ts
│   │   │   ├── workspace/            # per-session temp file lifecycle, TTL cleanup
│   │   │   ├── db/                   # Postgres client, migrations runner
│   │   │   ├── middleware/           # auth, rate-limit, request-id, error handler
│   │   │   ├── plugins/              # fastify plugins (swagger, cors, cookie)
│   │   │   └── server.ts
│   │   ├── migrations/
│   │   ├── tsconfig.json
│   │   └── package.json
│   │
│   └── sql-engine/                   # Python/FastAPI — SQLGlot wrapper (internal only)
│       ├── app/
│       │   ├── main.py
│       │   ├── routes/
│       │   │   ├── parse.py
│       │   │   ├── validate.py
│       │   │   └── format.py
│       │   ├── validators/
│       │   │   ├── readonly_allowlist.py
│       │   │   └── identifier_authorization.py
│       │   └── dialects/             # per-dialect config (sqlite/postgres/mysql/oracle/mssql)
│       ├── tests/
│       ├── requirements.txt
│       └── Dockerfile
│
├── packages/
│   ├── shared/                       # cross-app TS types, Zod schemas, structured response contract
│   │   └── src/
│   │       ├── schemas/              # Zod schemas mirroring API_CONTRACT.md
│   │       ├── types/
│   │       └── i18n-strings/
│   │
│   ├── query-engine/                 # LLM orchestration
│   │   ├── src/
│   │   │   ├── llm-adapters/
│   │   │   │   ├── anthropic-adapter.ts
│   │   │   │   ├── openai-compatible-adapter.ts
│   │   │   │   ├── ollama-adapter.ts
│   │   │   │   ├── mock-adapter.ts
│   │   │   │   └── provider-interface.ts
│   │   │   ├── ir/                   # semantic intermediate representation builder
│   │   │   ├── prompt-builder/
│   │   │   ├── response-repair/
│   │   │   ├── language-detection/
│   │   │   ├── semantic-ir-builder.ts # plan builder (schema + schema-free)
│   │   │   ├── plan-enricher.ts       # medium/hard/expert plan detection
│   │   │   ├── semantic-validator.ts  # plan-vs-SQL coverage checks
│   │   │   ├── confidence.ts          # deterministic confidence scoring
│   │   │   ├── mock-llm-provider.ts   # offline/dev SQL+Mongo compiler
│   │   │   └── query-generator.ts     # orchestration + bounded regeneration
│   │   └── eval/                      # NL-to-query evaluation suite
│   │       ├── schemas.ts             # synthetic eval schemas (hr, ecommerce)
│   │       ├── dataset.ts             # 72 structural cases, easy→expert
│   │       ├── runner.ts              # per-dimension structural scorer
│   │       ├── eval.test.ts           # vitest regression gate + report
│   │       ├── live-eval.ts           # CLI: --suite exec|structural
│   │       ├── provider-factory.ts    # mock/ollama/openai/record:/replay:
│   │       ├── record-replay.ts       # fixture store + call counters
│   │       ├── report.ts              # JSON+MD report artifacts
│   │       ├── reliability.test.ts    # concurrency/timeout/malformed tests
│   │       ├── record-replay.test.ts
│   │       ├── fixtures/              # recorded provider responses (committed)
│   │       └── execution/             # execution eval (real databases)
│   │           ├── exec-cases.ts      # 45 cases + gold SQL + expected status
│   │           ├── seed-data.ts       # canonical seed rows
│   │           ├── seed-dialects.ts   # per-dialect seed/connection config
│   │           ├── compare.ts         # tolerant result comparator
│   │           ├── runner.ts          # generate→validate→execute→compare
│   │           ├── gen-expected.ts    # regenerate expected-results.json
│   │           ├── expected-results.json
│   │           └── tools/             # summary.ts, dump-ir.ts
│   │
│   ├── database-adapters/
│   │   └── src/
│   │       ├── sqlite-adapter.ts
│   │       ├── postgresql/adapter.ts     # live remote adapter (pg driver)
│   │       ├── mysql/adapter.ts          # live remote adapter (mysql2)
│   │       ├── oracle/adapter.ts         # live remote adapter (oracledb thin)
│   │       ├── sqlserver/adapter.ts      # live remote adapter (mssql)
│   │       ├── mongodb/
│   │       │   ├── adapter.ts            # find/aggregate executor
│   │       │   ├── readonly-validator.ts # strict allow-list validator
│   │       ├── shared/
│   │       │   ├── errors.ts             # AdapterError + driver code mapping
│   │       │   ├── host-guard.ts         # SSRF / metadata-endpoint guard
│   │       │   └── result-normalizer.ts  # unified rows/columns + byte caps
│   │       ├── registry.ts               # dialect → adapter lookup
│   │       └── adapter-interface.ts      # incl. RemoteDatabaseAdapter
│   │
│   ├── security/
│   │   └── src/
│   │       ├── sensitive-column-detector.ts
│   │       ├── rate-limiter.ts
│   │       ├── filename-sanitizer.ts
│   │       ├── mime-verifier.ts
│   │       └── redaction-logger.ts
│   │
│   └── ui/                           # shared React component primitives + design tokens
│       └── src/
│
├── tests/
│   ├── unit/                         # cross-package unit tests not colocated
│   ├── integration/
│   ├── e2e/                          # Playwright specs
│   └── eval/                         # evaluation harness + dataset runner
│
├── docs/
│   ├── ARCHITECTURE.md
│   ├── THREAT_MODEL.md
│   ├── API_CONTRACT.md
│   ├── TODO.md
│   ├── TEST_PLAN.md
│   ├── FILE_TREE.md                  # this file
│   ├── PRIVACY.md                    # written in Phase 8
│   ├── DEPLOYMENT.md                 # written in Phase 8
│   ├── TROUBLESHOOTING.md            # written in Phase 8
│   └── openapi.yaml                  # generated in Phase 3
│
├── infra/
│   ├── docker/
│   │   ├── web.Dockerfile
│   │   ├── api.Dockerfile
│   │   └── sql-engine.Dockerfile
│   ├── docker-compose.yml
│   ├── docker-compose.prod.yml
│   ├── reverse-proxy/                # example nginx/caddy config
│   └── .env.example
│
├── sample-data/
│   ├── sample.sqlite                 # departments / employees / orders
│   ├── seed.sql
│   └── eval-dataset.json             # ≥30 NL questions across languages/dialects/intents
│
├── .eslintrc.cjs
├── .prettierrc
├── pnpm-workspace.yaml               # or turborepo config, decided in Phase 2
├── package.json
├── README.md                         # written last in Phase 8
└── LICENSE
```

Notes:

- `pnpm` workspaces (or Turborepo on top) chosen for monorepo orchestration
  in Phase 2; final decision recorded there.
- `apps/sql-engine` is the sole Python service, isolated per
  `ARCHITECTURE.md` §2, with its own Dockerfile and dependency set.
- No file under `sample-data/` will contain real or sensitive data — only
  synthetic demo data.
