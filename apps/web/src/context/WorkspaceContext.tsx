import type { DialectId, LanguageCode, SensitiveColumnApprovalRequest } from "@text-to-sql/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";

import {
  activateConnectionSchema,
  ApiError,
  approveSchema,
  connectDatabase as apiConnectDatabase,
  createSession,
  deleteSession as apiDeleteSession,
  disconnectDatabase as apiDisconnectDatabase,
  executeQuery as apiExecuteQuery,
  followUpQuery as apiFollowUpQuery,
  generateQuery as apiGenerateQuery,
  getConnection,
  getSession,
  parseSchemaDdl,
  testConnection as apiTestConnection,
  uploadDataFile,
  type ConnectionStatusView,
  type ExecutionResult,
  type GeneratedQueryResult,
  type RemoteConnectionConfig,
  type SchemaView,
  type SessionView
} from "../api-client/index.js";

import { useUiLanguage } from "./UiLanguageContext.js";

const SESSION_STORAGE_KEY = "text-to-sql:session-id";

interface AsyncSlice<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

interface PendingQueryRequest {
  kind: "generate" | "followup";
  question: string;
  priorQueryId: string | null;
  schemaId: string | null;
  dialect: DialectId;
  inputLanguage: LanguageCode;
  outputLanguage: LanguageCode;
}

export interface PendingColumnApproval extends SensitiveColumnApprovalRequest {
  question: string;
}

function idle<T>(): AsyncSlice<T> {
  return { data: null, loading: false, error: null };
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong.";
}

interface WorkspaceContextValue {
  session: AsyncSlice<SessionView>;
  schema: AsyncSlice<SchemaView>;
  generation: AsyncSlice<GeneratedQueryResult>;
  execution: AsyncSlice<ExecutionResult>;
  connection: AsyncSlice<ConnectionStatusView>;

  dialect: DialectId;
  setDialect: (d: DialectId) => void;
  useSchemaForGeneration: boolean;
  setUseSchemaForGeneration: (v: boolean) => void;
  inputLanguage: LanguageCode;
  setInputLanguage: (l: LanguageCode) => void;
  outputLanguage: LanguageCode;
  setOutputLanguage: (l: LanguageCode) => void;

  pendingColumnApproval: PendingColumnApproval | null;
  sensitiveApprovalsGranted: string[];
  respondToColumnApproval: (approvedColumnIds: string[]) => Promise<void>;
  dismissColumnApproval: () => void;

  submitDdl: (ddl: string) => Promise<void>;
  uploadDatabase: (file: File) => Promise<void>;
  testRemoteConnection: (config: RemoteConnectionConfig) => Promise<void>;
  connectRemote: (config: RemoteConnectionConfig) => Promise<void>;
  disconnectRemote: () => Promise<void>;
  loadRemoteSchema: (opts?: {
    schema?: string;
    collection?: string;
    database?: string;
  }) => Promise<void>;
  pendingImportApproval: boolean;
  approvePendingImport: () => Promise<void>;
  generate: (question: string, opts?: { priorQueryId?: string | null }) => Promise<void>;
  followUp: (question: string) => Promise<void>;
  executeCurrent: () => Promise<void>;
  clearGeneration: () => void;
  deleteSessionData: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { language: uiLanguage } = useUiLanguage();

  const [session, setSession] = useState<AsyncSlice<SessionView>>({
    data: null,
    loading: true,
    error: null
  });
  const [schema, setSchema] = useState<AsyncSlice<SchemaView>>(idle());
  const [connection, setConnection] = useState<AsyncSlice<ConnectionStatusView>>(idle());
  const [generation, setGeneration] = useState<AsyncSlice<GeneratedQueryResult>>(idle());
  const [execution, setExecution] = useState<AsyncSlice<ExecutionResult>>(idle());

