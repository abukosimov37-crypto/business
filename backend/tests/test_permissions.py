import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.models import AuditLog, Product, Variant
from app.permissions import P
from tests.conftest import PASSWORD, auth_headers, login

# ---------------------------------------------- соответствие ролей таблице ТЗ


def perms_of(client, role) -> set[str]:
    h = auth_headers(client, role)
    return set(client.get("/api/auth/me", headers=h).json()["permissions"])


def test_seller_permissions(client, users):
    p = perms_of(client, "seller")
    assert {P.SCAN, P.SALE_CREATE, P.PRODUCT_VIEW} <= p
    # Продавец не видит себестоимость, прибыль и отчёты
    assert not p & {P.COST_VIEW, P.REPORT_SALES, P.REPORT_FINANCE, P.USER_MANAGE,
                    P.PRODUCT_EDIT, P.PRICE_EDIT, P.SALE_PRICE_OVERRIDE}


def test_manager_permissions(client, users):
    p = perms_of(client, "manager")
    assert {P.SCAN, P.SALE_CREATE, P.PRODUCT_VIEW, P.PRODUCT_EDIT, P.PURCHASE_CREATE,
            P.PRICE_EDIT, P.ORDER_MANAGE, P.REPORT_SALES, P.COST_VIEW} <= p
    assert P.USER_MANAGE not in p
    assert P.AUDIT_VIEW not in p


def test_accountant_permissions(client, users):
    p = perms_of(client, "accountant")
    assert {P.REPORT_FINANCE, P.REPORT_SALES, P.EXPENSE_MANAGE, P.DEBT_VIEW, P.EXPORT,
            P.COST_VIEW} <= p
    # Бухгалтер не меняет товары и цены
    assert not p & {P.PRODUCT_EDIT, P.PRICE_EDIT, P.SALE_PRICE_OVERRIDE, P.PURCHASE_CREATE,
                    P.USER_MANAGE}


def test_owner_has_everything(client, users):
    assert perms_of(client, "owner") == {str(x) for x in P}


# ---------------------------------------------- проверка прав на сервере


@pytest.mark.parametrize("role,expected", [
    ("seller", 403), ("manager", 403), ("accountant", 403), ("owner", 200),
])
def test_user_list_access(client, users, role, expected):
    r = client.get("/api/users", headers=auth_headers(client, role))
    assert r.status_code == expected


@pytest.mark.parametrize("role,expected", [
    ("seller", 403), ("manager", 403), ("accountant", 403), ("owner", 200),
])
def test_audit_access(client, users, role, expected):
    assert client.get("/api/audit", headers=auth_headers(client, role)).status_code == expected


def test_seller_cannot_create_user_even_via_direct_request(client, users):
    r = client.post("/api/users", headers=auth_headers(client, "seller"),
                    json={"login": "hacker", "full_name": "X", "password": "12345678",
                          "role": "owner"})
    assert r.status_code == 403
    assert r.json()["detail"]["missing"] == ["user.manage"]


def test_unauthenticated_gets_401(client):
    assert client.get("/api/users").status_code == 401


# ---------------------------------------------- управление пользователями


def test_owner_creates_user_and_it_is_audited(client, db, users):
    h = auth_headers(client, "owner")
    r = client.post("/api/users", headers=h, json={
        "login": "Dilshod", "full_name": "Дилшод", "password": "pass-word-1", "role": "seller"})
    assert r.status_code == 201, r.text
    assert r.json()["login"] == "dilshod"
    assert login(client, "dilshod", "pass-word-1").status_code == 200

    entry = db.scalar(select(AuditLog).where(AuditLog.action == "user_create",
                                             AuditLog.entity_id == str(r.json()["id"])))
    assert entry.user_id == users["owner"].id
    assert entry.new_values["role"] == "seller"
    assert "pass-word-1" not in str(entry.new_values)


def test_duplicate_login_rejected(client, users):
    h = auth_headers(client, "owner")
    r = client.post("/api/users", headers=h, json={
        "login": "SELLER", "full_name": "X", "password": "pass-word-1", "role": "seller"})
    assert r.status_code == 409


