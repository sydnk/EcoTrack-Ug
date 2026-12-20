from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .auth import router as auth_router
from .classification import router as classification_router
from .notifications import router as notifications_router
from .pickups import router as pickups_router


settings = get_settings()

app = FastAPI(
    title="EcoTrack API",
    version="0.1.0",
    description="Backend API for EcoTrack resident and collector services.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.frontend_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
app.include_router(auth_router)
app.include_router(classification_router)
app.include_router(pickups_router)
app.include_router(notifications_router)


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "ecotrack-api"}


@app.get("/api/health/database")
def database_health_check(session: Session = Depends(get_db)) -> dict[str, str]:
    session.execute(text("SELECT 1"))
    return {"status": "ok", "database": "reachable"}
