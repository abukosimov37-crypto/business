import io

import pytest
from PIL import Image

from app import barcode_lookup as bl
from tests.conftest import auth_headers


@pytest.fixture(autouse=True)
def fake_sources(monkeypatch):
    bl._cache.clear()
    calls = []

    def first(code):
        calls.append(("first", code))
        if code == "0000000000000":
            raise OSError("network down")
        if code == "4006381333931":
            return bl.LookupResult(found=True, name="Кроссовки Runner", brand="Acme",
                                   category="Обувь", images=["https://img.example/1.jpg"],
                                   source="test")
        return None

    def second(code):
        calls.append(("second", code))
        return None

    monkeypatch.setattr(bl, "SOURCES", (first, second))

    def fake_download(url):
        assert url == "https://img.example/1.jpg"
        b = io.BytesIO()
        Image.new("RGB", (900, 600), "green").save(b, "JPEG")
        return b.getvalue()

    monkeypatch.setattr(bl, "download_image", fake_download)
    return calls


def test_lookup_found_and_cached(client, users, fake_sources):
    h = auth_headers(client, "manager")
    r = client.get("/api/products/lookup/4006381333931", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert body["found"] and body["name"] == "Кроссовки Runner" and body["brand"] == "Acme"
    client.get("/api/products/lookup/4006381333931", headers=h)
    assert len([c for c in fake_sources if c[0] == "first"]) == 1  # второй раз — из кэша


def test_lookup_not_found_and_network_error_not_cached(client, users, fake_sources):
    h = auth_headers(client, "manager")
    assert client.get("/api/products/lookup/1234567890128", headers=h).json()["found"] is False
    assert client.get("/api/products/lookup/0000000000000", headers=h).json()["found"] is False
    client.get("/api/products/lookup/0000000000000", headers=h)
    assert len([c for c in fake_sources if c == ("first", "0000000000000")]) == 2


def test_lookup_requires_product_edit(client, users):
    h = auth_headers(client, "seller")
    assert client.get("/api/products/lookup/4006381333931", headers=h).status_code == 403


def test_lookup_rejects_bad_barcode(client, users):
    h = auth_headers(client, "manager")
    assert client.get("/api/products/lookup/abc%2F..%2Fx", headers=h).status_code in (404, 422)


def test_photo_from_lookup(client, users):
    h = auth_headers(client, "manager")
    p = client.post("/api/products", headers=h, json={
        "name": "Кроссовки Runner", "variants": [{"size": "42", "price_minor": 10000}]}).json()
    r = client.post(f"/api/products/{p['id']}/photos/from-lookup", headers=h,
                    json={"barcode": "4006381333931", "index": 0})
    assert r.status_code == 201, r.text
    assert r.json()["url"].endswith(".webp")
    # фото с номером, которого нет в результате поиска, — нельзя
    r = client.post(f"/api/products/{p['id']}/photos/from-lookup", headers=h,
                    json={"barcode": "4006381333931", "index": 3})
    assert r.status_code == 404


def test_download_image_blocks_private_addresses():
    for url in ("http://127.0.0.1/x.jpg", "http://localhost/x.jpg", "http://10.0.0.1/a",
                "http://169.254.169.254/latest", "file:///etc/passwd", "ftp://x/y"):
        with pytest.raises(ValueError):
            _real_download(url)


_real_download = bl.download_image
