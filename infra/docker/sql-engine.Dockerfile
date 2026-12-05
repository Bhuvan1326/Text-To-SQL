# syntax=docker/dockerfile:1

FROM python:3.12-slim AS base
WORKDIR /app

# System deps kept minimal; sql-engine has no database drivers or network
# egress requirements beyond serving its own internal HTTP API.
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY apps/sql-engine/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

RUN groupadd -r sqlengine && useradd -r -g sqlengine sqlengine
COPY apps/sql-engine/app ./app
RUN chown -R sqlengine:sqlengine /app
USER sqlengine

EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=5 \
  CMD curl -f http://localhost:4100/health || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "4100"]
