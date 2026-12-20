import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

@dataclass(frozen=True)
class Settings:
    database_url: str | None
    frontend_origins: tuple[str, ...]
    auth_token_secret: str | None
    auth_token_minutes: int
    upload_directory: Path
    waste_model_path: Path


def get_settings() -> Settings:
    project_root = Path(__file__).resolve().parents[2]
    model_path = Path(
        os.getenv("WASTE_MODEL_PATH", str(project_root / "ecotrack_waste_model.tflite"))
    ).expanduser()
    if not model_path.is_absolute():
        model_path = project_root / model_path
    origins = tuple(
        origin.strip()
        for origin in os.getenv(
            "FRONTEND_ORIGINS",
            "http://localhost:5500,http://127.0.0.1:5500,http://localhost:8000,http://127.0.0.1:8000",
        ).split(",")
        if origin.strip()
    )
    return Settings(
        database_url=os.getenv("DATABASE_URL"),
        frontend_origins=origins,
        auth_token_secret=os.getenv("AUTH_TOKEN_SECRET"),
        auth_token_minutes=int(os.getenv("AUTH_TOKEN_MINUTES", "60")),
        upload_directory=Path(
            os.getenv("UPLOAD_DIRECTORY", str(project_root / "backend" / "uploads"))
        ).resolve(),
        waste_model_path=model_path.resolve(),
    )
