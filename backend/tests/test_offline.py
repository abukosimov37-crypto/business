import uuid

import pytest
from sqlalchemy import select

from app.models import Notification, Sale
from tests.conftest import auth_headers

OFFLINE = {"X-Offline-Sync": "1"}


@pytest.fixture
def mgr(client, users):
    return auth_headers(client, "manager")


@pytest.fixture
def vid(client, mgr):
    r = client.post("/api/products", headers=mgr, json={"name": "Кроссовки Urban Run",
        "variants": [{"size": "42", "price_minor": 45000, "cost_minor": 30000, "stock": 1}]})
    return r.json()["variants"][0]["id"]


def test_offline_sale_syncs_with_phone_time(client, db, users, vid):
    seller = {**auth_headers(client, "seller"), **OFFLINE}
    cu = str(uuid.uuid4())
    r = client.post("/api/sales", headers=seller, json={
        "client_uuid": cu, "items": [{"variant_id": vid}], "sold_at": "2026-11-29T10:15:00Z"})
    assert r.status_code == 201
    # повторная отправка той же очереди (обрыв связи после записи) — без дубля
    r2 = client.post("/api/sales", headers=seller, json={
        "client_uuid": cu, "items": [{"variant_id": vid}], "sold_at": "2026-11-29T10:15:00Z"})
    assert r2.status_code == 200 and r2.json()["id"] == r.json()["id"]
    assert len(db.scalars(select(Sale)).all()) == 1


def test_offline_sale_rejected_notifies_seller_and_managers(client, db, users, mgr, vid):
    # пока продавец был без сети, менеджер продал последнюю пару
    client.post("/api/sales", headers=mgr, json={"items": [{"variant_id": vid}]})
    seller = {**auth_headers(client, "seller"), **OFFLINE}
    r = client.post("/api/sales", headers=seller, json={
        "client_uuid": str(uuid.uuid4()), "items": [{"variant_id": vid}]})
    assert r.status_code == 409
    got = {n.user_id: n for n in db.scalars(select(Notification)).all()}
    assert set(got) == {users["seller"].id, users["manager"].id, users["owner"].id}
    n = got[users["seller"].id]
    assert n.kind == "offline_sale_rejected"
    assert "Urban Run" in n.body and "закончился" in n.body
    # продавец видит уведомление в приложении и может отметить прочитанным
    h = auth_headers(client, "seller")
    body = client.get("/api/notifications", headers=h).json()
    assert body["unread"] == 1 and body["items"][0]["title"] == "Продажа без сети не записана"
    assert client.post("/api/notifications/read-all", headers=h).status_code == 204
    assert client.get("/api/notifications", headers=h).json()["unread"] == 0
    # бухгалтер такие уведомления не получает
    assert users["accountant"].id not in got


def test_online_rejection_does_not_notify(client, db, users, mgr, vid):
    client.post("/api/sales", headers=mgr, json={"items": [{"variant_id": vid}]})
    seller = auth_headers(client, "seller")
    assert client.post("/api/sales", headers=seller, json={
        "items": [{"variant_id": vid}]}).status_code == 409
    assert db.scalars(select(Notification)).all() == []


def test_cannot_read_others_notification(client, db, users, mgr, vid):
    client.post("/api/sales", headers=mgr, json={"items": [{"variant_id": vid}]})
    client.post("/api/sales", headers={**auth_headers(client, "seller"), **OFFLINE},
                json={"items": [{"variant_id": vid}]})
    mine = db.scalar(select(Notification).where(Notification.user_id == users["seller"].id))
    acc = auth_headers(client, "accountant")
    assert client.post(f"/api/notifications/{mine.id}/read", headers=acc).status_code == 404


def test_offline_catalog_hides_cost_from_seller(client, users, mgr, vid):
    seller = auth_headers(client, "seller")
    body = client.get("/api/catalog/offline", headers=seller).json()
    assert body["items"][0]["variants"][0]["barcode"]
    assert "cost_minor" not in str(body)
    assert "cost_minor" in str(client.get("/api/catalog/offline", headers=mgr).json())
