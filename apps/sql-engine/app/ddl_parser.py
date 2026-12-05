"""
Parses CREATE TABLE DDL text into a structured schema representation
(docs/API_CONTRACT.md POST /api/schema/parse, input.type == "ddl_text").

This never executes anything and never touches real data — it only reads
the textual CREATE TABLE statements the user pasted or uploaded as a
schema-only .sql file (product spec Mode B: Schema-Only).
"""

from __future__ import annotations

import sqlglot
from sqlglot import exp
from sqlglot.errors import ParseError

from app.models import ParsedColumn, ParsedForeignKey, ParsedTable


def parse_ddl(ddl: str, dialect: str) -> tuple[list[ParsedTable], list[str]]:
    warnings: list[str] = []
    tables: list[ParsedTable] = []

    try:
        statements = [s for s in sqlglot.parse(ddl, read=dialect) if s is not None]
    except ParseError as e:
        raise ValueError(f"Could not parse the provided DDL: {e}") from e

    for stmt in statements:
        if not isinstance(stmt, exp.Create):
            # Silently skip non-CREATE-TABLE statements (e.g. stray
            # comments/INSERTs a user pasted alongside real DDL) but warn
            # so the user knows something was ignored, rather than failing
            # the whole paste over one unrelated line.
            if isinstance(stmt, exp.Expression):
                warnings.append(
                    f"Ignored non-CREATE-TABLE statement: {type(stmt).__name__}"
                )
            continue

        schema_node = stmt.this
        if not isinstance(schema_node, exp.Schema):
            warnings.append(
                "Skipped a CREATE statement with no column definitions (e.g. CREATE TABLE ... AS)."
            )
            continue

        table_name = schema_node.this.name if schema_node.this else None
        if not table_name:
            continue

        columns: list[ParsedColumn] = []
        foreign_keys: list[ParsedForeignKey] = []

        for col in schema_node.expressions:
            if not isinstance(col, exp.ColumnDef):
                continue

            col_name = col.this.name
            kind = col.args.get("kind")
            col_type = kind.sql(dialect=dialect) if kind is not None else "unknown"

            is_primary_key = False
            is_not_null = False

            for constraint in col.args.get("constraints", []):
                kind = constraint.args.get("kind")
                if isinstance(kind, exp.PrimaryKeyColumnConstraint):
                    is_primary_key = True
                elif isinstance(kind, exp.NotNullColumnConstraint):
                    is_not_null = True
                elif isinstance(kind, exp.Reference):
                    ref_table = kind.args.get("this")
                    ref_expressions = ref_table.expressions if ref_table else []
                    ref_table_name = (
                        ref_table.this.name if ref_table and ref_table.this else None
                    )
                    ref_column_name = (
                        ref_expressions[0].name if ref_expressions else None
                    )
                    if ref_table_name:
                        foreign_keys.append(
                            ParsedForeignKey(
                                column=col_name,
                                references_table=ref_table_name,
                                references_column=ref_column_name or "id",
                            )
                        )

            columns.append(
                ParsedColumn(
                    name=col_name,
                    type=col_type,
                    nullable=not is_not_null and not is_primary_key,
                    primary_key=is_primary_key,
                )
            )

        # Table-level PRIMARY KEY(...) / FOREIGN KEY(...) constraints
        # (as opposed to inline column constraints handled above).
        for constraint in schema_node.expressions:
            if isinstance(constraint, exp.PrimaryKey):
                for identifier in constraint.expressions:
                    name = (
                        identifier.name
                        if hasattr(identifier, "name")
                        else str(identifier)
                    )
                    for c in columns:
                        if c.name == name:
                            c.primary_key = True
                            c.nullable = False
            if isinstance(constraint, exp.ForeignKey):
                ref = constraint.args.get("reference")
                if ref is not None:
                    local_cols = [e.name for e in constraint.expressions]
                    ref_table_expr = ref.this
                    ref_table_name = (
                        ref_table_expr.this.name
                        if ref_table_expr and ref_table_expr.this
                        else None
                    )
                    ref_col_names = (
                        [e.name for e in ref_table_expr.expressions]
                        if ref_table_expr
                        else []
                    )
                    for i, local_col in enumerate(local_cols):
                        if ref_table_name:
                            foreign_keys.append(
                                ParsedForeignKey(
                                    column=local_col,
                                    references_table=ref_table_name,
                                    references_column=(
                                        ref_col_names[i]
                                        if i < len(ref_col_names)
                                        else "id"
                                    ),
                                )
                            )

        if not columns:
            warnings.append(
                f"Table '{table_name}' has no recognizable column definitions and was skipped."
            )
            continue

        tables.append(
            ParsedTable(name=table_name, columns=columns, foreign_keys=foreign_keys)
        )

    if not tables:
        warnings.append("No CREATE TABLE statements were found in the provided text.")

    return tables, warnings
