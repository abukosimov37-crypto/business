"""Бизнес-правила раздела 7 ТЗ: остаток, себестоимость, отмена продаж."""

import threading
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.db import SessionLocal
from app.main import app
from app.models import AuditLog, Sale, SaleChannel, SaleItem, StockMovement, User, Variant
from app.routers.sales import SaleIn, create_sale
from tests.conftest import auth_headers


@pytest.fixture
def mgr(client, users):
    return auth_headers(client, "manager")


@pytest.fixture
def seller(client, users):
    return auth_headers(client, "seller")


@pytest.fixture
def variant(client, mgr):
    r = client.post("/api/products", headers=mgr, json={
        "name": "Кроссовки", "variants": [
            {"size": "42", "barcode": "4601234567893", "price_minor": 45000,
             "cost_minor": 30000, "stock": 2}]})
    assert r.status_code == 201
    return r.json()["variants"][0]


def stock_of(db, vid):
    db.expire_all()
    return db.get(Variant, vid).stock


def sell(client, h, vid, qty=1, **extra):
    return client.post("/api/sales", headers=h,
                       json={"items": [{"variant_id": vid, "quantity": qty, **extra}], **(
                           {"client_uuid": extra.pop("client_uuid")} if "client_uuid" in extra
                           else {})})


# ------------------------------------------------ правило 2: не в минус


def test_sale_decrements_stock_and_records_movement(client, db, seller, variant):
    r = sell(client, seller, variant["id"])
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["total_minor"] == 45000 and body["channel"] == "store"
    assert stock_of(db, variant["id"]) == 1
    mv = db.scalars(select(StockMovement).where(StockMovement.kind == "sale")).one()
    assert mv.delta == -1 and mv.stock_after == 1 and mv.sale_id == body["id"]


def test_cannot_sell_more_than_stock(client, db, seller, variant):
    r = sell(client, seller, variant["id"], qty=3)
    assert r.status_code == 409
    d = r.json()["detail"]
    assert d["code"] == "insufficient_stock" and d["available"] == 2
    assert stock_of(db, variant["id"]) == 2
    assert db.scalar(select(func.count()).select_from(Sale)) == 0  # ничего не записалось


def test_sell_to_zero_then_refuse(client, db, seller, variant):
    assert sell(client, seller, variant["id"], qty=2).status_code == 201
    assert stock_of(db, variant["id"]) == 0
    r = sell(client, seller, variant["id"])
    assert r.status_code == 409 and r.json()["detail"]["available"] == 0


def test_same_variant_twice_in_one_sale_is_summed(client, db, seller, variant):
    r = client.post("/api/sales", headers=seller, json={"items": [
        {"variant_id": variant["id"]}, {"variant_id": variant["id"]},
        {"variant_id": variant["id"]}]})
    assert r.status_code == 409  # 3 > 2: не проскочит по частям
    assert stock_of(db, variant["id"]) == 2


def test_concurrent_sales_of_last_pairs_never_go_negative(client, mgr, db, variant):
    """10 телефонов одновременно продают последние 2 пары."""
    tokens = []
    for _ in range(10):
        tokens.append(auth_headers(client, "seller"))
    results: list[int] = []
    barrier = threading.Barrier(10)

    def worker(h):
        with TestClient(app) as c:
            barrier.wait()
            results.append(c.post("/api/sales", headers=h, json={
                "items": [{"variant_id": variant["id"]}]}).status_code)

    threads = [threading.Thread(target=worker, args=(h,)) for h in tokens]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == [201, 201] + [409] * 8, results
    assert stock_of(db, variant["id"]) == 0
    assert db.scalar(select(func.count()).select_from(Sale)) == 2


# ------------------------------------------------ правило 1: единый склад


def test_store_and_online_share_one_stock(db, users, variant):
    with SessionLocal() as s:
        u = s.get(User, users["seller"].id)
        create_sale(s, SaleIn(items=[{"variant_id": variant["id"]}]), u, SaleChannel.store, None)
        create_sale(s, SaleIn(items=[{"variant_id": variant["id"]}]), u, SaleChannel.online,
                    None)
        s.commit()
    assert stock_of(db, variant["id"]) == 0
    channels = sorted(c.value for c in db.scalars(select(Sale.channel)).all())
    assert channels == ["online", "store"]


# ------------------------------------------------ правило 3: себестоимость фиксируется


def test_cost_is_frozen_at_sale_time(client, db, mgr, seller, variant):
    sid = sell(client, seller, variant["id"]).json()["id"]
    client.patch(f"/api/variants/{variant['id']}", headers=mgr,
                 json={"cost_minor": 99000, "price_minor": 120000})
    item = db.scalars(select(SaleItem).where(SaleItem.sale_id == sid)).one()
    assert item.cost_minor == 30000 and item.price_minor == 45000
    r = client.get(f"/api/sales/{sid}", headers=mgr).json()
    assert r["profit_minor"] == 15000


