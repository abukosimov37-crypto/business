import pytest
from sqlalchemy import select

from app.models import AuditLog, SaleItem, StockMovement, Variant
from tests.conftest import auth_headers


@pytest.fixture
def mgr(client, users):
    return auth_headers(client, "manager")


@pytest.fixture
def v(client, mgr):
    r = client.post("/api/products", headers=mgr, json={"name": "Кроссовки", "variants": [
        {"size": "42", "price_minor": 45000, "cost_minor": 30000, "stock": 2},
        {"size": "43", "price_minor": 45000, "cost_minor": 0, "stock": 0}]})
    return {x["size"]: x for x in r.json()["variants"]}


def get(db, vid):
    db.expire_all()
    return db.get(Variant, vid)


def test_purchase_in_usd_with_delivery_updates_stock_and_average_cost(client, db, mgr, v):
    # 4 пары по $20 при курсе 10.95, доставка $8 на всю партию → $2 на пару
    r = client.post("/api/purchases", headers=mgr, json={
        "supplier": "Гуанчжоу", "currency": "USD", "exchange_rate": "10.95",
        "delivery_cost_minor": 800,
        "items": [{"variant_id": v["42"]["id"], "quantity": 2, "unit_price_minor": 2000},
                  {"variant_id": v["43"]["id"], "quantity": 2, "unit_price_minor": 2000}]})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["total_minor"] == 8800 and body["total_tjs_minor"] == 96360
    # себестоимость пары: (2000 + 200) × 10.95 = 24 090 дирам
    v43 = get(db, v["43"]["id"])
    assert v43.stock == 2 and v43.cost_minor == 24090
    # 42: было 2 шт по 300 смн, пришло 2 по 240.90 → средняя 270.45
    v42 = get(db, v["42"]["id"])
    assert v42.stock == 4 and v42.cost_minor == 27045
    mv = db.scalars(select(StockMovement).where(StockMovement.kind == "purchase")).all()
    assert {m.delta for m in mv} == {2} and all(m.purchase_id == body["id"] for m in mv)
    changes = db.scalars(select(AuditLog).where(AuditLog.action == "price_change")).all()
    assert len(changes) == 2


def test_cny_rounding_is_exact(client, db, mgr, v):
    # ¥99.99 × 1.5237 = 152.354763 смн → 15 235 дирам (округление половины вверх)
    client.post("/api/purchases", headers=mgr, json={
        "currency": "CNY", "exchange_rate": "1.5237",
        "items": [{"variant_id": v["43"]["id"], "quantity": 1, "unit_price_minor": 9999}]})
    assert get(db, v["43"]["id"]).cost_minor == 15235


def test_tjs_ignores_rate(client, db, mgr, v):
    r = client.post("/api/purchases", headers=mgr, json={
        "currency": "TJS", "exchange_rate": "99",
        "items": [{"variant_id": v["43"]["id"], "quantity": 1, "unit_price_minor": 25000}]})
    assert r.json()["exchange_rate"] == "1"
    assert get(db, v["43"]["id"]).cost_minor == 25000


def test_purchase_does_not_change_past_sales_cost(client, db, mgr, users, v):
    seller = auth_headers(client, "seller")
    sid = client.post("/api/sales", headers=seller, json={
        "items": [{"variant_id": v["42"]["id"]}]}).json()["id"]
    client.post("/api/purchases", headers=mgr, json={
        "items": [{"variant_id": v["42"]["id"], "quantity": 5, "unit_price_minor": 50000}]})
    item = db.scalars(select(SaleItem).where(SaleItem.sale_id == sid)).one()
    assert item.cost_minor == 30000  # правило 3


@pytest.mark.parametrize("role", ["seller", "accountant"])
def test_only_manager_and_owner_create_purchases(client, users, v, role):
    h = auth_headers(client, role)
    r = client.post("/api/purchases", headers=h, json={
        "items": [{"variant_id": v["42"]["id"], "quantity": 1, "unit_price_minor": 1}]})
    assert r.status_code == 403


def test_accountant_can_read_purchases_seller_cannot(client, mgr, users, v):
    client.post("/api/purchases", headers=mgr, json={
        "items": [{"variant_id": v["42"]["id"], "quantity": 1, "unit_price_minor": 100}]})
    acc = auth_headers(client, "accountant")
    lst = client.get("/api/purchases", headers=acc).json()["items"]
    assert len(lst) == 1 and lst[0]["total_minor"] == 100
    assert client.get("/api/purchases", headers=auth_headers(client, "seller")).status_code == 403


def test_bad_purchase_input(client, mgr, v):
    vid = v["42"]["id"]
    for body in (
        {"items": []},
        {"items": [{"variant_id": vid, "quantity": 0, "unit_price_minor": 1}]},
        {"currency": "USD", "exchange_rate": "0", "items": [
            {"variant_id": vid, "quantity": 1, "unit_price_minor": 1}]},
        {"currency": "EUR", "items": [{"variant_id": vid, "quantity": 1, "unit_price_minor": 1}]},
    ):
        assert client.post("/api/purchases", headers=mgr, json=body).status_code == 422
    r = client.post("/api/purchases", headers=mgr, json={
        "items": [{"variant_id": 999, "quantity": 1, "unit_price_minor": 1}]})
    assert r.status_code == 404


# ------------------------------------------------ ручная корректировка


def test_adjustment_needs_reason_and_cannot_go_negative(client, db, mgr, v):
    vid = v["42"]["id"]
    assert client.post(f"/api/variants/{vid}/adjust", headers=mgr,
                       json={"delta": -1, "reason": ""}).status_code == 422
    r = client.post(f"/api/variants/{vid}/adjust", headers=mgr,
                    json={"delta": -5, "reason": "Пересчёт"})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "insufficient_stock"
    r = client.post(f"/api/variants/{vid}/adjust", headers=mgr,
                    json={"delta": -1, "reason": "Брак: отклеилась подошва"})
    assert r.status_code == 200 and r.json()["stock"] == 1
    mv = db.scalars(select(StockMovement).where(StockMovement.kind == "adjustment")).one()
    assert mv.reason == "Брак: отклеилась подошва"


def test_seller_cannot_adjust(client, users, v):
    h = auth_headers(client, "seller")
    assert client.post(f"/api/variants/{v['42']['id']}/adjust", headers=h,
                       json={"delta": 1, "reason": "Нашёл"}).status_code == 403


def test_movement_history(client, mgr, users, v):
    vid = v["42"]["id"]
    seller = auth_headers(client, "seller")
    client.post("/api/sales", headers=seller, json={"items": [{"variant_id": vid}]})
    client.post("/api/purchases", headers=mgr, json={
        "items": [{"variant_id": vid, "quantity": 3, "unit_price_minor": 100}]})
    client.post(f"/api/variants/{vid}/adjust", headers=mgr, json={"delta": -1, "reason": "Брак"})
    items = client.get(f"/api/variants/{vid}/movements", headers=seller).json()["items"]
    assert [i["kind"] for i in items] == ["adjustment", "purchase", "sale", "initial"]
    assert [i["stock_after"] for i in items] == [3, 4, 1, 2]
    assert items[0]["user_name"]


def test_purchase_date_is_dushanbe_day(client, mgr, v):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    r = client.post("/api/purchases", headers=mgr, json={
        "items": [{"variant_id": v["42"]["id"], "quantity": 1, "unit_price_minor": 1}]})
    assert r.json()["purchase_date"] == datetime.now(ZoneInfo("Asia/Dushanbe")).date().isoformat()