  const [dialect, setDialectRaw] = useState<DialectId>("sqlite");
  const [useSchemaForGeneration, setUseSchemaForGeneration] = useState(true);
  const [inputLanguage, setInputLanguage] = useState<LanguageCode>(uiLanguage);
  const [outputLanguage, setOutputLanguage] = useState<LanguageCode>(uiLanguage);
  const [sensitiveApprovalsGranted, setSensitiveApprovalsGranted] = useState<string[]>([]);
  const [pendingImportApproval, setPendingImportApproval] = useState(false);
  const lastQueryRequest = useRef<PendingQueryRequest | null>(null);

  const bootstrapped = useRef(false);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;

    (async () => {
      const existingId = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      try {
        if (existingId) {
          const view = await getSession(existingId);
          setSession({ data: view, loading: false, error: null });
          setDialectRaw(view.dialect ?? "sqlite");
          return;
        }
      } catch {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }

      try {
        const view = await createSession(uiLanguage);
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, view.sessionId);
        setSession({ data: view, loading: false, error: null });
      } catch (err) {
        setSession({ data: null, loading: false, error: errorMessage(err) });
      }
    })();
  }, []);

  const refreshConnection = useCallback(async () => {
    if (!session.data) return;
    try {
      const view = await getConnection(session.data.sessionId);
      setConnection({ data: view, loading: false, error: null });
    } catch (err) {
      if (err instanceof ApiError && err.code === "NOT_FOUND") {
        setConnection({ data: null, loading: false, error: null });
        return;
      }
      setConnection((prev) => ({ ...prev, loading: false, error: errorMessage(err) }));
    }
  }, [session.data]);

  const sessionIdForConnection = session.data?.sessionId;
  useEffect(() => {
    if (sessionIdForConnection) void refreshConnection();
  }, [sessionIdForConnection, refreshConnection]);

  const refreshSession = useCallback(async () => {
    if (!session.data) return;
    try {
      const view = await getSession(session.data.sessionId);
      setSession({ data: view, loading: false, error: null });
    } catch (err) {
      setSession((prev) => ({ ...prev, error: errorMessage(err) }));
    }
  }, [session.data]);

  const submitDdl = useCallback(
    async (ddl: string) => {
      if (!session.data) return;
      setSchema({ data: null, loading: true, error: null });
      try {
        const view = await parseSchemaDdl(session.data.sessionId, dialect, ddl);
        setSchema({ data: view, loading: false, error: null });
        await refreshSession();
      } catch (err) {
        setSchema({ data: null, loading: false, error: errorMessage(err) });
      }
    },
    [session.data, dialect, refreshSession]
  );

  const uploadDatabase = useCallback(
    async (file: File) => {
      if (!session.data) return;
      setSchema({ data: null, loading: true, error: null });
      setPendingImportApproval(false);
      try {
        const view = await uploadDataFile(session.data.sessionId, file);
        setSchema({ data: view, loading: false, error: null });
        setDialectRaw("sqlite");
        if (view.requiresApproval) {
          setPendingImportApproval(true);
        } else {
          await refreshSession();
        }
      } catch (err) {
        setSchema({ data: null, loading: false, error: errorMessage(err) });
      }
    },
    [session.data, refreshSession]
  );

  const approvePendingImport = useCallback(async () => {
    if (!session.data || !schema.data) return;
    setSchema((prev) => ({ ...prev, loading: true }));
    try {
      const approved = await approveSchema(schema.data.schemaId, session.data.sessionId);
      setSchema({ data: approved, loading: false, error: null });
      setPendingImportApproval(false);
      await refreshSession();
    } catch (err) {
      setSchema((prev) => ({ ...prev, loading: false, error: errorMessage(err) }));
    }
  }, [session.data, schema.data, refreshSession]);

  const testRemoteConnection = useCallback(async (config: RemoteConnectionConfig) => {
    await apiTestConnection(config);
  }, []);

  const connectRemote = useCallback(
    async (config: RemoteConnectionConfig) => {
      if (!session.data) return;
      setConnection({ data: null, loading: true, error: null });
      try {
        const view = await apiConnectDatabase(session.data.sessionId, config);
        setConnection({ data: view, loading: false, error: null });
        setDialectRaw(view.dialect);
        await refreshSession();
      } catch (err) {
        setConnection({ data: null, loading: false, error: errorMessage(err) });
        throw err;
      }
    },
    [session.data, refreshSession]
  );

  const disconnectRemote = useCallback(async () => {
    if (!session.data) return;
    setConnection((prev) => ({ ...prev, loading: true }));
    try {
      await apiDisconnectDatabase(session.data.sessionId);
      setConnection({ data: null, loading: false, error: null });
      await refreshSession();
    } catch (err) {
      setConnection((prev) => ({ ...prev, loading: false, error: errorMessage(err) }));
    }
  }, [session.data, refreshSession]);

  const loadRemoteSchema = useCallback(
    async (opts?: { schema?: string; collection?: string; database?: string }) => {
      if (!session.data) return;
      setSchema({ data: null, loading: true, error: null });
      try {
        const view = await activateConnectionSchema(session.data.sessionId, opts);
        setSchema({ data: view, loading: false, error: null });
        setDialectRaw(view.dialect);
        await refreshSession();
        await refreshConnection();
      } catch (err) {
        setSchema({ data: null, loading: false, error: errorMessage(err) });
      }
    },
    [session.data, refreshSession, refreshConnection]
  );

  const generate = useCallback(
    async (question: string, opts?: { priorQueryId?: string | null }) => {
      if (!session.data) return;
      const effectiveSchemaId = useSchemaForGeneration && schema.data ? schema.data.schemaId : null;
      setGeneration({ data: null, loading: true, error: null });
      setExecution(idle());
      setSensitiveApprovalsGranted([]);
      lastQueryRequest.current = {
        kind: "generate",
        question,
        priorQueryId: opts?.priorQueryId ?? null,
        schemaId: effectiveSchemaId,
        dialect,
        inputLanguage,
        outputLanguage
      };
      try {
        const result = await apiGenerateQuery({
          sessionId: session.data.sessionId,
          schemaId: effectiveSchemaId ?? undefined,
          dialect,
          inputLanguage,
          outputLanguage,
          question,
          priorQueryId: opts?.priorQueryId ?? null
        });
        setGeneration({ data: result, loading: false, error: null });
      } catch (err) {
        setGeneration({ data: null, loading: false, error: errorMessage(err) });
      }
    },
    [session.data, schema.data, useSchemaForGeneration, dialect, inputLanguage, outputLanguage]
  );

  const followUp = useCallback(
    async (question: string) => {
      if (!session.data || !generation.data) return;
      setGeneration((prev) => ({ ...prev, loading: true, error: null }));
      setExecution(idle());
      setSensitiveApprovalsGranted([]);
      lastQueryRequest.current = {
        kind: "followup",
        question,
        priorQueryId: generation.data.queryId,
        schemaId: schema.data?.schemaId ?? null,
        dialect,
        inputLanguage,
        outputLanguage
      };
      try {
        const result = await apiFollowUpQuery({
          sessionId: session.data.sessionId,
          priorQueryId: generation.data.queryId,
          question,
          outputLanguage
        });
        setGeneration({ data: result, loading: false, error: null });
      } catch (err) {
        setGeneration((prev) => ({ ...prev, loading: false, error: errorMessage(err) }));
      }
    },
    [session.data, generation.data, schema.data, dialect, inputLanguage, outputLanguage]
  );

  const pendingColumnApproval = useMemo<PendingColumnApproval | null>(() => {
    const request = generation.data?.approvalRequest;
    const last = lastQueryRequest.current;
    if (!request || !last) return null;
    return { ...request, question: last.question };
  }, [generation.data]);

  const respondToColumnApproval = useCallback(
    async (approvedColumnIds: string[]) => {
      const request = lastQueryRequest.current;
      const approval = generation.data?.approvalRequest;
      if (!request || !approval || !session.data) return;
      setGeneration((prev) => ({ ...prev, loading: true, error: null }));
      try {
        const result =
          request.kind === "generate"
            ? await apiGenerateQuery({
                sessionId: session.data.sessionId,
                schemaId: request.schemaId ?? undefined,
                dialect: request.dialect,
                inputLanguage: request.inputLanguage,
                outputLanguage: request.outputLanguage,
                question: request.question,
                priorQueryId: request.priorQueryId,
                approvedSensitiveColumns: approvedColumnIds,
                approvalId: approval.approvalId
              })
            : await apiFollowUpQuery({
                sessionId: session.data.sessionId,
                priorQueryId: request.priorQueryId ?? "",
                question: request.question,
                outputLanguage: request.outputLanguage,
                approvedSensitiveColumns: approvedColumnIds,
                approvalId: approval.approvalId
              });
        setGeneration({ data: result, loading: false, error: null });
        if (!result.approvalRequest) {
          setSensitiveApprovalsGranted(approvedColumnIds);
        }
      } catch (err) {
        setGeneration((prev) => ({ ...prev, loading: false, error: errorMessage(err) }));
      }
    },
    [session.data, generation.data]
  );

  const dismissColumnApproval = useCallback(() => {
    lastQueryRequest.current = null;
    setGeneration(idle());
    setExecution(idle());
  }, []);

  const executeCurrent = useCallback(async () => {
    if (!session.data || !generation.data?.query) return;
    setExecution({ data: null, loading: true, error: null });
    try {
      const result = await apiExecuteQuery({
        sessionId: session.data.sessionId,
        queryId: generation.data.queryId,
        query: generation.data.query
      });
      setExecution({ data: result, loading: false, error: null });
    } catch (err) {
      setExecution({ data: null, loading: false, error: errorMessage(err) });
    }
  }, [session.data, generation.data]);

  const clearGeneration = useCallback(() => {
    setGeneration(idle());
    setExecution(idle());
  }, []);

  const setDialect = useCallback((d: DialectId) => {
    setDialectRaw(d);
    setGeneration(idle());
    setExecution(idle());
    setSensitiveApprovalsGranted([]);
    lastQueryRequest.current = null;
  }, []);

  const deleteSessionData = useCallback(async () => {
    if (!session.data) return;
    await apiDeleteSession(session.data.sessionId);
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    setSession({ data: null, loading: true, error: null });
    setSchema(idle());
    setConnection(idle());
    setGeneration(idle());
    setExecution(idle());
    setSensitiveApprovalsGranted([]);
    lastQueryRequest.current = null;
    setPendingImportApproval(false);
    const view = await createSession(uiLanguage);
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, view.sessionId);
    setSession({ data: view, loading: false, error: null });
  }, [session.data, uiLanguage]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      session,
      schema,
      generation,
      execution,
      connection,
      dialect,
      setDialect,
      useSchemaForGeneration,
      setUseSchemaForGeneration,
      inputLanguage,
      setInputLanguage,
      outputLanguage,
      setOutputLanguage,
      pendingColumnApproval,
      sensitiveApprovalsGranted,
      respondToColumnApproval,
      dismissColumnApproval,
      submitDdl,
      uploadDatabase,
      testRemoteConnection,
      connectRemote,
      disconnectRemote,
      loadRemoteSchema,
      pendingImportApproval,
      approvePendingImport,
      generate,
      followUp,
      executeCurrent,
      clearGeneration,
      deleteSessionData,
      refreshSession
    }),
    [
      session,
      schema,
      generation,
      execution,
      connection,
      dialect,
      useSchemaForGeneration,
      inputLanguage,
      outputLanguage,
      pendingColumnApproval,
      sensitiveApprovalsGranted,
      respondToColumnApproval,
      dismissColumnApproval,
      submitDdl,
      uploadDatabase,
      testRemoteConnection,
      connectRemote,
      disconnectRemote,
      loadRemoteSchema,
      pendingImportApproval,
      approvePendingImport,
      generate,
      followUp,
      executeCurrent,
      clearGeneration,
      deleteSessionData,
      refreshSession
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used within WorkspaceProvider");
  return ctx;
}
