import { Check, Copy, Download } from "lucide-react";
import { useMemo, useState } from "react";

const SQL_KEYWORDS =
  /\b(SELECT|FROM|WHERE|ORDER BY|GROUP BY|LIMIT|JOIN|LEFT JOIN|INNER JOIN|ON|AND|OR|AS|DISTINCT|COUNT|AVG|SUM|MIN|MAX|ASC|DESC|IN|NOT|NULL|IS)\b/gi;

function highlight(sql: string): string {
  const escaped = escapeHtml(sql);
  return escaped
    .replace(/(--.*$)/gm, '<span class="tok-comment">$1</span>')
    .replace(/('[^']*')/g, '<span class="tok-string">$1</span>')
    .replace(/\b(\d+(\.\d+)?)\b/g, '<span class="tok-number">$1</span>')
    .replace(SQL_KEYWORDS, '<span class="tok-keyword">$1</span>');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

interface CodeDisplayProps {
  code: string;
  language?: "sql" | "json";
  editable?: boolean;
  onChange?: (value: string) => void;
  filename?: string;
  ariaLabel: string;
}

/**
 * Read-only mode gets token highlighting via a small regex tokenizer;
 * edit mode swaps to a plain monospace textarea (styling a live-typed
 * textarea with highlighting requires a much heavier setup — this is a
 * deliberate, documented scope trade-off against pulling in Monaco for a
 * single code-display use case).
 */
export function CodeDisplay({
  code,
  language = "sql",
  editable = false,
  onChange,
  filename,
  ariaLabel
}: CodeDisplayProps) {
  const [copied, setCopied] = useState(false);
  const highlighted = useMemo(
    () => (language === "sql" ? highlight(code) : escapeHtml(code)),
    [code, language]
  );

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename ?? `query.${language === "sql" ? "sql" : "json"}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="qp-code overflow-hidden rounded-xl border border-ink-line/40 bg-ink text-paper dark:border-paper-line/20">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wide text-paper/50">
          {language}
        </span>
        <div className="flex gap-1">
          <button
            onClick={handleCopy}
            aria-label="Copy to clipboard"
            className="rounded p-1.5 text-paper/60 hover:bg-white/10 hover:text-paper"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <button
            onClick={handleDownload}
            aria-label="Download"
            className="rounded p-1.5 text-paper/60 hover:bg-white/10 hover:text-paper"
          >
            <Download size={14} />
          </button>
        </div>
      </div>
      {editable ? (
        <textarea
          value={code}
          onChange={(e) => onChange?.(e.target.value)}
          aria-label={ariaLabel}
          spellCheck={false}
          className="block w-full resize-y bg-transparent px-4 py-3 font-mono text-sm leading-relaxed text-paper outline-none"
          rows={Math.max(3, code.split("\n").length)}
        />
      ) : (
        <pre className="overflow-x-auto px-4 py-3 text-sm leading-relaxed" aria-label={ariaLabel}>
          <code dangerouslySetInnerHTML={{ __html: highlighted }} />
        </pre>
      )}
    </div>
  );
}
