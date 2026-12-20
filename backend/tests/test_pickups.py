import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

import app.classification as classification_routes
import app.pickups as pickup_routes
from app.classifier import WastePrediction
from app.database import get_db
from app.main import app
from app.models import Base, Notification, PickupRequest, PickupStatusEvent, User
from app.security import create_access_token, hash_password


class StubWasteClassifier:
    def predict(self, contents: bytes) -> WastePrediction:
        assert contents
        return WastePrediction("Plastic", "plastic", 0.9, "test-model")


@pytest.fixture
def pickup_app(monkeypatch: pytest.MonkeyPatch, tmp_path):
    monkeypatch.setenv("AUTH_TOKEN_SECRET", "test-secret-with-more-than-thirty-two-characters")
    monkeypatch.setenv("UPLOAD_DIRECTORY", str(tmp_path / "private-uploads"))
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        resident = User(
            full_name="Resident User",
            phone="+256700123456",
            role="resident",
            password_hash=hash_password("test-resident-password"),
            approval_status="approved",
            is_active=True,
            division="Nakawa",
            zone="Zone 4",
        )
        collector = User(
            full_name="Collector User",
            phone="+256700654321",
            role="collector",
            password_hash=hash_password("test-collector-password"),
            approval_status="approved",
            is_active=True,
            division="Nakawa",
        )
        session.add_all([resident, collector])
        session.commit()
        resident_id, collector_id = resident.id, collector.id

    def override_get_db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    classifier = StubWasteClassifier()
    monkeypatch.setattr(pickup_routes, "get_classifier", lambda: classifier)
    monkeypatch.setattr(classification_routes, "get_classifier", lambda: classifier)
    with TestClient(app) as client:
        yield client, resident_id, collector_id, engine
    app.dependency_overrides.clear()
    engine.dispose()


def bearer(user_id: str, role: str) -> dict[str, str]:
    token, _ = create_access_token(user_id, role)
    return {"Authorization": f"Bearer {token}"}


def form_payload(**overrides):
    return {
        "waste_category": "plastic",
        "classification_source": "manual",
        "scheduled_at": "2026-12-21T08:00:00",
        "address": "Plot 12, Nakawa",
        "division": "Nakawa",
        "resident_note": "Please call on arrival.",
        **overrides,
    }


