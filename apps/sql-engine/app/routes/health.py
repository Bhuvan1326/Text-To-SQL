from datetime import datetime, timezone

from fastapi import APIRouter

router = APIRouter()


@router.get("/health")
async def health() -> dict:
    """Liveness only — no dependency checks, matches apps/api's /health contract."""
    return {
        "status": "success",
        "data": {
            "status": "alive",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    }
