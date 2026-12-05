from __future__ import annotations

from pydantic import BaseModel, Field


class ValidateRequest(BaseModel):
    sql: str = Field(..., min_length=1, max_length=20_000)
    dialect: str = Field(
        ..., description="SQLGlot dialect name, e.g. 'sqlite', 'postgres', 'mysql'"
    )
    authorized_tables: list[str] = Field(
        default_factory=list,
        description="Table names the query is allowed to reference",
    )
    max_row_limit: int = Field(default=1000, gt=0, le=100_000)


class ValidateResponse(BaseModel):
    validated: bool
    read_only: bool
    issues: list[str]
    unauthorized_identifiers: list[str]
    tables_used: list[str]
    columns_used: list[str]
    normalized_query: str | None


class FormatRequest(BaseModel):
    sql: str = Field(..., min_length=1, max_length=20_000)
    dialect: str


class FormatResponse(BaseModel):
    formatted: str


class ParseDdlRequest(BaseModel):
    ddl: str = Field(..., min_length=1, max_length=200_000)
    dialect: str


class ParsedColumn(BaseModel):
    name: str
    type: str
    nullable: bool
    primary_key: bool


class ParsedForeignKey(BaseModel):
    column: str
    references_table: str
    references_column: str


class ParsedTable(BaseModel):
    name: str
    columns: list[ParsedColumn]
    foreign_keys: list[ParsedForeignKey]


class ParseDdlResponse(BaseModel):
    tables: list[ParsedTable]
    warnings: list[str]
