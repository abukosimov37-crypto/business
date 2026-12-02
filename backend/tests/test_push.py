import base64
import json
import os
import uuid

import http_ece
import pytest
import pywebpush
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy import select

from app import push
from app.models import PushSubscription
from tests.conftest import auth_headers


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


class Phone:
    """Имитация телефона: свои ключи шифрования, как у настоящей подписки браузера."""

    def __init__(self, host="web.push.apple.com"):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = os.urandom(16)
        self.endpoint = f"https://{host}/QG{uuid.uuid4().hex}"

    def subscription(self):
        pub = self.key.public_key().public_bytes(serialization.Encoding.X962,
                                                 serialization.PublicFormat.UncompressedPoint)
        return {"endpoint": self.endpoint, "keys": {"p256dh": b64(pub), "auth": b64(self.auth)}}

    def decrypt(self, body: bytes) -> dict:
        return json.loads(http_ece.decrypt(body, private_key=self.key, auth_secret=self.auth,
                                           version="aes128gcm"))


class FakePushService:
    """Подменяет сервер Apple/Google: принимает запросы, отвечает заданным кодом."""

    def __init__(self):
        self.requests = []
        self.status = {}

    def post(self, url, data=None, headers=None, timeout=None, **kw):
        self.requests.append({"url": url, "data": data, "headers": headers})
        code = self.status.get(url, 201)

        class R:
            status_code = code
            reason = "Gone" if code == 410 else "Created"
            text = ""
            headers = {}
        return R()


class SyncExecutor:
    def submit(self, fn, *a, **kw):
        fn(*a, **kw)


@pytest.fixture
def service(monkeypatch):
    s = FakePushService()
    monkeypatch.setattr(pywebpush.requests, "post", s.post)
    monkeypatch.setattr(push, "executor", SyncExecutor())
    return s


def test_key_is_stable_and_valid(client, users):
    h = auth_headers(client, "seller")
    k1 = client.get("/api/push/key", headers=h).json()["key"]
    k2 = client.get("/api/push/key", headers=h).json()["key"]
    assert k1 == k2
    raw = base64.urlsafe_b64decode(k1 + "=" * (-len(k1) % 4))
    assert len(raw) == 65 and raw[0] == 4  # несжатая точка P-256 — как ждёт браузер
    assert client.get("/api/push/key").status_code == 401


def test_subscribe_validation_and_unsubscribe(client, db, users):
    h = auth_headers(client, "manager")
    phone = Phone()
    def sub():
        return client.post("/api/push/subscribe", headers=h, json=phone.subscription())
    assert sub().status_code == 204
    assert sub().status_code == 204  # повторная подписка того же телефона не плодит записи
    assert len(db.scalars(select(PushSubscription)).all()) == 1
    assert db.scalar(select(PushSubscription).where(PushSubscription.endpoint == phone.endpoint))
    # адрес не push-сервиса — нельзя (сервер не будет слать запросы куда попало)
    for bad in ("http://web.push.apple.com/x", "https://evil.example.com/x",
                "https://169.254.169.254/latest", "https://web.push.apple.com.evil.com/x"):
        sub = phone.subscription() | {"endpoint": bad}
        r = client.post("/api/push/subscribe", headers=h, json=sub)
        assert r.status_code == 422, bad
    assert client.post("/api/push/unsubscribe", headers=h,
                       json={"endpoint": phone.endpoint}).status_code == 204
    db.expire_all()
    assert db.scalar(select(PushSubscription)) is None


def test_test_push_is_encrypted_for_the_phone(client, users, service):
    h = auth_headers(client, "seller")
    phone = Phone()
    client.post("/api/push/subscribe", headers=h, json=phone.subscription())
    r = client.post("/api/push/test", headers=h)
    assert r.json() == {"sent": 1, "failed": 0}
    req = service.requests[0]
    assert req["url"] == phone.endpoint
    assert req["headers"]["content-encoding"] == "aes128gcm"
    assert req["headers"]["authorization"].startswith("vapid t=")
    assert req["headers"]["Urgency"] == "high"
    msg = phone.decrypt(req["data"])  # расшифровывается только ключом этого телефона
    assert msg["title"].startswith("NYXO")


def test_new_order_pushes_to_managers_only(client, db, users, service):
    mgr, seller = Phone(), Phone("fcm.googleapis.com")
    client.post("/api/push/subscribe", headers=auth_headers(client, "manager"),
                json=mgr.subscription())
    client.post("/api/push/subscribe", headers=auth_headers(client, "seller"),
                json=seller.subscription())
    p = client.post("/api/products", headers=auth_headers(client, "manager"), json={
        "name": "Кеды", "variants": [{"size": "42", "price_minor": 45000, "stock": 3}]}).json()
    r = client.post("/api/public/orders", json={
        "client_token": str(uuid.uuid4()), "name": "Алишер", "phone": "93 123 45 67",
        "address": "Душанбе, Рудаки 10", "items": [{"variant_id": p["variants"][0]["id"]}],
        "consent": True})
    assert r.status_code == 201
    urls = [x["url"] for x in service.requests]
    assert urls == [mgr.endpoint]  # продавцу заказы не приходят
    msg = mgr.decrypt(service.requests[0]["data"])
    assert msg["title"] == f"Новый заказ №{r.json()['id']}"
    assert "450 смн" in msg["body"] and msg["url"] == "/orders"


def test_dead_subscription_is_removed(client, db, users, service):
    h = auth_headers(client, "owner")
    phone = Phone()
    client.post("/api/push/subscribe", headers=h, json=phone.subscription())
    service.status[phone.endpoint] = 410  # приложение удалили с телефона
    assert client.post("/api/push/test", headers=h).json() == {"sent": 0, "failed": 1}
    db.expire_all()
    assert db.scalar(select(PushSubscription)) is None


def test_no_push_when_transaction_rolls_back(db, users, service):
    from app.routers.notifications import managers, notify
    phone = Phone()
    db.add(PushSubscription(user_id=users["manager"].id, endpoint=phone.endpoint,
                            p256dh=phone.subscription()["keys"]["p256dh"],
                            auth=phone.subscription()["keys"]["auth"]))
    db.commit()
    notify(db, managers(db), "order_new", "Заказ", "")
    db.rollback()
    db.commit()
    assert service.requests == []