def test_resident_creates_photo_request_and_collector_updates_it(pickup_app) -> None:
    client, resident_id, collector_id, engine = pickup_app
    created = client.post(
        "/api/pickups",
        headers=bearer(resident_id, "resident"),
        data=form_payload(),
        files={"photo": ("waste.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
    )

    assert created.status_code == 201, created.text
    pickup = created.json()
    assert pickup["waste_category"] == "plastic"
    assert pickup["classification_source"] == "manual"
    assert pickup["predicted_label"] == "Plastic"
    assert pickup["confidence"] == 0.9
    assert pickup["model_version"] == "test-model"
    assert pickup["resident_name"] == "Resident User"
    assert pickup["photo_url"].endswith(f"{pickup['id']}/photo")

    photo = client.get(pickup["photo_url"], headers=bearer(collector_id, "collector"))
    assert photo.status_code == 200
    assert photo.content.startswith(b"\x89PNG\r\n\x1a\n")

    accepted = client.patch(
        f"/api/pickups/{pickup['id']}/status",
        headers=bearer(collector_id, "collector"),
        json={"status": "assigned", "message": "Collector accepted the pickup."},
    )
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "assigned"

    collected = client.patch(
        f"/api/pickups/{pickup['id']}/status",
        headers=bearer(collector_id, "collector"),
        json={"status": "collected"},
    )
    assert collected.status_code == 200
    assert collected.json()["status"] == "collected"

    resident_requests = client.get("/api/pickups", headers=bearer(resident_id, "resident"))
    assert [item["id"] for item in resident_requests.json()] == [pickup["id"]]

    with Session(engine) as session:
        events = session.scalars(
            select(PickupStatusEvent).where(PickupStatusEvent.request_id == pickup["id"])
        ).all()
    assert [event.to_status for event in events] == ["pending", "assigned", "collected"]


def test_classify_endpoint_returns_prediction_for_resident_photo(pickup_app) -> None:
    client, resident_id, _, _ = pickup_app
    response = client.post(
        "/api/classify",
        headers=bearer(resident_id, "resident"),
        files={"photo": ("waste.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
    )

    assert response.status_code == 200
    assert response.json() == {
        "predicted_label": "Plastic",
        "waste_category": "plastic",
        "confidence": 0.9,
        "model_version": "test-model",
    }


def test_cnn_pickup_uses_server_prediction_instead_of_submitted_category(pickup_app) -> None:
    client, resident_id, _, _ = pickup_app
    response = client.post(
        "/api/pickups",
        headers=bearer(resident_id, "resident"),
        data=form_payload(waste_category="metal", classification_source="cnn"),
        files={"photo": ("waste.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
    )

    assert response.status_code == 201
    assert response.json()["waste_category"] == "plastic"
    assert response.json()["classification_source"] == "cnn"


def test_pickup_updates_and_messages_create_recipient_notifications(pickup_app) -> None:
    client, resident_id, collector_id, engine = pickup_app
    created = client.post(
        "/api/pickups",
        headers=bearer(resident_id, "resident"),
        data=form_payload(),
        files={"photo": ("waste.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
    )
    request_id = created.json()["id"]

    collector_notifications = client.get(
        "/api/notifications",
        headers=bearer(collector_id, "collector"),
    )
    assert collector_notifications.status_code == 200
    assert collector_notifications.json()[0]["kind"] == "pickup_requested"
    assert collector_notifications.json()[0]["request_id"] == request_id

    accepted = client.patch(
        f"/api/pickups/{request_id}/status",
        headers=bearer(collector_id, "collector"),
        json={"status": "assigned", "message": "I will arrive between 8 and 10."},
    )
    assert accepted.status_code == 200
    sent = client.post(
        f"/api/pickups/{request_id}/messages",
        headers=bearer(collector_id, "collector"),
        json={"body": "Please keep the waste separated."},
    )
    assert sent.status_code == 201
    assert sent.json()["sender_name"] == "Collector User"

    resident_notifications = client.get(
        "/api/notifications",
        headers=bearer(resident_id, "resident"),
    )
    resident_updates = {
        item["kind"]: item["body"] for item in resident_notifications.json()
    }
    assert resident_updates == {
        "message": "Please keep the waste separated.",
        "pickup_status": "I will arrive between 8 and 10.",
    }

    messages = client.get(
        f"/api/pickups/{request_id}/messages",
        headers=bearer(resident_id, "resident"),
    )
    assert messages.status_code == 200
    assert messages.json()[0]["body"] == "Please keep the waste separated."

    marked_read = client.post(
        "/api/notifications/read",
        headers=bearer(resident_id, "resident"),
    )
    assert marked_read.json()["updated_count"] == 2
    assert all(
        item["is_read"]
        for item in client.get(
            "/api/notifications",
            headers=bearer(resident_id, "resident"),
        ).json()
    )
    with Session(engine) as session:
        assert session.scalar(select(Notification).where(Notification.recipient_id == collector_id))


def test_collector_cannot_create_or_claim_another_collectors_pickup(pickup_app) -> None:
    client, resident_id, collector_id, _ = pickup_app
    headers = bearer(collector_id, "collector")
    forbidden_create = client.post(
        "/api/pickups",
        headers=headers,
        data=form_payload(),
        files={"photo": ("waste.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
    )
    assert forbidden_create.status_code == 403

    created = client.post(
        "/api/pickups",
        headers=bearer(resident_id, "resident"),
        data=form_payload(),
        files={"photo": ("waste.png", b"\x89PNG\r\n\x1a\nimage-data", "image/png")},
    )
    request_id = created.json()["id"]
    claimed = client.patch(
        f"/api/pickups/{request_id}/status",
        headers=headers,
        json={"status": "collected"},
    )
    assert claimed.status_code == 409


def test_upload_rejects_file_with_invalid_image_signature(pickup_app) -> None:
    client, resident_id, _, engine = pickup_app
    response = client.post(
        "/api/pickups",
        headers=bearer(resident_id, "resident"),
        data=form_payload(),
        files={"photo": ("waste.png", b"not-an-image", "image/png")},
    )

    assert response.status_code == 415
    with Session(engine) as session:
        assert session.scalar(select(PickupRequest.id)) is None
