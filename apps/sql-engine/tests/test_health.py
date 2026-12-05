from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_returns_alive() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "success"
    assert body["data"]["status"] == "alive"
    assert "timestamp" in body["data"]
