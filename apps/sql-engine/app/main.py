"""
Text-To-SQL sql-engine — internal FastAPI service wrapping SQLGlot for SQL
parsing, dialect-aware formatting, and read-only safety validation.

This service is the sole authority for "is this query safe to execute"
(docs/THREAT_MODEL.md). It is never exposed outside the Docker network —
see infra/docker-compose.yml, where it has no published port to the host.
"""

from fastapi import FastAPI

from app.routes.format import router as format_router
from app.routes.health import router as health_router
from app.routes.parse import router as parse_router
from app.routes.validate import router as validate_router

app = FastAPI(
    title="Text-To-SQL sql-engine",
    description="Internal SQLGlot-backed SQL parsing/validation service. Not for external use.",
    version="0.1.0",
    docs_url="/internal/docs",
    openapi_url="/internal/openapi.json",
)

app.include_router(health_router)
app.include_router(validate_router)
app.include_router(format_router)
app.include_router(parse_router)
