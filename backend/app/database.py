from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.engine import make_url

from .config import get_settings


@lru_cache(maxsize=1)
def get_session_factory() -> sessionmaker[Session]:
    database_url = get_settings().database_url
    if not database_url:
        raise RuntimeError("DATABASE_URL must be configured before using database routes.")

    url = make_url(database_url)
    if url.get_backend_name() not in {"mysql", "sqlite"}:
        raise RuntimeError("DATABASE_URL must point to MySQL; SQLite is allowed for tests.")

    engine_options = {"pool_pre_ping": True}
    if url.get_backend_name() == "mysql":
        engine_options["pool_recycle"] = 1800

    engine = create_engine(database_url, **engine_options)
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    factory = get_session_factory()
    with factory() as session:
        yield session