# ------------------------------------------------ правило 4: удалить нельзя, только отменить


def test_sale_cannot_be_deleted(client, mgr, seller, variant):
    sid = sell(client, seller, variant["id"]).json()["id"]
    assert client.delete(f"/api/sales/{sid}", headers=mgr).status_code == 405


def test_cancel_returns_stock_and_is_logged(client, db, mgr, seller, variant, users):
    sid = sell(client, seller, variant["id"], qty=2).json()["id"]
    assert stock_of(db, variant["id"]) == 0
    r = client.post(f"/api/sales/{sid}/cancel", headers=mgr, json={"reason": "Брак"})
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert stock_of(db, variant["id"]) == 2
    s = db.get(Sale, sid)
    assert s.cancel_reason == "Брак" and s.cancelled_by == users["manager"].id
    mv = db.scalars(select(StockMovement).where(StockMovement.kind == "cancel")).one()
    assert mv.delta == 2
    assert db.scalar(select(AuditLog).where(AuditLog.action == "sale_cancel"))
    # повторная отмена не вернёт товар дважды
    r = client.post(f"/api/sales/{sid}/cancel", headers=mgr, json={"reason": "ещё раз"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "already_cancelled"
    assert stock_of(db, variant["id"]) == 2


def test_seller_and_accountant_cannot_cancel(client, users, seller, variant):
    sid = sell(client, seller, variant["id"]).json()["id"]
    for h in (seller, auth_headers(client, "accountant")):
        assert client.post(f"/api/sales/{sid}/cancel", headers=h,
                           json={"reason": "x"}).status_code == 403


def test_cancel_requires_reason(client, mgr, seller, variant):
    sid = sell(client, seller, variant["id"]).json()["id"]
    assert client.post(f"/api/sales/{sid}/cancel", headers=mgr,
                       json={"reason": ""}).status_code == 422


# ------------------------------------------------ офлайн: без дублей


def test_resending_same_client_uuid_does_not_duplicate(client, db, seller, variant):
    cu = str(uuid.uuid4())
    body = {"client_uuid": cu, "items": [{"variant_id": variant["id"]}]}
    r1 = client.post("/api/sales", headers=seller, json=body)
    r2 = client.post("/api/sales", headers=seller, json=body)
    assert r1.status_code == 201 and r2.status_code == 200
    assert r1.json()["id"] == r2.json()["id"]
    assert stock_of(db, variant["id"]) == 1


def test_offline_sold_at_is_kept_if_plausible(client, seller, variant):
    r = client.post("/api/sales", headers=seller, json={
        "items": [{"variant_id": variant["id"]}], "sold_at": "2020-01-01T10:00:00Z"})
    assert not r.json()["sold_at"].startswith("2020")  # неправдоподобное время отброшено


# ------------------------------------------------ цена при продаже и права


def test_seller_cannot_change_price(client, db, seller, variant):
    r = sell(client, seller, variant["id"], price_minor=1000)
    assert r.status_code == 403
    assert stock_of(db, variant["id"]) == 2
    # своя же цена — можно
    assert sell(client, seller, variant["id"], price_minor=45000).status_code == 201


def test_manager_can_override_price_and_it_is_logged(client, db, mgr, variant):
    r = sell(client, mgr, variant["id"], price_minor=40000)
    assert r.status_code == 201 and r.json()["total_minor"] == 40000
    e = db.scalar(select(AuditLog).where(AuditLog.action == "sale_price_override"))
    assert e.old_values == {"price_minor": 45000} and e.new_values["price_minor"] == 40000


def test_accountant_cannot_sell(client, users, variant):
    h = auth_headers(client, "accountant")
    assert sell(client, h, variant["id"]).status_code == 403


def test_seller_sees_only_own_sales_without_cost(client, users, mgr, seller, variant):
    sell(client, seller, variant["id"])
    sell(client, mgr, variant["id"])
    mine = client.get("/api/sales", headers=seller).json()["items"]
    assert len(mine) == 1 and mine[0]["seller_id"] == users["seller"].id
    assert "cost_minor" not in str(mine) and "profit_minor" not in mine[0]
    all_ = client.get("/api/sales", headers=mgr).json()["items"]
    assert len(all_) == 2 and "profit_minor" in all_[0]


def test_unknown_variant(client, seller):
    r = client.post("/api/sales", headers=seller, json={"items": [{"variant_id": 999}]})
    assert r.status_code == 404
