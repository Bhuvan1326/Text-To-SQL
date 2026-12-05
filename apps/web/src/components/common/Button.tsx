import clsx from "clsx";
import { forwardRef, type ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", className, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={clsx(
          "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors",
          "disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" && "px-3 py-1.5 text-sm",
          size === "md" && "px-4 py-2 text-sm",
          size === "lg" && "px-5 py-2.5 text-base",
          variant === "primary" &&
            "bg-ink text-paper hover:bg-ink-soft dark:bg-seal dark:text-ink dark:hover:bg-seal-dark dark:hover:text-paper",
          variant === "secondary" &&
            "border border-ink-line bg-paper-softer text-ink hover:border-ink dark:border-paper-line/30 dark:bg-ink-softer dark:text-paper dark:hover:border-paper-line",
          variant === "ghost" &&
            "text-ink hover:bg-paper-soft dark:text-paper dark:hover:bg-ink-softer",
          variant === "danger" && "bg-brick text-white hover:bg-brick-dark",
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
