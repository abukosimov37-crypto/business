from datetime import UTC, datetime, timedelta

import jwt
from sqlalchemy import select

from app.config import get_settings
from app.models import LoginAttempt, User
from app.seed import create_user
from tests.conftest import PASSWORD, auth_headers, login


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok", "version": "dev"}


def test_password_stored_as_argon2_hash(db, users):
    u = db.scalar(select(User).where(User.login == "seller"))
    assert u.password_hash.startswith("$argon2")
    assert PASSWORD not in u.password_hash


def test_login_success_and_me(client, users):
    r = login(client, "seller")
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] == get_settings().access_token_minutes * 60
    me = client.get("/api/auth/me",
                    headers={"Authorization": f"Bearer {body['access_token']}"}).json()
    assert me["login"] == "seller"
    assert me["role"]["code"] == "seller"


def test_login_is_case_insensitive(client, users):
    assert login(client, "  SeLLeR ").status_code == 200


def test_wrong_password_and_unknown_login_look_the_same(client, users):
    a = login(client, "seller", "wrong-password")
    b = login(client, "nobody", "wrong-password")
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json() == {"detail": {"code": "invalid_credentials"}}


def test_inactive_user_cannot_login(client, db, users):
    u = db.get(User, users["seller"].id)
    u.is_active = False
    db.commit()
    r = login(client, "seller")
    assert r.status_code == 401
    assert r.json()["detail"]["code"] == "invalid_credentials"


def test_login_rate_limit(client, users):
    limit = get_settings().login_max_failures
    for _ in range(limit):
        assert login(client, "seller", "bad-password").status_code == 401
    # Даже верный пароль не принимается, пока действует блокировка
    r = login(client, "seller")
    assert r.status_code == 429
    assert r.json()["detail"]["code"] == "too_many_attempts"
    # Другие логины с того же IP пока работают
    assert login(client, "manager").status_code == 200


def test_rate_limit_window_expires(client, db, users):
    limit = get_settings().login_max_failures
    for _ in range(limit):
        login(client, "seller", "bad-password")
    assert login(client, "seller").status_code == 429
    # Сдвигаем неудачные попытки за пределы окна
    old = datetime.now(UTC) - timedelta(minutes=get_settings().login_window_minutes + 1)
    for a in db.scalars(select(LoginAttempt)).all():
        a.created_at = old
    db.commit()
    assert login(client, "seller").status_code == 200


def test_successful_login_resets_failure_counter(client, users):
    limit = get_settings().login_max_failures
    for _ in range(limit - 1):
        login(client, "seller", "bad-password")
    assert login(client, "seller").status_code == 200
    for _ in range(limit - 1):
        login(client, "seller", "bad-password")
    assert login(client, "seller").status_code == 200


def test_no_token_and_bad_token(client, users):
    assert client.get("/api/auth/me").status_code == 401
    r = client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"})
    assert r.status_code == 401


def test_forged_token_rejected(client, users):
    forged = jwt.encode({"sub": str(users["owner"].id), "ver": 0, "type": "access",
                         "exp": datetime.now(UTC) + timedelta(hours=1)},
                        "wrong-secret", algorithm="HS256")
    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"})
    assert r.status_code == 401


def test_expired_token_rejected(client, users):
    s = get_settings()
    expired = jwt.encode({"sub": str(users["owner"].id), "ver": 0, "type": "access",
                          "exp": datetime.now(UTC) - timedelta(seconds=1)},
                         s.jwt_secret, algorithm=s.jwt_algorithm)
    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"})
    assert r.status_code == 401


def test_refresh_rotation(client, users):
    tokens = login(client, "seller").json()
    r1 = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r1.status_code == 200
    new = r1.json()
    assert new["refresh_token"] != tokens["refresh_token"]
    # Повторное использование старого refresh-токена запрещено
    r2 = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r2.status_code == 401
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {new['access_token']}"})
    assert me.status_code == 200


def test_logout_revokes_refresh(client, users):
    tokens = login(client, "seller").json()
    assert client.post("/api/auth/logout",
                       json={"refresh_token": tokens["refresh_token"]}).status_code == 204
    r = client.post("/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r.status_code == 401


def test_change_password(client, users):
    h = auth_headers(client, "seller")
    r = client.post("/api/auth/change-password", headers=h,
                    json={"current_password": "wrong", "new_password": "new-password-1"})
    assert r.status_code == 400
    r = client.post("/api/auth/change-password", headers=h,
                    json={"current_password": PASSWORD, "new_password": "new-password-1"})
    assert r.status_code == 204
    # Старые токены больше не действуют
    assert client.get("/api/auth/me", headers=h).status_code == 401
    assert login(client, "seller").status_code == 401
    assert login(client, "seller", "new-password-1").status_code == 200



def test_login_with_cyrillic_lookalikes(client, db, users):
    create_user(db, "mexa1", "Тест", "seller", PASSWORD)
    # «mexa1», набранный русской раскладкой: м, е, х, а — кириллица
    assert login(client, "\u043c\u0435\u0445\u04301").status_code == 200
    # «SЕLLЕR» с заглавными кириллическими Е
    assert login(client, "S\u0415LL\u0415R").status_code == 200


def test_health_shows_backup_status(client, tmp_path, monkeypatch):
    from app.config import get_settings

    (tmp_path / "db_2026-12-01_0330.dump").write_bytes(b"x")
    (tmp_path / "db_2026-12-02_0330.dump").write_bytes(b"x")
    (tmp_path / "STATUS.txt").write_text("2026-12-02_0330 ok gdrive:secret-folder\n")
    monkeypatch.setattr(get_settings(), "backup_dir", str(tmp_path))
    data = client.get("/api/health").json()
    assert data["backup"] == {
        "dumps": 2,
        "latest": "2026-12-02_0330",
        "cloud": {"at": "2026-12-02_0330", "state": "ok"},
    }
    assert "secret-folder" not in str(data)
