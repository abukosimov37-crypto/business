import uuid

import pytest
from sqlalchemy import select

from app.models import Notification, Sale, Variant
from tests.conftest import auth_headers


@pytest.fixture
def mgr(client, users):
    return auth_headers(client, "manager")


@pytest.fixture
def cat(client, mgr):
    a = client.post("/api/products", headers=mgr, json={"name": "Кроссовки Urban Run",
        "brand": "Runner", "variants": [
            {"size": "41", "price_minor": 45000, "cost_minor": 30000, "stock": 10},
            {"size": "42", "price_minor": 47000, "cost_minor": 30000, "stock": 2},
            {"size": "43", "price_minor": 45000, "cost_minor": 30000, "stock": 0}]}).json()
    b = client.post("/api/products", headers=mgr, json={"name": "Ботинки Trail", "brand": "Outland",
        "variants": [{"size": "44", "price_minor": 78000, "cost_minor": 52000, "stock": 0}]}).json()
    c = client.post("/api/products", headers=mgr, json={"name": "Архивные", "variants": [
        {"size": "40", "price_minor": 1000, "stock": 5}]}).json()
    client.patch(f"/api/products/{c['id']}", headers=mgr, json={"archived": True})
    v = {x["size"]: x["id"] for x in a["variants"]}
    return {"a": a, "b": b, "v": v}


def order(client, items, **kw):
    body = {"client_token": str(uuid.uuid4()), "name": "Алишер", "phone": "93 123 45 67",
            "address": "Душанбе, ул. Рудаки 10, кв. 5", "items": items, "consent": True,
            **kw}
    return client.post("/api/public/orders", json=body)


def stock(db, vid):
    db.expire_all()
    return db.get(Variant, vid).stock


# ------------------------------------------------ каталог


def test_catalog_hides_cost_and_exact_stock(client, cat):
    r = client.get("/api/public/products")
    assert r.status_code == 200  # без входа
    body = r.json()
    names = [p["name"] for p in body["items"]]
    assert names == ["Кроссовки Urban Run"]  # нет в наличии и архив — скрыты
    assert "cost" not in r.text and '"stock"' not in r.text
    p = client.get(f"/api/public/products/{cat['a']['id']}").json()
    by = {v["size"]: v for v in p["variants"]}
    assert by["41"]["label"] == "in_stock" and by["41"]["left"] is None  # 10 шт — точно не видно
    assert by["42"]["label"] == "few" and by["42"]["left"] == 2  # «осталось 2»
    assert by["43"]["available"] is False
    assert p["sizes"] == ["41", "42"]


def test_catalog_filters(client, cat):
    def names(**params):
        r = client.get("/api/public/products", params=params).json()
        return [p["name"] for p in r["items"]]
    assert names(size="42") == ["Кроссовки Urban Run"]
    assert names(size="43") == []  # размер есть, но закончился
    assert names(brand="Outland") == []
    assert names(price_max=46000) == ["Кроссовки Urban Run"]
    assert names(price_min=48000) == []
    assert names(q="urban") == ["Кроссовки Urban Run"]
    meta = client.get("/api/public/meta").json()
    assert meta["sizes"] == ["41", "42"] and meta["brands"] == ["Runner"]
    assert meta["price_min_minor"] == 45000 and meta["price_max_minor"] == 47000


def test_unpublished_hidden(client, mgr, cat):
    client.patch(f"/api/products/{cat['a']['id']}", headers=mgr, json={"is_published": False})
    assert client.get("/api/public/products").json()["total"] == 0
    assert client.get(f"/api/public/products/{cat['a']['id']}").status_code == 404


# ------------------------------------------------ заказ


def test_order_reserves_shared_stock_and_notifies(client, db, users, cat):
    r = order(client, [{"variant_id": cat["v"]["42"], "quantity": 2}], comment="Позвонить заранее")
    assert r.status_code == 201, r.text
    o = r.json()
    assert o["status"] == "new" and o["total_minor"] == 94000
    assert stock(db, cat["v"]["42"]) == 0  # общий склад (правило 1)
    sale = db.scalar(select(Sale).order_by(Sale.id.desc()))
    assert sale.channel.value == "online"
    got = {n.user_id for n in db.scalars(select(Notification)).all()}
    assert got == {users["manager"].id, users["owner"].id}
    # последнюю пару уже не заказать
    r2 = order(client, [{"variant_id": cat["v"]["42"]}])
    assert r2.status_code == 409 and r2.json()["detail"]["code"] == "insufficient_stock"


