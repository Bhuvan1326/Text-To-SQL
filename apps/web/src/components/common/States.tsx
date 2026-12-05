import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink/60 dark:text-paper/60">
      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
      {label}
    </span>
  );
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-ink-line/60 py-10 text-sm text-ink/60 dark:border-paper-line/30 dark:text-paper/60"
    >
      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-ink-line/60 px-6 py-10 text-center dark:border-paper-line/30">
      {icon}
      <p className="font-medium text-ink dark:text-paper">{title}</p>
      {body && <p className="max-w-sm text-sm text-ink/60 dark:text-paper/60">{body}</p>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  retryLabel
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-2 rounded-xl border border-brick/30 bg-brick-soft px-4 py-3 text-sm text-brick-dark dark:border-brick/40 dark:bg-brick-dark/20 dark:text-brick"
    >
      <p>{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="font-medium underline underline-offset-2">
          {retryLabel ?? "Try again"}
        </button>
      )}
    </div>
  );
}
