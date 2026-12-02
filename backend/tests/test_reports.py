import io
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from openpyxl import load_workbook
from sqlalchemy import update

from app.models import Sale
from tests.conftest import auth_headers

TZ = ZoneInfo("Asia/Dushanbe")


@pytest.fixture
def setup(client, users):
    mgr = auth_headers(client, "manager")
    seller = auth_headers(client, "seller")
    r = client.post("/api/products", headers=mgr, json={"name": "Кроссовки", "variants": [
        {"size": "42", "price_minor": 45000, "cost_minor": 30000, "stock": 10}]})
    vid = r.json()["variants"][0]["id"]
    s1 = client.post("/api/sales", headers=seller, json={"items": [{"variant_id": vid}]}).json()
    client.post("/api/sales", headers=mgr, json={
        "items": [{"variant_id": vid, "quantity": 2, "price_minor": 40000}]})
    s3 = client.post("/api/sales", headers=seller, json={"items": [{"variant_id": vid}]}).json()
    client.post(f"/api/sales/{s3['id']}/cancel", headers=mgr, json={"reason": "Возврат"})
    return {"mgr": mgr, "seller": seller, "vid": vid, "s1": s1}


def today():
    return datetime.now(TZ).date().isoformat()


def test_summary_counts_only_completed_sales(client, setup):
    r = client.get("/api/reports/summary", headers=setup["mgr"]).json()
    t = r["total"]
    # 450 + 2×400 = 1250 смн; отменённая продажа не считается
    assert t["revenue_minor"] == 125000 and t["sales"] == 2 and t["items"] == 3
    assert t["profit_minor"] == 125000 - 3 * 30000
    assert t["avg_check_minor"] == 62500
    assert r["by_period"] == [{"period": today(), "revenue_minor": 125000, "items": 3,
                               "sales": 2, "profit_minor": 35000}]
    sellers = {s["name"]: s["revenue_minor"] for s in r["by_seller"]}
    assert sellers == {"Тест seller": 45000, "Тест manager": 80000}
    assert r["by_channel"][0]["channel"] == "store"
    assert r["top_products"][0]["items"] == 3
    assert "expenses" not in r  # у менеджера нет права на финансы


def test_seller_has_no_reports(client, setup):
    assert client.get("/api/reports/summary", headers=setup["seller"]).status_code == 403


def test_accountant_sees_expenses_and_net_profit(client, setup):
    acc = auth_headers(client, "accountant")
    for cat, amount in (("rent", 200000), ("salary", 100000), ("other", 5050)):
        r = client.post("/api/expenses", headers=acc, json={
            "expense_date": today(), "category": cat, "amount_minor": amount, "comment": "x"})
        assert r.status_code == 201
    r = client.get("/api/reports/summary", headers=acc).json()
    assert r["expenses"]["total_minor"] == 305050
    assert r["expenses"]["by_category"]["rent"] == 200000
    assert r["net_profit_minor"] == 35000 - 305050


def test_expense_rules(client, setup):
    acc = auth_headers(client, "accountant")
    bad = client.post("/api/expenses", headers=acc, json={
        "expense_date": today(), "category": "rent", "amount_minor": 0})
    assert bad.status_code == 422
    # менеджер не ведёт расходы
    assert client.post("/api/expenses", headers=setup["mgr"], json={
        "expense_date": today(), "category": "rent", "amount_minor": 1}).status_code == 403
    e = client.post("/api/expenses", headers=acc, json={
        "expense_date": today(), "category": "other", "amount_minor": 100}).json()
    assert len(client.get("/api/expenses", headers=acc).json()["items"]) == 1
    assert client.delete(f"/api/expenses/{e['id']}", headers=acc).status_code == 204
    assert client.get("/api/expenses", headers=acc).json()["items"] == []


def test_days_are_dushanbe_days(client, db, setup):
    # продажа в 20:30 UTC вчера = 01:30 сегодня по Душанбе
    now = datetime.now(TZ)
    local = now.replace(hour=1, minute=30, second=0, microsecond=0)
    db.execute(update(Sale).where(Sale.id == setup["s1"]["id"])
               .values(sold_at=local.astimezone(UTC)))
    db.commit()
    r = client.get("/api/reports/summary", headers=setup["mgr"]).json()
    assert r["total"]["sales"] == 2  # всё ещё «сегодня»
    yesterday = (now - timedelta(days=1)).date().isoformat()
    r = client.get("/api/reports/summary", headers=setup["mgr"],
                   params={"date_from": yesterday, "date_to": yesterday}).json()
    assert r["total"]["sales"] == 0