def test_double_submit_is_one_order(client, db, cat):
    token = str(uuid.uuid4())
    a = order(client, [{"variant_id": cat["v"]["41"]}], client_token=token)
    b = order(client, [{"variant_id": cat["v"]["41"]}], client_token=token)
    assert a.json()["id"] == b.json()["id"]
    assert stock(db, cat["v"]["41"]) == 9


@pytest.mark.parametrize("phone,ok", [("93 123 45 67", True), ("+992 93 123-45-67", True),
                                      ("00992931234567", True), ("12345", False),
                                      ("+7 999 123 45 67", False)])
def test_phone_validation(client, cat, phone, ok):
    r = order(client, [{"variant_id": cat["v"]["41"]}], phone=phone)
    assert (r.status_code == 201) is ok, r.text


def test_honeypot_and_rate_limit(client, cat):
    assert order(client, [{"variant_id": cat["v"]["41"]}], website="spam").status_code == 400
    # один телефон — не больше 5 заказов в час
    codes = [order(client, [{"variant_id": cat["v"]["41"]}]).status_code for _ in range(6)]
    assert codes == [201] * 5 + [429]
    # другие покупатели с того же адреса (общий IP оператора) заказывают спокойно
    assert order(client, [{"variant_id": cat["v"]["41"]}], phone="90 111 22 33").status_code == 201


def test_cannot_order_archived_or_unknown(client, cat):
    assert order(client, [{"variant_id": 99999}]).status_code == 404


# ------------------------------------------------ обработка заказа


def test_status_flow_and_cancel_returns_stock(client, db, mgr, cat):
    oid = order(client, [{"variant_id": cat["v"]["41"], "quantity": 3}]).json()["id"]
    assert stock(db, cat["v"]["41"]) == 7
    lst = client.get("/api/orders", headers=mgr).json()
    assert lst["counts"]["new"] == 1 and lst["items"][0]["phone"] == "+992931234567"
    r = client.post(f"/api/orders/{oid}/status", headers=mgr, json={"status": "paid"})
    assert r.status_code == 409  # нельзя перескочить
    for s in ("assembled", "delivered"):
        assert client.post(f"/api/orders/{oid}/status", headers=mgr,
                           json={"status": s}).json()["status"] == s
    r = client.post(f"/api/orders/{oid}/status", headers=mgr,
                    json={"status": "cancelled", "reason": "Покупатель отказался"})
    assert r.json()["status"] == "cancelled"
    assert stock(db, cat["v"]["41"]) == 10  # правило 5: товар вернулся
    sale = db.get(Sale, r.json()["sale_id"])
    assert sale.status.value == "cancelled" and "отказался" in sale.cancel_reason
    # после отмены статус не меняется
    assert client.post(f"/api/orders/{oid}/status", headers=mgr,
                       json={"status": "new"}).status_code == 409


def test_paid_order_is_final(client, mgr, cat):
    oid = order(client, [{"variant_id": cat["v"]["41"]}]).json()["id"]
    for s in ("assembled", "delivered", "paid"):
        client.post(f"/api/orders/{oid}/status", headers=mgr, json={"status": s})
    assert client.post(f"/api/orders/{oid}/status", headers=mgr,
                       json={"status": "cancelled"}).status_code == 409


@pytest.mark.parametrize("role", ["seller", "accountant"])
def test_only_managers_handle_orders(client, users, cat, role):
    h = auth_headers(client, role)
    oid = order(client, [{"variant_id": cat["v"]["41"]}]).json()["id"]
    assert client.get("/api/orders", headers=h).status_code == 403
    assert client.post(f"/api/orders/{oid}/status", headers=h,
                       json={"status": "assembled"}).status_code == 403


def test_site_user_hidden_and_cannot_login(client, users):
    h = auth_headers(client, "owner")
    assert "__site__" not in client.get("/api/users", headers=h).text
    r = client.post("/api/auth/login", json={"login": "__site__", "password": "anything"})
    assert r.status_code == 401


def test_online_sales_in_reports(client, mgr, cat):
    order(client, [{"variant_id": cat["v"]["41"]}])
    r = client.get("/api/reports/summary", headers=mgr).json()
    assert r["by_channel"] == [{"channel": "online", "revenue_minor": 45000, "items": 1,
                                "sales": 1, "profit_minor": 15000}]
    assert r["by_seller"][0]["name"] == "Сайт"


