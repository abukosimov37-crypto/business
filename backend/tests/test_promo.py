# ruff: noqa: F811  — фикстуры cat/mgr импортированы из test_shop
import uuid

from tests.test_shop import cat, mgr, order  # noqa: F401  (фикстуры)


def mk(client, mgr, **kw):
    return client.post("/api/promos", headers=mgr, json=kw)


def test_promo_create_rules(client, mgr, users):
    from tests.conftest import auth_headers

    assert mk(client, mgr, code="sale10", percent=10).json()["code"] == "SALE10"
    assert mk(client, mgr, code="SALE10", percent=5).status_code == 409  # уже есть
    assert mk(client, mgr, code="X", percent=5).status_code == 422  # короткий
    assert mk(client, mgr, code="BOTH", percent=5, amount_minor=100).status_code == 422
    assert mk(client, mgr, code="NONE").status_code == 422
    assert mk(client, mgr, code="BIG", percent=95).status_code == 422
    seller = auth_headers(client, "seller")
    assert mk(client, seller, code="SELLER", percent=5).status_code == 403
    assert client.get("/api/promos", headers=seller).status_code == 403


def test_percent_promo_order(client, db, mgr, cat):
    mk(client, mgr, code="SALE10", percent=10)
    v = [{"variant_id": cat["v"]["41"], "quantity": 2}]  # 2 × 450 смн
    r = client.post("/api/public/promo", json={"code": " sale10 ", "items": v}).json()
    assert (r["subtotal_minor"], r["discount_minor"], r["total_minor"]) == (90000, 9000, 81000)
    o = order(client, v, promo="sale10")
    assert o.status_code == 201
    body = o.json()
    assert body["total_minor"] == 81000 and body["discount_minor"] == 9000
    assert body["promo_code"] == "SALE10"
    assert client.get("/api/promos", headers=mgr).json()["items"][0]["uses"] == 1


def test_amount_promo_split_and_caps(client, mgr, cat):
    mk(client, mgr, code="MINUS100", amount_minor=10000, min_total_minor=50000)
    one = [{"variant_id": cat["v"]["41"]}]  # 450 смн — меньше минимума
    r = client.post("/api/public/promo", json={"code": "MINUS100", "items": one})
    assert r.status_code == 422 and r.json()["detail"]["code"] == "promo_min_total"
    two = [{"variant_id": cat["v"]["41"]}, {"variant_id": cat["v"]["42"]}]  # 450 + 470
    r = client.post("/api/public/promo", json={"code": "MINUS100", "items": two}).json()
    assert r["subtotal_minor"] == 92000 and 0 < r["discount_minor"] <= 10000
    assert r["discount_minor"] >= 9998  # округление — не больше пары дирамов
    # Скидка суммой не делает заказ дешевле нуля
    mk(client, mgr, code="HUGE", amount_minor=10_000_000)
    r = client.post("/api/public/promo", json={"code": "HUGE", "items": one}).json()
    assert r["total_minor"] == 0


def test_promo_limits(client, db, mgr, cat):
    from datetime import date, timedelta

    v = [{"variant_id": cat["v"]["41"]}]
    mk(client, mgr, code="ONCE", percent=5, max_uses=1)
    assert order(client, v, promo="ONCE").status_code == 201
    r = order(client, v, promo="ONCE", phone="90 111 22 33")
    assert r.status_code == 422 and r.json()["detail"]["code"] == "promo_used_up"
    old = (date.today() - timedelta(days=2)).isoformat()
    mk(client, mgr, code="OLD", percent=5, expires_on=old)
    r = client.post("/api/public/promo", json={"code": "OLD", "items": v})
    assert r.json()["detail"]["code"] == "promo_expired"
    pid = mk(client, mgr, code="OFF", percent=5).json()["id"]
    client.patch(f"/api/promos/{pid}", headers=mgr, json={"active": False})
    r = client.post("/api/public/promo", json={"code": "OFF", "items": v})
    assert r.json()["detail"]["code"] == "promo_invalid"
    r = client.post("/api/public/promo", json={"code": "NOPE", "items": v})
    assert r.json()["detail"]["code"] == "promo_invalid"


def test_failed_order_does_not_spend_promo(client, mgr, cat):
    mk(client, mgr, code="ONCE2", percent=5, max_uses=1)
    # Размера 43 нет в наличии — заказ не проходит, промокод остаётся
    bad = order(client, [{"variant_id": cat["v"]["43"]}], promo="ONCE2",
                client_token=str(uuid.uuid4()))
    assert bad.status_code == 409
    assert client.get("/api/promos", headers=mgr).json()["items"][0]["uses"] == 0
