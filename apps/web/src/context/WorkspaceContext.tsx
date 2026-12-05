import type { DialectId, LanguageCode } from "@querypilot/shared";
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
  ApiError,
  approveSchema,
  createSession,
  deleteSession as apiDeleteSession,
  executeQuery as apiExecuteQuery,
  followUpQuery as apiFollowUpQuery,
  generateQuery as apiGenerateQuery,
  getSession,
  parseSchemaDdl,
  uploadDataFile,
  type ExecutionResult,
  type GeneratedQueryResult,
  type SchemaView,
  type SessionView
} from "../api-client/index.js";

import { useUiLanguage } from "./UiLanguageContext.js";

const SESSION_STORAGE_KEY = "querypilot:session-id";

interface AsyncSlice<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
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

  dialect: DialectId;
  setDialect: (d: DialectId) => void;
  inputLanguage: LanguageCode;
  setInputLanguage: (l: LanguageCode) => void;
  outputLanguage: LanguageCode;
  setOutputLanguage: (l: LanguageCode) => void;

  approvedSensitiveColumns: string[];
  approveSensitiveColumn: (tableDotColumn: string) => void;

  submitDdl: (ddl: string) => Promise<void>;
  uploadDatabase: (file: File) => Promise<void>;
  /** True once uploadDatabase() returns a CSV/JSON import whose inferred schema is awaiting user approval — see approvePendingImport(). */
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
  const [generation, setGeneration] = useState<AsyncSlice<GeneratedQueryResult>>(idle());
  const [execution, setExecution] = useState<AsyncSlice<ExecutionResult>>(idle());

  const [dialect, setDialect] = useState<DialectId>("sqlite");
  const [inputLanguage, setInputLanguage] = useState<LanguageCode>(uiLanguage);
  const [outputLanguage, setOutputLanguage] = useState<LanguageCode>(uiLanguage);
  const [approvedSensitiveColumns, setApprovedSensitiveColumns] = useState<string[]>([]);
  const [pendingImportApproval, setPendingImportApproval] = useState(false);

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
          setDialect(view.dialect ?? "sqlite");
          return;
        }
      } catch {
        // Fall through to creating a fresh session — the stored ID is
        // likely expired or was for a deleted session.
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
        setDialect("sqlite");
        if (view.requiresApproval) {
          // CSV/JSON import: the inferred schema is not yet the session's
          // active schema — the SchemaExplorer shows it as a preview and
          // the user must call approvePendingImport() before it can be
          // used for generation (product spec §13/§14).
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

  const generate = useCallback(
    async (question: string, opts?: { priorQueryId?: string | null }) => {
      if (!session.data || !schema.data) return;
      setGeneration({ data: null, loading: true, error: null });
      setExecution(idle());
      try {
        const result = await apiGenerateQuery({
          sessionId: session.data.sessionId,
          schemaId: schema.data.schemaId,
          dialect,
          inputLanguage,
          outputLanguage,
          question,
          priorQueryId: opts?.priorQueryId ?? null,
          approvedSensitiveColumns
        });
        setGeneration({ data: result, loading: false, error: null });
      } catch (err) {
        setGeneration({ data: null, loading: false, error: errorMessage(err) });
      }
    },
    [session.data, schema.data, dialect, inputLanguage, outputLanguage, approvedSensitiveColumns]
  );

  const followUp = useCallback(
    async (question: string) => {
      if (!session.data || !generation.data) return;
      setGeneration((prev) => ({ ...prev, loading: true, error: null }));
      setExecution(idle());
      try {
        const result = await apiFollowUpQuery({
          sessionId: session.data.sessionId,
          priorQueryId: generation.data.queryId,
          question,
          outputLanguage,
          approvedSensitiveColumns
        });
        setGeneration({ data: result, loading: false, error: null });
      } catch (err) {
        setGeneration((prev) => ({ ...prev, loading: false, error: errorMessage(err) }));
      }
    },
    [session.data, generation.data, outputLanguage, approvedSensitiveColumns]
  );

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

  const approveSensitiveColumn = useCallback((tableDotColumn: string) => {
    setApprovedSensitiveColumns((prev) =>
      prev.includes(tableDotColumn) ? prev : [...prev, tableDotColumn]
    );
  }, []);

  const deleteSessionData = useCallback(async () => {
    if (!session.data) return;
    await apiDeleteSession(session.data.sessionId);
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    setSession({ data: null, loading: true, error: null });
    setSchema(idle());
    setGeneration(idle());
    setExecution(idle());
    setApprovedSensitiveColumns([]);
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
      dialect,
      setDialect,
      inputLanguage,
      setInputLanguage,
      outputLanguage,
      setOutputLanguage,
      approvedSensitiveColumns,
      approveSensitiveColumn,
      submitDdl,
      uploadDatabase,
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
      dialect,
      inputLanguage,
      outputLanguage,
      approvedSensitiveColumns,
      approveSensitiveColumn,
      submitDdl,
      uploadDatabase,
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
