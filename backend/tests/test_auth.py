import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import get_db
from app.main import app
from app.models import Base


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AUTH_TOKEN_SECRET", "test-secret-with-more-than-thirty-two-characters")
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)

    def override_get_db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    engine.dispose()


def resident_payload(**overrides):
    return {
        "full_name": "Aisha Namusoke",
        "phone": "+256 700 123 456",
        "email": "Aisha@example.com",
        "password": "secure-resident-password",
        "role": "resident",
        "division": "Nakawa",
        **overrides,
    }


def test_resident_can_register_sign_in_and_read_own_profile(client: TestClient) -> None:
    registered = client.post("/api/auth/register", json=resident_payload())

    assert registered.status_code == 201
    assert registered.json()["approval_status"] == "approved"
    assert "password_hash" not in registered.json()["user"]

    logged_in = client.post(
        "/api/auth/login",
        json={
            "identity": "AISHA@example.com",
            "password": "secure-resident-password",
            "role": "resident",
        },
    )
    assert logged_in.status_code == 200
    token = logged_in.json()["access_token"]

    profile = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert profile.status_code == 200
    assert profile.json()["phone"] == "+256700123456"


def test_collector_account_requires_approval_before_sign_in(client: TestClient) -> None:
    payload = resident_payload(
        phone="0770123456",
        email=None,
        role="collector",
    )
    registered = client.post("/api/auth/register", json=payload)

    assert registered.status_code == 201
    assert registered.json()["approval_status"] == "pending"
    login = client.post(
        "/api/auth/login",
        json={
            "identity": "0770123456",
            "password": payload["password"],
            "role": "collector",
        },
    )
    assert login.status_code == 403


def test_public_registration_rejects_admin_role(client: TestClient) -> None:
    response = client.post("/api/auth/register", json=resident_payload(role="admin"))

    assert response.status_code == 422


def test_login_rejects_invalid_password_and_role(client: TestClient) -> None:
    client.post("/api/auth/register", json=resident_payload())

    bad_password = client.post(
        "/api/auth/login",
        json={
            "identity": "+256700123456",
            "password": "wrong-password",
            "role": "resident",
        },
    )
    wrong_role = client.post(
        "/api/auth/login",
        json={
            "identity": "+256700123456",
            "password": "secure-resident-password",
            "role": "admin",
        },
    )

    assert bad_password.status_code == 401
    assert wrong_role.status_code == 401