def test_short_password_and_bad_role_rejected(client, users):
    h = auth_headers(client, "owner")
    r = client.post("/api/users", headers=h, json={
        "login": "aaa", "full_name": "X", "password": "short", "role": "seller"})
    assert r.status_code == 422
    r = client.post("/api/users", headers=h, json={
        "login": "aaa", "full_name": "X", "password": "long-enough", "role": "admin"})
    assert r.status_code == 400


def test_blocking_user_kills_session_immediately(client, users):
    seller_h = auth_headers(client, "seller")
    seller_refresh = login(client, "seller").json()["refresh_token"]
    owner_h = auth_headers(client, "owner")
    r = client.patch(f"/api/users/{users['seller'].id}", headers=owner_h,
                     json={"is_active": False})
    assert r.status_code == 200
    assert client.get("/api/auth/me", headers=seller_h).status_code == 401
    assert client.post("/api/auth/refresh",
                       json={"refresh_token": seller_refresh}).status_code == 401


def test_role_change_applies_immediately_and_is_audited(client, db, users):
    seller_h = auth_headers(client, "seller")
    owner_h = auth_headers(client, "owner")
    client.patch(f"/api/users/{users['seller'].id}", headers=owner_h, json={"role": "manager"})
    # Старый токен недействителен, после повторного входа — права менеджера
    assert client.get("/api/auth/me", headers=seller_h).status_code == 401
    assert P.PRODUCT_EDIT in perms_of(client, "seller")
    entry = db.scalar(select(AuditLog).where(AuditLog.action == "user_update"))
    assert entry.old_values == {"role": "seller"}
    assert entry.new_values == {"role": "manager"}


def test_owner_cannot_block_self_or_remove_last_owner(client, users):
    h = auth_headers(client, "owner")
    oid = users["owner"].id
    r = client.patch(f"/api/users/{oid}", headers=h, json={"is_active": False})
    assert r.json()["detail"]["code"] == "cannot_block_self"
    r = client.patch(f"/api/users/{oid}", headers=h, json={"role": "seller"})
    assert r.json()["detail"]["code"] == "last_owner"


def test_owner_resets_password(client, db, users):
    h = auth_headers(client, "owner")
    client.patch(f"/api/users/{users['seller'].id}", headers=h, json={"password": "brand-new-1"})
    assert login(client, "seller", PASSWORD).status_code == 401
    assert login(client, "seller", "brand-new-1").status_code == 200
    entry = db.scalar(select(AuditLog).where(AuditLog.action == "user_update"))
    assert "brand-new-1" not in str(entry.new_values)


def test_login_is_audited(client, db, users):
    login(client, "manager")
    assert db.scalar(select(AuditLog).where(AuditLog.action == "login",
                                            AuditLog.user_id == users["manager"].id))


# ---------------------------------------------- защиты на уровне БД


def _variant(db, stock=1) -> Variant:
    p = Product(name="Кроссовки")
    db.add(p)
    db.flush()
    v = Variant(product_id=p.id, barcode="4600000000017", size="42",
                price_minor=45000, cost_minor=30000, stock=stock)
    db.add(v)
    db.commit()
    return v


def test_db_forbids_negative_stock(db):
    v = _variant(db)
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE variants SET stock = stock - 2 WHERE id = :id"), {"id": v.id})
    db.rollback()


def test_db_barcode_unique(db):
    _variant(db)
    p = db.scalar(select(Product))
    db.add(Variant(product_id=p.id, barcode="4600000000017", size="43", price_minor=1,
                   cost_minor=1, stock=0))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_money_columns_are_integers(db):
    cols = db.execute(text(
        "SELECT table_name, column_name, data_type FROM information_schema.columns "
        "WHERE table_schema='public' AND column_name LIKE '%\\_minor'")).all()
    assert cols, "денежные поля не найдены"
    assert {c.data_type for c in cols} == {"bigint"}, cols


def test_audit_has_user_names_and_filters(client, users):
    h = auth_headers(client, "owner")
    client.post("/api/users", headers=h, json={"login": "newbie", "full_name": "Новичок",
                                               "password": "pass-word-1", "role": "seller"})
    rows = client.get("/api/audit", headers=h, params={"action": "user_create"}).json()
    assert rows[0]["user_name"] == "Тест owner"
    assert rows[0]["new_values"]["login"] == "newbie"
    assert all(r["action"] == "user_create" for r in rows)
