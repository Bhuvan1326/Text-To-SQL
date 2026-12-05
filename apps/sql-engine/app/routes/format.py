import sqlglot
from fastapi import APIRouter, HTTPException
from sqlglot.errors import ParseError

from app.models import FormatRequest, FormatResponse

router = APIRouter(prefix="/internal/sql")


@router.post("/format", response_model=FormatResponse)
async def format_sql(req: FormatRequest) -> FormatResponse:
    try:
        formatted = sqlglot.transpile(
            req.sql, read=req.dialect, write=req.dialect, pretty=True
        )
    except ParseError as e:
        raise HTTPException(status_code=422, detail=f"Could not format SQL: {e}") from e

    return FormatResponse(formatted="\n".join(formatted))
