import os

# Тесты работают с отдельной БД; переменная должна быть задана до импорта app
os.environ.setdefault(
    "SHOP_DATABASE_URL", "postgresql+psycopg://shop:shop@localhost:5432/shop_test"
)
os.environ.setdefault("SHOP_MEDIA_DIR", "/tmp/shop_test_media")

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import create_user, sync_roles  # noqa: E402

PASSWORD = "Secret-pass-123"


@pytest.fixture(scope="session", autouse=True)
def _migrate():
    assert "shop_test" in str(engine.url), "тесты должны идти на тестовой БД"
    cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
    cfg.set_main_option("script_location",
                        os.path.join(os.path.dirname(__file__), "..", "alembic"))
    cfg.set_main_option("sqlalchemy.url",
                        engine.url.render_as_string(hide_password=False))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture(autouse=True)
def _clean_db():
    with engine.begin() as conn:
        tables = conn.execute(text(
            "SELECT string_agg(quote_ident(tablename), ', ') FROM pg_tables "
            "WHERE schemaname='public' AND tablename <> 'alembic_version'"
        )).scalar()
        conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    with SessionLocal() as db:
        sync_roles(db)
    yield


@pytest.fixture
def db():
    with SessionLocal() as s:
        yield s


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture
def users(db):
    """По одному пользователю каждой роли. Логин совпадает с кодом роли."""
    return {
        role: create_user(db, role, f"Тест {role}", role, PASSWORD)
        for role in ("seller", "manager", "accountant", "owner")
    }


def login(client: TestClient, login_name: str, password: str = PASSWORD):
    return client.post("/api/auth/login", json={"login": login_name, "password": password})


def auth_headers(client: TestClient, login_name: str, password: str = PASSWORD) -> dict:
    r = login(client, login_name, password)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}
