import type { RemoteConnectionConfig, RemoteDialectId } from "@text-to-sql/shared";
import clsx from "clsx";
import { Database, PlugZap, RefreshCw, Unplug } from "lucide-react";
import { useState } from "react";

import { useUiLanguage } from "../../context/UiLanguageContext.js";
import { useWorkspace } from "../../context/WorkspaceContext.js";
import { Button } from "../common/Button.js";
import { ErrorState, Spinner } from "../common/States.js";
import { useToast } from "../common/Toast.js";

const REMOTE_DIALECTS: Array<{ id: RemoteDialectId; label: string; port: number }> = [
  { id: "postgresql", label: "PostgreSQL", port: 5432 },
  { id: "mysql", label: "MySQL", port: 3306 },
  { id: "oracle", label: "Oracle", port: 1521 },
  { id: "mssql", label: "SQL Server", port: 1433 },
  { id: "mongodb", label: "MongoDB", port: 27017 }
];

type SslMode = "disable" | "prefer" | "no-verify" | "require";

interface FormState {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  schema: string;
  ssl: SslMode;
  serviceName: string;
  sid: string;
  connectString: string;
  server: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
  uri: string;
  tls: boolean;
}

const INITIAL_FORM: FormState = {
  host: "",
  port: "",
  database: "",
  user: "",
  password: "",
  schema: "",
  ssl: "prefer",
  serviceName: "",
  sid: "",
  connectString: "",
  server: "",
  encrypt: true,
  trustServerCertificate: false,
  uri: "",
  tls: true
};

function buildConfig(dialect: RemoteDialectId, f: FormState): RemoteConnectionConfig {
  const port = f.port ? Number(f.port) : undefined;
  switch (dialect) {
    case "postgresql":
      return {
        dialect,
        host: f.host,
        port: port ?? 5432,
        database: f.database,
        user: f.user,
        password: f.password,
        ...(f.schema ? { schema: f.schema } : {}),
        ssl: f.ssl
      };
    case "mysql":
      return {
        dialect,
        host: f.host,
        port: port ?? 3306,
        database: f.database,
        user: f.user,
        password: f.password,
        ssl: f.ssl
      };
    case "oracle": {
      const base = {
        dialect,
        host: f.host,
        port: port ?? 1521,
        user: f.user,
        password: f.password
      } as const;
      if (f.connectString) return { ...base, connectString: f.connectString };
      if (f.serviceName && !f.sid) return { ...base, serviceName: f.serviceName };
      return { ...base, sid: f.sid || f.serviceName };
    }
    case "mssql":
      return {
        dialect,
        server: f.server || f.host,
        port: port ?? 1433,
        database: f.database,
        user: f.user,
        password: f.password,
        ...(f.schema ? { schema: f.schema } : {}),
        encrypt: f.encrypt,
        trustServerCertificate: f.trustServerCertificate
      };
    case "mongodb":
      return {
        dialect,
        uri: f.uri,
        ...(f.database ? { database: f.database } : {}),
        tls: f.tls
      };
  }
}

const inputCls =
  "w-full rounded-lg border border-ink-line/25 bg-paper-softer px-3 py-2 text-sm text-ink outline-none focus:border-seal dark:border-paper-line/20 dark:bg-ink dark:text-paper";
const labelCls = "mb-1 block text-xs font-medium text-ink/60 dark:text-paper/60";

