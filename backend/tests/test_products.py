import io
from pathlib import Path

import pytest
from PIL import Image
from sqlalchemy import select

from app.barcodes import ean13_check_digit, is_valid_ean13
from app.config import get_settings
from app.models import AuditLog, StockMovement, Variant
from tests.conftest import auth_headers

SHOE = {
    "name": "Кроссовки Urban Run",
    "brand": "  Runner  ",
    "category": "Кроссовки",
    "variants": [
        {"size": "42", "barcode": "4601234567893", "price_minor": 45000, "cost_minor": 30000,
         "stock": 3},
        {"size": "41", "price_minor": 45000, "cost_minor": 30000, "stock": 0},
    ],
}


@pytest.fixture
def mgr(client, users):
    return auth_headers(client, "manager")


def create(client, headers, body=None):
    r = client.post("/api/products", headers=headers, json=body or SHOE)
    assert r.status_code == 201, r.text
    return r.json()


def jpeg_bytes(w=3000, h=2000, exif_gps=False) -> bytes:
    img = Image.new("RGB", (w, h), (200, 30, 30))
    buf = io.BytesIO()
    exif = Image.Exif()
    if exif_gps:
        exif[0x010F] = "iPhone"  # производитель
        exif[0x0112] = 6  # повёрнуто на 90°
    img.save(buf, "JPEG", exif=exif.tobytes())
    return buf.getvalue()


# ---------------------------------------------------------------- штрихкоды


def test_ean13_check_digit_known_value():
    assert ean13_check_digit("400638133393") == "1"  # 4006381333931
    assert is_valid_ean13("4006381333931")
    assert not is_valid_ean13("4006381333932")


def test_generated_barcode_is_valid_internal_ean13(client, mgr):
    p = create(client, mgr)
    gen = next(v for v in p["variants"] if v["size"] == "41")
    assert gen["barcode_generated"] is True
    assert gen["barcode"].startswith("200") and is_valid_ean13(gen["barcode"])
    a = client.post("/api/barcodes/generate", headers=mgr).json()["barcode"]
    b = client.post("/api/barcodes/generate", headers=mgr).json()["barcode"]
    assert a != b and is_valid_ean13(a) and is_valid_ean13(b)


def test_generator_skips_code_taken_manually(client, mgr):
    nxt = client.post("/api/barcodes/generate", headers=mgr).json()["barcode"]
    body = nxt[:3] + f"{int(nxt[3:12]) + 1:09d}"
    taken = body + ean13_check_digit(body)
    create(client, mgr, {"name": "X", "variants": [
        {"size": "40", "barcode": taken, "price_minor": 1}]})
    assert client.post("/api/barcodes/generate", headers=mgr).json()["barcode"] != taken


def test_duplicate_barcode_rejected(client, mgr):
    create(client, mgr)
    r = client.post("/api/products", headers=mgr, json={"name": "Другой", "variants": [
        {"size": "40", "barcode": "4601234567893", "price_minor": 100}]})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "barcode_taken"


def test_duplicate_size_rejected(client, mgr):
    p = create(client, mgr)
    r = client.post(f"/api/products/{p['id']}/variants", headers=mgr,
                    json={"size": "42", "price_minor": 1})
    assert r.status_code == 409 and r.json()["detail"]["code"] == "size_taken"


def test_bad_barcode_chars_rejected(client, mgr):
    r = client.post("/api/products", headers=mgr, json={"name": "X", "variants": [
        {"size": "40", "barcode": "12 34<script>", "price_minor": 1}]})
    assert r.status_code == 422


# ---------------------------------------------------------------- товары


def test_create_product_cleans_text_sorts_sizes_and_logs(client, db, mgr, users):
    p = create(client, mgr)
    assert p["brand"] == "Runner"
    assert [v["size"] for v in p["variants"]] == ["41", "42"]
    assert p["total_stock"] == 3
    mv = db.scalars(select(StockMovement)).all()
    assert len(mv) == 1 and mv[0].delta == 3 and mv[0].kind.value == "initial"
    actions = {a.action for a in db.scalars(select(AuditLog)).all()}
    assert {"product_create", "variant_create"} <= actions


def test_money_must_be_integer_dirams(client, mgr):
    r = client.post("/api/products", headers=mgr, json={"name": "X", "variants": [
        {"size": "40", "price_minor": 450.5}]})
    assert r.status_code == 422
    r = client.post("/api/products", headers=mgr, json={"name": "X", "variants": [
        {"size": "40", "price_minor": -1}]})
    assert r.status_code == 422


def test_barcode_lookup(client, mgr, users):
    create(client, mgr)
    seller = auth_headers(client, "seller")
    r = client.get("/api/variants/by-barcode/4601234567893", headers=seller)
    assert r.status_code == 200
    body = r.json()
    assert body["variant"]["size"] == "42" and body["product"]["name"] == "Кроссовки Urban Run"
    r = client.get("/api/variants/by-barcode/0000000000000", headers=seller)
    assert r.status_code == 404 and r.json()["detail"]["code"] == "barcode_not_found"


def test_search_and_filters(client, mgr):
    create(client, mgr)
    create(client, mgr, {"name": "Лоферы Classic", "brand": "Oxford", "variants": [
        {"size": "40", "price_minor": 62000, "stock": 1}]})
    def names(**params):
        r = client.get("/api/products", headers=mgr, params=params).json()
        return sorted(p["name"] for p in r["items"])
    assert names(q="urban") == ["Кроссовки Urban Run"]
    assert names(q="4601234567893") == ["Кроссовки Urban Run"]
    assert names(brand="Oxford") == ["Лоферы Classic"]
    assert names(stock="low") == ["Лоферы Classic"]
    assert names(stock="out") == ["Кроссовки Urban Run"]  # размер 41 закончился
    meta = client.get("/api/products/meta", headers=mgr).json()
    # свои бренды + популярные для подсказок
    assert {"Oxford", "Runner", "Nike", "Adidas"} <= set(meta["brands"])


