from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.backup_status import backup_status
from app.config import get_settings
from app.db import engine
from app.routers import (
    auth,
    debts,
    notifications,
    products,
    promo,
    purchases,
    push,
    reports,
    sales,
    shop,
    users,
)

settings = get_settings()

app = FastAPI(
    title="Shoe Shop API",
    # В продакшене документацию API не показываем
    docs_url="/api/docs" if settings.environment == "dev" else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if settings.environment == "dev" else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(products.router)
app.include_router(sales.router)
app.include_router(purchases.router)
app.include_router(notifications.router)
app.include_router(reports.router)
app.include_router(shop.router)
app.include_router(debts.router)
app.include_router(push.router)
app.include_router(promo.router)

Path(settings.media_dir).mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=settings.media_dir), name="media")


@app.get("/api/health")
def health() -> dict:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    out: dict = {"status": "ok", "version": settings.version}
    backup = backup_status(settings.backup_dir)
    if backup is not None:
        out["backup"] = backup
    return out
