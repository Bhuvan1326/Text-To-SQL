from fastapi import APIRouter

from app.models import ValidateRequest, ValidateResponse
from app.validators.readonly_allowlist import validate_read_only_query

router = APIRouter(prefix="/internal/sql")


@router.post("/validate", response_model=ValidateResponse)
async def validate(req: ValidateRequest) -> ValidateResponse:
    result = validate_read_only_query(
        sql=req.sql,
        dialect=req.dialect,
        authorized_tables=set(req.authorized_tables) if req.authorized_tables else None,
        max_row_limit=req.max_row_limit,
    )
    return ValidateResponse(
        validated=result.validated,
        read_only=result.read_only,
        issues=result.issues,
        unauthorized_identifiers=result.unauthorized_identifiers,
        tables_used=result.tables_used,
        columns_used=result.columns_used,
        normalized_query=result.normalized_query,
    )