def test_week_and_month_grouping(client, setup):
    for g in ("week", "month"):
        r = client.get("/api/reports/summary", headers=setup["mgr"], params={"group": g}).json()
        assert len(r["by_period"]) == 1 and r["by_period"][0]["revenue_minor"] == 125000


def test_xlsx_export(client, setup):
    acc = auth_headers(client, "accountant")
    client.post("/api/expenses", headers=acc, json={
        "expense_date": today(), "category": "rent", "amount_minor": 100000})
    r = client.get("/api/reports/export.xlsx", headers=acc)
    assert r.status_code == 200
    wb = load_workbook(io.BytesIO(r.content))
    assert wb.sheetnames == ["Сводка", "По дням", "По продавцам", "Продажи", "Расходы"]
    sales = list(wb["Продажи"].values)
    assert len(sales) == 1 + 3  # заголовок + 3 строки (в т.ч. отменённая со статусом)
    assert {row[3] for row in sales[1:]} == {"Проведена", "Отменена"}
    summary = dict(list(wb["Сводка"].values))
    assert summary["Выручка, смн"] == 1250 and summary["Расходы, смн"] == 1000


def test_pdf_export_has_cyrillic_font(client, setup):
    acc = auth_headers(client, "accountant")
    r = client.get("/api/reports/export.pdf", headers=acc)
    assert r.status_code == 200 and r.content.startswith(b"%PDF")
    assert b"DejaVu" in r.content


def test_stock_export_and_permissions(client, setup):
    acc = auth_headers(client, "accountant")
    r = client.get("/api/reports/stock.xlsx", headers=acc)
    rows = list(load_workbook(io.BytesIO(r.content)).active.values)
    assert rows[1][5] == 7  # 10 − 3 продано (отменённая вернулась)
    # менеджеру выгрузка не положена (нет права export)
    assert client.get("/api/reports/export.xlsx", headers=setup["mgr"]).status_code == 403


def test_site_visitors_counted_anonymously(client, setup):
    import uuid

    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    browser = {"user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1"}
    for v in (a, a, a, b):  # первый человек открыл 3 страницы, второй — 1
        assert client.post("/api/public/visit", json={"visitor": v},
                           headers=browser).status_code == 204
    # Роботы и превью ссылок не считаются
    client.post("/api/public/visit", json={"visitor": str(uuid.uuid4())},
                headers={"user-agent": "Googlebot/2.1"})
    client.post("/api/public/visit", json={"visitor": str(uuid.uuid4())},
                headers={"user-agent": "TelegramBot (like TwitterBot)"})
    assert client.post("/api/public/visit", json={"visitor": "не-номер"},
                       headers=browser).status_code == 422
    r = client.get("/api/reports/summary", headers=setup["mgr"]).json()
    assert r["site"] == {"visitors": 2, "views": 4, "by_period": [
        {"period": today(), "visitors": 2, "views": 4}]}
    # По дням: вчера первый человек тоже заходил — за 2 дня он считается один раз
    from app.db import SessionLocal
    from app.models import SiteVisit

    yday = datetime.now(TZ).date() - timedelta(days=1)
    with SessionLocal() as db:
        db.add(SiteVisit(day=yday, visitor=uuid.UUID(a), views=5))
        db.commit()
    r = client.get(f"/api/reports/summary?date_from={yday}&date_to={today()}",
                   headers=setup["mgr"]).json()
    assert r["site"] == {"visitors": 2, "views": 9, "by_period": [
        {"period": yday.isoformat(), "visitors": 1, "views": 5},
        {"period": today(), "visitors": 2, "views": 4}]}
    r = client.get(f"/api/reports/summary?date_from={yday}&date_to={today()}&group=month",
                   headers=setup["mgr"]).json()
    assert sum(p["visitors"] for p in r["site"]["by_period"]) >= 2
