"""
Configuration for the sql-engine service.

This service is internal-only (see docs/ARCHITECTURE.md §2): it is reached
solely by apps/api over the container network, never directly by a browser,
and it never holds database credentials or makes outbound connections to a
user's database itself — it only parses, validates, and formats SQL text.
"""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    host: str = os.environ.get("SQL_ENGINE_HOST", "0.0.0.0")
    port: int = int(os.environ.get("SQL_ENGINE_PORT", "4100"))
    log_level: str = os.environ.get("LOG_LEVEL", "info")


def get_settings() -> Settings:
    return Settings()
