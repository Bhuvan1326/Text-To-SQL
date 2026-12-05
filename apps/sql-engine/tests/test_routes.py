from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_validate_route_accepts_safe_select() -> None:
    resp = client.post(
        "/internal/sql/validate",
        json={
            "sql": "SELECT name FROM employees ORDER BY salary DESC LIMIT 10",
            "dialect": "sqlite",
            "authorized_tables": ["employees"],
            "max_row_limit": 1000,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["validated"] is True
    assert body["tables_used"] == ["employees"]


def test_validate_route_rejects_drop() -> None:
    resp = client.post(
        "/internal/sql/validate",
        json={
            "sql": "DROP TABLE employees",
            "dialect": "sqlite",
            "authorized_tables": ["employees"],
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["validated"] is False


def test_validate_route_rejects_oversized_sql_payload() -> None:
    resp = client.post(
        "/internal/sql/validate",
        json={
            "sql": "SELECT 1",
            "dialect": "sqlite",
            "authorized_tables": [],
            "max_row_limit": 999999999,
        },
    )
    assert resp.status_code == 422  # exceeds max_row_limit's le=100_000 constraint


def test_format_route() -> None:
    resp = client.post(
        "/internal/sql/format",
        json={"sql": "select id,name from employees", "dialect": "sqlite"},
    )
    assert resp.status_code == 200
    assert "SELECT" in resp.json()["formatted"]


def test_format_route_rejects_malformed_sql() -> None:
    resp = client.post(
        "/internal/sql/format", json={"sql": "SELECT FROM WHERE", "dialect": "sqlite"}
    )
    assert resp.status_code == 422


def test_parse_ddl_route() -> None:
    resp = client.post(
        "/internal/sql/parse-ddl",
        json={
            "ddl": "CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)",
            "dialect": "sqlite",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["tables"][0]["name"] == "t"