export function ConnectionPanel() {
  const { t } = useUiLanguage();
  const {
    connection,
    testRemoteConnection,
    connectRemote,
    disconnectRemote,
    loadRemoteSchema,
    schema
  } = useWorkspace();
  const { notify } = useToast();

  const [dialect, setDialect] = useState<RemoteDialectId>("postgresql");
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [loadingSchema, setLoadingSchema] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const connected = connection.data !== null;
  const busy = testing || connecting || connection.loading || loadingSchema;

  const handleTest = async () => {
    setTesting(true);
    try {
      await testRemoteConnection(buildConfig(dialect, form));
      notify("success", "Connection test succeeded.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Connection test failed.");
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await connectRemote(buildConfig(dialect, form));
      notify("success", "Connected — load the schema to start generating queries.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Connection failed.");
    } finally {
      setConnecting(false);
    }
  };

  const handleLoadSchema = async () => {
    setLoadingSchema(true);
    try {
      const opts =
        dialect === "mongodb" && form.database
          ? { database: form.database }
          : form.schema
            ? { schema: form.schema }
            : undefined;
      await loadRemoteSchema(opts);
      notify("success", "Schema loaded — you can now generate queries.");
    } catch {
    } finally {
      setLoadingSchema(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectRemote();
    notify("info", "Disconnected from the database.");
  };

  const isSql = dialect !== "mongodb";
  const isOracle = dialect === "oracle";
  const isMongo = dialect === "mongodb";

  return (
    <div className="rounded-xl border border-ink-line/20 bg-paper-softer p-4 dark:border-paper-line/15 dark:bg-ink-softer">
      <div className="mb-3">
        <div className="flex items-center gap-2">
          <Database size={16} className="text-seal" />
          <h2 className="text-sm font-semibold text-ink dark:text-paper">Live database</h2>
        </div>
        <p className="mt-1 text-xs text-ink/50 dark:text-paper/50">{t.schema.connectionOptional}</p>
      </div>

      {connected && connection.data ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
            <PlugZap size={14} className="text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink dark:text-paper">
                {connection.data.label}
              </p>
              <p className="text-xs text-ink/50 dark:text-paper/50">
                {connection.data.dialect} · connected{" "}
                {new Date(connection.data.connectedAt).toLocaleTimeString()}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={handleLoadSchema} disabled={busy}>
              {loadingSchema ? (
                <Spinner label="Loading schema…" />
              ) : schema.data?.sourceType === "remote_connection" ? (
                <>
                  <RefreshCw size={14} /> Reload schema
                </>
              ) : (
                "Load schema"
              )}
            </Button>
            <Button size="sm" variant="ghost" onClick={handleDisconnect} disabled={busy}>
              <Unplug size={14} /> Disconnect
            </Button>
          </div>
          {schema.error && <ErrorState message={schema.error} />}
        </div>
      ) : (
        <div className="space-y-3">
          <div
            className="flex gap-1 overflow-x-auto border-b border-ink-line/15 pb-2 dark:border-paper-line/15"
            role="tablist"
            aria-label="Database type"
          >
            {REMOTE_DIALECTS.map((d) => (
              <button
                key={d.id}
                role="tab"
                aria-selected={dialect === d.id}
                onClick={() => {
                  setDialect(d.id);
                  setForm((prev) => ({ ...prev, port: String(d.port) }));
                }}
                className={clsx(
                  "whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  dialect === d.id
                    ? "bg-seal/15 text-seal-dark dark:text-seal"
                    : "text-ink/50 hover:text-ink dark:text-paper/50 dark:hover:text-paper"
                )}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {isMongo ? (
              <div className="col-span-2">
                <label className={labelCls} htmlFor="mongo-uri">
                  Connection URI
                </label>
                <input
                  id="mongo-uri"
                  className={clsx(inputCls, "font-mono")}
                  placeholder="mongodb://user:pass@host:27017/dbname"
                  value={form.uri}
                  onChange={(e) => set("uri", e.target.value)}
                  autoComplete="off"
                />
              </div>
            ) : (
              <>
                <div className={isOracle ? "col-span-2" : ""}>
                  <label className={labelCls} htmlFor="db-host">
                    {isOracle ? "Host" : dialect === "mssql" ? "Server" : "Host"}
                  </label>
                  <input
                    id="db-host"
                    className={inputCls}
                    placeholder={dialect === "mssql" ? "sqlserver.example.com" : "db.example.com"}
                    value={form.host}
                    onChange={(e) => set("host", e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="db-port">
                    Port
                  </label>
                  <input
                    id="db-port"
                    className={inputCls}
                    inputMode="numeric"
                    value={form.port}
                    onChange={(e) => set("port", e.target.value)}
                  />
                </div>
              </>
            )}

            {!isMongo && !isOracle && (
              <>
                <div>
                  <label className={labelCls} htmlFor="db-name">
                    {dialect === "mssql" ? "Database" : "Database"}
                  </label>
                  <input
                    id="db-name"
                    className={inputCls}
                    value={form.database}
                    onChange={(e) => set("database", e.target.value)}
                    autoComplete="off"
                  />
                </div>
                {(dialect === "postgresql" || dialect === "mssql") && (
                  <div>
                    <label className={labelCls} htmlFor="db-schema">
                      Schema (optional)
                    </label>
                    <input
                      id="db-schema"
                      className={inputCls}
                      placeholder={dialect === "postgresql" ? "public" : "dbo"}
                      value={form.schema}
                      onChange={(e) => set("schema", e.target.value)}
                      autoComplete="off"
                    />
                  </div>
                )}
              </>
            )}

            {isOracle && (
              <>
                <div>
                  <label className={labelCls} htmlFor="ora-service">
                    Service name
                  </label>
                  <input
                    id="ora-service"
                    className={inputCls}
                    placeholder="ORCLPDB1"
                    value={form.serviceName}
                    onChange={(e) => set("serviceName", e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ora-sid">
                    …or SID
                  </label>
                  <input
                    id="ora-sid"
                    className={inputCls}
                    placeholder="ORCL"
                    value={form.sid}
                    onChange={(e) => set("sid", e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="col-span-2">
                  <label className={labelCls} htmlFor="ora-cs">
                    …or full connect descriptor (overrides host/port)
                  </label>
                  <input
                    id="ora-cs"
                    className={clsx(inputCls, "font-mono")}
                    placeholder="(DESCRIPTION=(ADDRESS=…)(CONNECT_DATA=…))"
                    value={form.connectString}
                    onChange={(e) => set("connectString", e.target.value)}
                    autoComplete="off"
                  />
                </div>
              </>
            )}

            {isMongo && (
              <div>
                <label className={labelCls} htmlFor="mongo-db">
                  Database (optional override)
                </label>
                <input
                  id="mongo-db"
                  className={inputCls}
                  value={form.database}
                  onChange={(e) => set("database", e.target.value)}
                  autoComplete="off"
                />
              </div>
            )}

            {!isMongo && (
              <>
                <div>
                  <label className={labelCls} htmlFor="db-user">
                    Username
                  </label>
                  <input
                    id="db-user"
                    className={inputCls}
                    value={form.user}
                    onChange={(e) => set("user", e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="db-password">
                    Password
                  </label>
                  <input
                    id="db-password"
                    type="password"
                    className={inputCls}
                    value={form.password}
                    onChange={(e) => set("password", e.target.value)}
                    autoComplete="new-password"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-ink/60 dark:text-paper/60">
            {isSql && (
              <label className="flex items-center gap-1.5">
                TLS
                <select
                  className={inputCls + " w-auto py-1"}
                  value={form.ssl}
                  onChange={(e) => set("ssl", e.target.value as SslMode)}
                  aria-label="TLS mode"
                >
                  <option value="prefer">prefer</option>
                  <option value="require">require</option>
                  <option value="no-verify">no-verify</option>
                  <option value="disable">disable</option>
                </select>
              </label>
            )}
            {dialect === "mssql" && (
              <>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.encrypt}
                    onChange={(e) => set("encrypt", e.target.checked)}
                  />
                  Encrypt
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.trustServerCertificate}
                    onChange={(e) => set("trustServerCertificate", e.target.checked)}
                  />
                  Trust server certificate (dev only)
                </label>
              </>
            )}
            {isMongo && (
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.tls}
                  onChange={(e) => set("tls", e.target.checked)}
                />
                TLS
              </label>
            )}
          </div>

          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={handleTest}
              disabled={busy || !formComplete(dialect, form)}
            >
              {testing ? <Spinner /> : "Test"}
            </Button>
            <Button
              size="sm"
              onClick={handleConnect}
              disabled={busy || !formComplete(dialect, form)}
            >
              {connecting ? <Spinner /> : "Connect"}
            </Button>
          </div>
          {connection.error && <ErrorState message={connection.error} />}
          <p className="text-xs text-ink/40 dark:text-paper/40">
            Credentials are used only for this session and are never stored or sent to the AI
            provider. Queries run read-only.
          </p>
        </div>
      )}
    </div>
  );
}

function formComplete(dialect: RemoteDialectId, f: FormState): boolean {
  if (dialect === "mongodb") return f.uri.trim().length > 0;
  if (dialect === "oracle") {
    const hasDescriptor = f.connectString.trim().length > 0;
    const hasHost = hasDescriptor || f.host.trim().length > 0;
    const hasTarget = hasDescriptor || f.serviceName.trim().length > 0 !== f.sid.trim().length > 0;
    return f.user.trim().length > 0 && hasHost && hasTarget;
  }
  const host = dialect === "mssql" ? f.server || f.host : f.host;
  return host.trim().length > 0 && f.database.trim().length > 0 && f.user.trim().length > 0;
}
