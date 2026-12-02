import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.models import Debt, Payment
from tests.conftest import auth_headers


@pytest.fixture
def mgr(client, users):
    return auth_headers(client, "manager")


@pytest.fixture
def vid(client, mgr):
    r = client.post("/api/products", headers=mgr, json={"name": "Ботинки", "variants": [
        {"size": "42", "price_minor": 100000, "cost_minor": 60000, "stock": 5}]})
    return r.json()["variants"][0]["id"]


CREDIT = {"method": "credit", "prepaid_minor": 20000, "prepaid_method": "card",
          "customer_name": "Фируза", "customer_phone": "92 555 44 33", "installments": 4}


def sell(client, h, vid, payment=None, **kw):
    return client.post("/api/sales", headers=h, json={
        "items": [{"variant_id": vid, **kw}], **({"payment": payment} if payment else {})})


def test_default_payment_is_cash(client, db, users, vid):
    s = sell(client, auth_headers(client, "seller"), vid).json()
    assert s["payments"] == [{"method": "cash", "amount_minor": 100000}]


@pytest.mark.parametrize("method", ["card", "transfer"])
def test_card_and_transfer(client, users, vid, method):
    s = sell(client, auth_headers(client, "seller"), vid, {"method": method}).json()
    assert s["payments"] == [{"method": method, "amount_minor": 100000}]


def test_credit_sale_creates_debt_and_prepayment(client, db, mgr, vid):
    r = sell(client, mgr, vid, CREDIT)
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["payments"] == [{"method": "card", "amount_minor": 20000}]
    assert s["debt_minor"] == 80000
    d = db.scalar(select(Debt))
    assert d.amount_minor == 80000 and d.installments == 4
    assert d.due_date == date.today() + timedelta(days=30)
    lst = client.get("/api/debts", headers=mgr).json()
    assert lst["open_total_minor"] == 80000
    item = lst["items"][0]
    assert item["customer"]["phone"] == "+992925554433"
    assert item["per_installment_minor"] == 20000
    assert item["items"][0]["name"] == "Ботинки"


def test_seller_cannot_sell_on_credit(client, users, vid):
    r = sell(client, auth_headers(client, "seller"), vid, CREDIT)
    assert r.status_code == 403 and r.json()["detail"]["missing"] == ["sale.credit"]


def test_credit_validation(client, db, mgr, vid):
    r = sell(client, mgr, vid, {**CREDIT, "customer_phone": "123"})
    assert r.json()["detail"]["code"] == "credit_customer_required"
    r = sell(client, mgr, vid, {**CREDIT, "prepaid_minor": 100000})
    assert r.json()["detail"]["code"] == "credit_prepaid_too_big"
    # ничего не продалось
    assert db.scalars(select(Debt)).all() == []


def test_pay_off_debt_in_parts(client, db, users, mgr, vid):
    sell(client, mgr, vid, CREDIT)
    did = db.scalar(select(Debt)).id
    acc = auth_headers(client, "accountant")
    r = client.post(f"/api/debts/{did}/payments", headers=acc,
                    json={"amount_minor": 30000, "method": "cash"})
    assert r.status_code == 201 and r.json()["left_minor"] == 50000
    r = client.post(f"/api/debts/{did}/payments", headers=acc, json={"amount_minor": 60000})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "overpay"
    r = client.post(f"/api/debts/{did}/payments", headers=acc,
                    json={"amount_minor": 50000, "method": "transfer"})
    assert r.json()["status"] == "closed" and r.json()["left_minor"] == 0
    r = client.post(f"/api/debts/{did}/payments", headers=acc, json={"amount_minor": 1})
    assert r.json()["detail"]["code"] == "debt_not_open"
    assert client.get("/api/debts", headers=acc).json()["open_total_minor"] == 0
    closed = client.get("/api/debts", headers=acc, params={"status": "closed"}).json()
    assert len(closed["items"][0]["payments"]) == 2


def test_seller_cannot_see_or_take_debt_payments(client, db, users, mgr, vid):
    sell(client, mgr, vid, CREDIT)
    did = db.scalar(select(Debt)).id
    h = auth_headers(client, "seller")
    assert client.get("/api/debts", headers=h).status_code == 403
    assert client.post(f"/api/debts/{did}/payments", headers=h,
                       json={"amount_minor": 1}).status_code == 403


def test_cancel_credit_sale_cancels_debt(client, db, mgr, vid):
    sid = sell(client, mgr, vid, CREDIT).json()["id"]
    client.post(f"/api/sales/{sid}/cancel", headers=mgr, json={"reason": "Вернул"})
    db.expire_all()
    assert db.scalar(select(Debt)).status.value == "cancelled"
    assert client.get("/api/debts", headers=mgr).json()["open_total_minor"] == 0


def test_overdue_flag(client, db, mgr, vid):
    sell(client, mgr, vid, {**CREDIT, "due_date": (date.today() - timedelta(days=1)).isoformat()})
    lst = client.get("/api/debts", headers=mgr).json()
    assert lst["overdue_count"] == 1 and lst["items"][0]["overdue"] is True


def test_order_paid_records_payment(client, db, users, mgr, vid):
    o = client.post("/api/public/orders", json={
        "client_token": str(uuid.uuid4()), "name": "Алишер", "phone": "93 123 45 67",
        "address": "Душанбе, Рудаки 10", "items": [{"variant_id": vid}], "consent": True}).json()
    assert db.scalars(select(Payment)).all() == []  # при заказе денег ещё нет
    for st in ("assembled", "delivered"):
        client.post(f"/api/orders/{o['id']}/status", headers=mgr, json={"status": st})
    client.post(f"/api/orders/{o['id']}/status", headers=mgr,
                json={"status": "paid", "method": "transfer"})
    p = db.scalar(select(Payment))
    assert p.method.value == "transfer" and p.amount_minor == 100000


def test_cash_register_in_report(client, users, mgr, vid):
    seller = auth_headers(client, "seller")
    sell(client, seller, vid)
    sell(client, seller, vid, {"method": "card"})
    sell(client, mgr, vid, CREDIT)
    r = client.get("/api/reports/summary", headers=mgr).json()
    assert r["by_method"] == {"cash": 100000, "card": 120000}
    assert r["credit_given_minor"] == 80000


def test_offline_credit_sale_keeps_payment(client, db, mgr, vid):
    r = client.post("/api/sales", headers={**mgr, "X-Offline-Sync": "1"}, json={
        "client_uuid": str(uuid.uuid4()), "items": [{"variant_id": vid}],
        "payment": {"method": "transfer"}})
    assert r.json()["payments"][0]["method"] == "transfer"
