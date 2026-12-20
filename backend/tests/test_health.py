from fastapi.testclient import TestClient

from app.main import app


def test_health_endpoint_is_available_without_database_configuration() -> None:
    response = TestClient(app).get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "ecotrack-api"}


def test_local_frontend_origin_is_allowed_for_api_requests() -> None:
    response = TestClient(app).options(
        "/api/auth/login",
        headers={
            "Origin": "http://127.0.0.1:5500",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://127.0.0.1:5500"
