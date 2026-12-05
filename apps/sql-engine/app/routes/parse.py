from fastapi import APIRouter, HTTPException

from app.ddl_parser import parse_ddl
from app.models import ParseDdlRequest, ParseDdlResponse

router = APIRouter(prefix="/internal/sql")


@router.post("/parse-ddl", response_model=ParseDdlResponse)
async def parse_ddl_route(req: ParseDdlRequest) -> ParseDdlResponse:
    try:
        tables, warnings = parse_ddl(req.ddl, req.dialect)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    return ParseDdlResponse(tables=tables, warnings=warnings)