def test_archive_hides_from_list(client, mgr):
    p = create(client, mgr)
    client.patch(f"/api/products/{p['id']}", headers=mgr, json={"archived": True})
    assert client.get("/api/products", headers=mgr).json()["total"] == 0
    assert client.get("/api/products", headers=mgr,
                      params={"archived": True}).json()["total"] == 1


# ---------------------------------------------------------------- права


@pytest.mark.parametrize("role", ["seller", "accountant"])
def test_cannot_create_or_edit_products(client, mgr, users, role):
    p = create(client, mgr)
    h = auth_headers(client, role)
    assert client.post("/api/products", headers=h, json=SHOE).status_code == 403
    assert client.patch(f"/api/products/{p['id']}", headers=h,
                        json={"name": "X"}).status_code == 403
    vid = p["variants"][0]["id"]
    assert client.patch(f"/api/variants/{vid}", headers=h,
                        json={"price_minor": 1}).status_code == 403
    assert client.post(f"/api/products/{p['id']}/photos", headers=h,
                       files={"file": ("a.jpg", jpeg_bytes(10, 10), "image/jpeg")}
                       ).status_code == 403


def test_seller_never_receives_cost(client, mgr, users):
    p = create(client, mgr)
    seller = auth_headers(client, "seller")
    for url in (f"/api/products/{p['id']}", "/api/products",
                "/api/variants/by-barcode/4601234567893"):
        assert "cost_minor" not in client.get(url, headers=seller).text
    # а менеджер и бухгалтер видят
    acc = auth_headers(client, "accountant")
    assert "cost_minor" in client.get(f"/api/products/{p['id']}", headers=acc).text


def test_price_change_is_audited_with_old_and_new(client, db, mgr, users):
    p = create(client, mgr)
    vid = next(v["id"] for v in p["variants"] if v["size"] == "42")
    r = client.patch(f"/api/variants/{vid}", headers=mgr,
                     json={"price_minor": 49000, "cost_minor": 31000})
    assert r.status_code == 200 and r.json()["price_minor"] == 49000
    entry = db.scalar(select(AuditLog).where(AuditLog.action == "price_change"))
    assert entry.old_values == {"price_minor": 45000, "cost_minor": 30000}
    assert entry.new_values == {"price_minor": 49000, "cost_minor": 31000}
    assert entry.user_id == users["manager"].id


def test_stock_cannot_be_changed_via_variant_update(client, db, mgr):
    p = create(client, mgr)
    vid = p["variants"][0]["id"]
    client.patch(f"/api/variants/{vid}", headers=mgr, json={"stock": 999})
    assert db.get(Variant, vid).stock == p["variants"][0]["stock"]


# ---------------------------------------------------------------- фото


def test_photo_upload_resizes_strips_exif_and_makes_thumb(client, mgr):
    p = create(client, mgr)
    r = client.post(f"/api/products/{p['id']}/photos", headers=mgr,
                    files={"file": ("shoe.jpg", jpeg_bytes(exif_gps=True), "image/jpeg")})
    assert r.status_code == 201, r.text
    ph = r.json()
    root = Path(get_settings().media_dir)
    full = Image.open(root / ph["url"].removeprefix("/media/"))
    thumb = Image.open(root / ph["thumb_url"].removeprefix("/media/"))
    assert full.format == "WEBP" and max(full.size) == 1600
    # EXIF-поворот применён: 3000×2000 с ориентацией 6 → вертикальное фото
    assert full.size[1] > full.size[0]
    assert max(thumb.size) == 400
    assert not full.getexif()
    # файл отдаётся сервером
    assert client.get(ph["url"]).status_code == 200


def test_photo_rejects_non_image(client, mgr):
    p = create(client, mgr)
    r = client.post(f"/api/products/{p['id']}/photos", headers=mgr,
                    files={"file": ("x.jpg", b"<?php echo 1; ?>", "image/jpeg")})
    assert r.status_code == 400 and r.json()["detail"]["code"] == "unsupported_image"


def test_photo_delete_and_reorder(client, mgr):
    p = create(client, mgr)
    ids = []
    for _ in range(3):
        ids.append(client.post(f"/api/products/{p['id']}/photos", headers=mgr,
                               files={"file": ("a.jpg", jpeg_bytes(50, 50), "image/jpeg")}
                               ).json()["id"])
    r = client.put(f"/api/products/{p['id']}/photos/order", headers=mgr,
                   json={"ids": list(reversed(ids))})
    assert [x["id"] for x in r.json()] == list(reversed(ids))
    got = client.get(f"/api/products/{p['id']}", headers=mgr).json()
    assert [x["id"] for x in got["photos"]] == list(reversed(ids))
    url = got["photos"][0]["url"]
    assert client.delete(f"/api/photos/{ids[-1]}", headers=mgr).status_code == 204
    assert not (Path(get_settings().media_dir) / url.removeprefix("/media/")).exists()


def test_variant_table_with_totals(client, mgr, users):
    create(client, mgr)
    r = client.get("/api/variants", headers=mgr, params={"sort": "stock"}).json()
    assert r["total"] == 2 and [i["size"] for i in r["items"]] == ["41", "42"]
    assert r["summary"] == {"pairs": 3, "retail_minor": 135000, "cost_minor": 90000}
    assert r["items"][1]["stock_cost_minor"] == 90000
    seller = auth_headers(client, "seller")
    rs = client.get("/api/variants", headers=seller, params={"stock": "out"}).json()
    assert rs["total"] == 1 and "cost" not in str(rs)
