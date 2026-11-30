"""Push-уведомления на телефоны сотрудников (Web Push, VAPID).

На iPhone работает для приложения, добавленного на экран «Домой» (iOS 16.4+), на Android и
компьютере — в браузере. Каждое уведомление в приложении (notify) дублируется push-сообщением
на все подписанные устройства сотрудника. Отправка — в фоне и только после того, как
транзакция с уведомлением сохранена (событие after_commit), чтобы не тормозить заказ и не
слать уведомление о том, что откатилось.
"""

import base64
import json
import logging
from concurrent.futures import Executor, ThreadPoolExecutor
from datetime import UTC, datetime
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid import Vapid02
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, event, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import SessionLocal
from app.models import AppSecret, PushSubscription

log = logging.getLogger("push")

VAPID_KEY = "vapid_private_pem"
TTL = 24 * 3600
# Сервер сам отправляет запрос на адрес подписки — разрешаем только настоящие push-сервисы
ALLOWED_HOSTS = ("push.apple.com", "fcm.googleapis.com", "push.services.mozilla.com",
                 "notify.windows.com")

executor: Executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="push")


def allowed_endpoint(url: str) -> bool:
    p = urlsplit(url)
    host = (p.hostname or "").lower()
    return p.scheme == "https" and any(host == h or host.endswith("." + h) for h in ALLOWED_HOSTS)


# ------------------------------------------------------------------ ключ VAPID


def _private_pem(db: Session) -> str:
    pem = db.scalar(select(AppSecret.value).where(AppSecret.key == VAPID_KEY))
    if pem:
        return pem
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    # Два процесса могли создать ключ одновременно — сохраняется первый
    db.execute(insert(AppSecret).values(key=VAPID_KEY, value=pem).on_conflict_do_nothing())
    db.commit()
    return db.scalar(select(AppSecret.value).where(AppSecret.key == VAPID_KEY))


def public_key(db: Session) -> str:
    """Публичный ключ для браузера (applicationServerKey), base64url без '='."""
    key = serialization.load_pem_private_key(_private_pem(db).encode(), password=None)
    raw = key.public_key().public_bytes(serialization.Encoding.X962,
                                        serialization.PublicFormat.UncompressedPoint)
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _claims_sub() -> str:
    origin = get_settings().cors_origins.split(",")[0].strip()
    return origin if origin.startswith("https://") else "mailto:noreply@localhost"


# ------------------------------------------------------------------ отправка


def url_for(kind: str, data: dict | None) -> str:
    if kind.startswith("order"):
        return "/orders"
    return "/notifications"


def send_to_users(user_ids: list[int], payload: dict) -> dict:
    """Отправить сообщение на все устройства сотрудников. Возвращает {sent, failed}."""
    sent = failed = 0
    with SessionLocal() as db:
        subs = db.scalars(select(PushSubscription)
                          .where(PushSubscription.user_id.in_(user_ids))).all()
        if not subs:
            return {"sent": 0, "failed": 0}
        vapid = Vapid02.from_pem(_private_pem(db).encode())
        body = json.dumps(payload, ensure_ascii=False)
        dead: list[int] = []
        for s in subs:
            try:
                webpush({"endpoint": s.endpoint, "keys": {"p256dh": s.p256dh, "auth": s.auth}},
                        data=body, vapid_private_key=vapid,
                        vapid_claims={"sub": _claims_sub()}, ttl=TTL,
                        headers={"Urgency": "high"}, timeout=10)
                s.last_ok_at = datetime.now(UTC)
                sent += 1
            except WebPushException as e:
                code = getattr(e.response, "status_code", None)
                if code in (404, 410):  # подписка больше не действует (удалили приложение и т.п.)
                    dead.append(s.id)
                log.warning("push не доставлен (%s): %s", code, s.endpoint[:60])
                failed += 1
            except Exception:  # сеть и т.п. — не роняем отправку остальным
                log.exception("push: ошибка отправки")
                failed += 1
        if dead:
            db.execute(delete(PushSubscription).where(PushSubscription.id.in_(dead)))
        db.commit()
    return {"sent": sent, "failed": failed}


def queue(db: Session, user_ids: set[int], kind: str, title: str, body: str,
          data: dict | None) -> None:
    """Запомнить push для отправки после успешного commit этой сессии."""
    payload = {"title": title, "body": body, "url": url_for(kind, data), "tag": kind}
    if data and "order_id" in data:
        payload["tag"] = f"order-{data['order_id']}"
    db.info.setdefault("pending_push", []).append((sorted(user_ids), payload))


def _submit(user_ids: list[int], payload: dict) -> None:
    def run() -> None:
        try:
            send_to_users(user_ids, payload)
        except Exception:
            log.exception("push: сбой фоновой отправки")
    executor.submit(run)


@event.listens_for(Session, "after_commit")
def _after_commit(session: Session) -> None:
    for user_ids, payload in session.info.pop("pending_push", []):
        _submit(user_ids, payload)


@event.listens_for(Session, "after_rollback")
def _after_rollback(session: Session) -> None:
    session.info.pop("pending_push", None)
