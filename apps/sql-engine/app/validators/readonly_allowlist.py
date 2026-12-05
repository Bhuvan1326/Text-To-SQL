"""
Read-only SQL safety validator (docs/THREAT_MODEL.md T16-T17).

This is the sole authority for "is this query safe to execute" — the LLM's
own self-reported warnings/confidence are advisory only and are never
trusted for this decision (see docs/THREAT_MODEL.md, LLM-specific threats).

Approach: parse into an AST with SQLGlot and allow-list, rather than
deny-list, at the statement-type level. Only a single SELECT statement is
permitted. Known dangerous dialect-specific constructs are explicitly
rejected even when they appear inside a nominally-SELECT statement.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import sqlglot
from sqlglot import exp
from sqlglot.errors import ParseError

# Constructs that can smuggle a side effect through what looks like a
# read-only statement, across dialects. Matched case-insensitively against
# the raw SQL text as a defense-in-depth backstop in addition to the
# AST-level checks below (some of these are exotic enough that not every
# SQLGlot dialect models them as a distinct expression type).
DANGEROUS_TEXT_PATTERNS: tuple[str, ...] = (
    "into outfile",
    "into dumpfile",
    "load_file",
    "xp_cmdshell",
    "sp_executesql",
    "copy ",  # PostgreSQL COPY ... TO/FROM PROGRAM
    "pg_read_file",
    "pg_write_file",
    "dblink",
    "attach database",
    "load extension",
)

# AST node types that indicate a non-read-only or structure-changing
# operation. If any of these appear anywhere in the parsed tree, the query
# is rejected regardless of what the outermost statement looks like.
DISALLOWED_EXPRESSION_TYPES: tuple[type[exp.Expression], ...] = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.AlterTable,
    exp.AlterColumn,
    exp.AlterSet,
    exp.Create,
    exp.TruncateTable,
    exp.Merge,
    # SQLGlot's catch-all for unrecognized/dialect-specific statements. This
    # is where GRANT/REVOKE and many other dangerous constructs land when a
    # dialect grammar doesn't model them explicitly, so treating Command as
    # unsafe by default is the correct allow-list posture (deny unless we
    # can positively confirm it's a plain SELECT).
    exp.Command,
    exp.Transaction,
)


@dataclass
class ValidationResult:
    validated: bool
    read_only: bool
    issues: list[str] = field(default_factory=list)
    unauthorized_identifiers: list[str] = field(default_factory=list)
    tables_used: list[str] = field(default_factory=list)
    columns_used: list[str] = field(default_factory=list)
    normalized_query: str | None = None


def validate_read_only_query(
    sql: str,
    dialect: str,
    authorized_tables: set[str] | None = None,
    max_row_limit: int = 1000,
) -> ValidationResult:
    issues: list[str] = []

    # --- Reject multiple statements up front -----------------------------
    # SQLGlot's parse() returns one AST per statement it finds separated by
    # semicolons; more than one non-empty statement means stacked queries.
    try:
        statements = [s for s in sqlglot.parse(sql, read=dialect) if s is not None]
    except ParseError as e:
        return ValidationResult(
            validated=False, read_only=False, issues=[f"SQL failed to parse: {e}"]
        )

    if len(statements) == 0:
        return ValidationResult(
            validated=False, read_only=False, issues=["No SQL statement was provided."]
        )
    if len(statements) > 1:
        return ValidationResult(
            validated=False,
            read_only=False,
            issues=["Multiple statements are not permitted."],
        )

    tree = statements[0]

    # --- Text-level backstop for exotic dangerous constructs -------------
    lowered = sql.lower()
    for pattern in DANGEROUS_TEXT_PATTERNS:
        if pattern in lowered:
            issues.append(
                f"Query contains a disallowed construct: '{pattern.strip()}'."
            )

    # --- Must be a SELECT (or a set operation composed only of SELECTs) --
    root_is_select = isinstance(
        tree, (exp.Select, exp.Union, exp.Intersect, exp.Except)
    )
    if not root_is_select:
        issues.append(
            f"Only SELECT statements are permitted (found {type(tree).__name__})."
        )

    # --- Walk the full tree for disallowed node types ---------------------
    for node in tree.walk():
        if isinstance(node, DISALLOWED_EXPRESSION_TYPES):
            issues.append(f"Disallowed operation detected: {type(node).__name__}.")

    # --- Identifier authorization ------------------------------------------
    tables_used = sorted({t.name for t in tree.find_all(exp.Table) if t.name})
    columns_used = sorted({c.name for c in tree.find_all(exp.Column) if c.name})

    unauthorized: list[str] = []
    if authorized_tables is not None:
        normalized_authorized = {t.lower() for t in authorized_tables}
        for table in tables_used:
            if table.lower() not in normalized_authorized:
                unauthorized.append(table)
        if unauthorized:
            issues.append(
                "Query references tables outside the authorized schema: "
                + ", ".join(sorted(unauthorized))
            )

    normalized_query = None
    if not issues:
        tree_with_limit = _ensure_row_limit(tree, max_row_limit)
        normalized_query = tree_with_limit.sql(dialect=dialect)

    validated = len(issues) == 0
    return ValidationResult(
        validated=validated,
        read_only=validated,
        issues=issues,
        unauthorized_identifiers=sorted(unauthorized),
        tables_used=tables_used,
        columns_used=columns_used,
        normalized_query=normalized_query,
    )


def _ensure_row_limit(tree: exp.Expression, max_row_limit: int) -> exp.Expression:
    """Injects a LIMIT if missing, or clamps an existing LIMIT down to the max — never trusts the model or client to have set a safe bound."""
    if isinstance(tree, exp.Select):
        existing = tree.args.get("limit")
        if existing is None:
            return tree.limit(max_row_limit)
        try:
            existing_value = int(existing.expression.this)
            if existing_value > max_row_limit:
                return tree.limit(max_row_limit)
        except (AttributeError, ValueError, TypeError):
            # Non-literal LIMIT expression (unexpected) — clamp defensively.
            return tree.limit(max_row_limit)
        return tree
    # Union/Intersect/Except: wrap defensively; SQLGlot supports .limit() on these too.
    return tree.limit(max_row_limit) if hasattr(tree, "limit") else tree
