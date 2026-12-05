import clsx from "clsx";
import { ShieldCheck, ShieldAlert } from "lucide-react";

interface SealProps {
  state: "validated" | "rejected" | "pending";
  label?: string;
  size?: "sm" | "md" | "lg";
  animate?: boolean;
}

const SIZE_MAP = {
  sm: { badge: "h-6 w-6", icon: 12, text: "text-[11px]" },
  md: { badge: "h-9 w-9", icon: 16, text: "text-xs" },
  lg: { badge: "h-16 w-16", icon: 28, text: "text-sm" }
};

/**
 * QueryPilot's signature element (see tailwind.config.ts's design-token
 * comment): a circular seal that stamps a query as validated/read-only,
 * or shows it was rejected. Reused across the landing hero, the
 * generation result panel, and the privacy view — the same visual
 * promise every time, not a one-off hero graphic.
 */
export function Seal({ state, label, size = "md", animate = false }: SealProps) {
  const dims = SIZE_MAP[size];
  const isValidated = state === "validated";
  const isPending = state === "pending";

  return (
    <div className="inline-flex items-center gap-2">
      <span
        className={clsx(
          dims.badge,
          "relative flex shrink-0 items-center justify-center rounded-full border-2",
          animate && !isPending && "animate-stamp",
          isPending && "border-dashed border-ink-line text-ink-line dark:border-paper-line/40",
          isValidated &&
            !isPending &&
            "border-seal bg-seal-soft text-seal dark:border-seal dark:bg-seal-dark/30 dark:text-seal",
          !isValidated &&
            !isPending &&
            "border-brick bg-brick-soft text-brick dark:border-brick dark:bg-brick-dark/30 dark:text-brick"
        )}
        style={!isPending ? { transform: "rotate(-6deg)" } : undefined}
        aria-hidden={label ? "true" : undefined}
        role={label ? undefined : "img"}
        aria-label={label ? undefined : `Query ${state}`}
      >
        {isPending ? (
          <span className="h-2 w-2 rounded-full bg-current opacity-50" />
        ) : isValidated ? (
          <ShieldCheck size={dims.icon} strokeWidth={2.5} />
        ) : (
          <ShieldAlert size={dims.icon} strokeWidth={2.5} />
        )}
      </span>
      {label && (
        <span
          className={clsx(
            dims.text,
            "font-mono uppercase tracking-wide",
            isValidated ? "text-seal-dark dark:text-seal" : "text-brick-dark dark:text-brick"
          )}
        >
          {label}
        </span>
      )}
    </div>
  );
}
