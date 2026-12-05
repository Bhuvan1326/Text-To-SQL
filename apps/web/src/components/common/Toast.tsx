import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

interface Toast {
  id: string;
  kind: "success" | "error" | "info";
  message: string;
}

interface ToastContextValue {
  notify: (kind: Toast["kind"], message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((kind: Toast["kind"], message: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismiss = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2"
        role="region"
        aria-live="polite"
        aria-label="Notifications"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={clsx(
              "pointer-events-auto flex items-start gap-2 rounded-lg border px-4 py-3 shadow-panel",
              "bg-paper-softer dark:bg-ink-softer",
              toast.kind === "success" && "border-seal/40",
              toast.kind === "error" && "border-brick/40",
              toast.kind === "info" && "border-slate/40"
            )}
          >
            {toast.kind === "success" && (
              <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-seal" />
            )}
            {toast.kind === "error" && (
              <AlertTriangle size={18} className="mt-0.5 shrink-0 text-brick" />
            )}
            {toast.kind === "info" && <Info size={18} className="mt-0.5 shrink-0 text-slate" />}
            <p className="flex-1 text-sm text-ink dark:text-paper">{toast.message}</p>
            <button
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-ink-line hover:text-ink dark:text-paper-line dark:hover:text-paper"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