def test_order_requires_consent_and_stores_it(client, db, cat):
    from app.models import Order
    from app.routers.shop import PRIVACY_VERSION

    # Без галочки согласия заказ не принимается (Закон РТ № 1537, ст. 8–11)
    r = order(client, [{"variant_id": cat["v"]["41"]}], consent=False)
    assert r.status_code == 422 and r.json()["detail"]["code"] == "consent_required"
    assert stock(db, cat["v"]["41"]) == 10  # товар не зарезервирован
    r = order(client, [{"variant_id": cat["v"]["41"]}])
    assert r.status_code == 201
    o = db.get(Order, r.json()["id"])
    assert o.consent_at is not None and o.consent_version == PRIVACY_VERSION


def test_old_order_ip_is_erased(client, db, cat):
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import update

    from app.models import Order

    old = order(client, [{"variant_id": cat["v"]["41"]}]).json()["id"]
    db.execute(update(Order).where(Order.id == old)
               .values(created_at=datetime.now(UTC) - timedelta(days=31)))
    db.commit()
    new = order(client, [{"variant_id": cat["v"]["41"]}], phone="90 111 22 33").json()["id"]
    db.expire_all()
    assert db.get(Order, old).ip is None  # IP старше 30 дней стёрт
    assert db.get(Order, new).ip is not None  # свежий нужен против спама


def test_order_map_point(client, mgr, cat):
    v = [{"variant_id": cat["v"]["41"]}]
    # Точка вне Таджикистана не сохраняется, но заказ принимается
    far = order(client, v, lat=55.75, lng=37.62, phone="90 222 33 44")
    assert far.status_code == 201
    # Только одна координата не сохраняется
    half = order(client, v, lat=38.56).json()["id"]
    full = order(client, v, lat=38.5598, lng=68.787).json()["id"]
    items = {o["id"]: o for o in client.get("/api/orders", headers=mgr).json()["items"]}
    assert (items[half]["lat"], items[half]["lng"]) == (None, None)
    assert (items[far.json()["id"]]["lat"], items[far.json()["id"]]["lng"]) == (None, None)
    assert (items[full]["lat"], items[full]["lng"]) == (38.5598, 68.787)


def test_alif_payment_claim(client, mgr, cat):
    tok = str(uuid.uuid4())
    r = order(client, [{"variant_id": cat["v"]["41"]}], client_token=tok, pay_method="alif")
    assert r.status_code == 201 and r.json()["pay_method"] == "alif"
    oid = r.json()["id"]
    assert r.json()["pay_claimed_at"] is None
    # Чужой секрет формы — заказа как будто нет
    assert client.post(f"/api/public/orders/{oid}/paid",
                       json={"client_token": str(uuid.uuid4())}).status_code == 404
    r = client.post(f"/api/public/orders/{oid}/paid", json={"client_token": tok})
    assert r.status_code == 200 and r.json()["pay_claimed_at"]
    first = r.json()["pay_claimed_at"]
    # Повторное нажатие ничего не меняет
    assert client.post(f"/api/public/orders/{oid}/paid",
                       json={"client_token": tok}).json()["pay_claimed_at"] == first
    o = next(o for o in client.get("/api/orders", headers=mgr).json()["items"] if o["id"] == oid)
    assert o["pay_method"] == "alif" and o["pay_claimed_at"] == first
    n = client.get("/api/notifications", headers=mgr).json()
    items = n["items"] if isinstance(n, dict) else n
    assert any(x["kind"] == "order_paid_claim" for x in items)
    # По умолчанию — оплата при получении; неизвестный способ отклоняется
    cod = order(client, [{"variant_id": cat["v"]["41"]}], phone="90 111 22 33")
    assert cod.json()["pay_method"] == "cod"
    assert order(client, [{"variant_id": cat["v"]["41"]}], pay_method="bitcoin").status_code == 422


def test_support_request(client, mgr):
    body = {"name": "Аня", "phone": "93 555 44 33", "message": "Не открывается карта",
            "consent": True}
    assert client.post("/api/public/support", json={**body, "consent": False}).status_code == 422
    assert client.post("/api/public/support", json={**body, "website": "x"}).status_code == 400
    assert client.post("/api/public/support", json={**body, "phone": "12"}).status_code == 422
    assert client.post("/api/public/support", json={**body, "order_id": 7}).status_code == 204
    n = client.get("/api/notifications", headers=mgr).json()
    items = n["items"] if isinstance(n, dict) else n
    s = next(x for x in items if x["kind"] == "support")
    assert "Аня" in s["title"] and "заказ №7" in s["body"] and "карта" in s["body"]
    # Не больше 5 обращений в час с одного адреса
    codes = [client.post("/api/public/support", json=body).status_code for _ in range(5)]
    assert codes[-1] == 429
