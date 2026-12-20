from sqlalchemy import create_engine, inspect

from app.models import Base


def test_model_metadata_creates_all_application_tables() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)

    assert set(inspect(engine).get_table_names()) == {
        "users",
        "pickup_requests",
        "pickup_status_events",
        "pickup_messages",
        "notifications",
    }
