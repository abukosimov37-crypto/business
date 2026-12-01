import pytest

from tests.conftest import auth_headers


@pytest.fixture
def mgr(client, users):
    return auth_headers(client, "manager")


def mk(client, mgr, name, audience, category="Кроссовки", stock=3):
    r = client.post("/api/products", headers=mgr, json={
        "name": name, "brand": "Brand", "category": category, "audience": audience,
        "variants": [{"size": "42", "price_minor": 50000, "stock": stock}]})
    assert r.status_code == 201, r.text
    return r.json()


def test_audience_saved_and_editable(client, mgr):
    p = mk(client, mgr, "A", "men")
    assert p["audience"] == "men"
    r = client.patch(f"/api/products/{p['id']}", headers=mgr, json={"audience": "kids"})
    assert r.json()["audience"] == "kids"
    assert client.patch(f"/api/products/{p['id']}", headers=mgr,
                        json={"audience": "aliens"}).status_code == 422


def test_audience_filter_unisex_in_men_and_women(client, mgr):
    mk(client, mgr, "M", "men")
    mk(client, mgr, "W", "women")
    mk(client, mgr, "U", "unisex")
    mk(client, mgr, "K", "kids")
    names = lambda a: sorted(p["name"] for p in client.get(  # noqa: E731
        f"/api/public/products?audience={a}").json()["items"])
    assert names("men") == ["M", "U"]
    assert names("women") == ["U", "W"]
    assert names("kids") == ["K"]
    assert client.get("/api/public/products?audience=x").status_code == 422


def test_category_filter_and_meta(client, mgr):
    mk(client, mgr, "Boot", "men", category="Ботинки")
    mk(client, mgr, "Run", "men", category="Кроссовки")
    r = client.get("/api/public/products?category=Ботинки").json()
    assert [p["name"] for p in r["items"]] == ["Boot"]
    assert client.get("/api/public/meta").json()["categories"] == ["Ботинки", "Кроссовки"]


def test_home_and_related(client, mgr):
    a = mk(client, mgr, "Run 1", "men")
    mk(client, mgr, "Run 2", "men")
    mk(client, mgr, "Gone", "women", stock=0)  # нет в наличии — не показываем
    home = client.get("/api/public/home").json()
    assert [p["name"] for p in home["new"]] == ["Run 2", "Run 1"]
    sec = {s["key"]: s["count"] for s in home["sections"]}
    assert sec == {"men": 2, "women": 0, "kids": 0}
    assert home["brands"] == ["Brand"]
    full = client.get(f"/api/public/products/{a['id']}").json()
    assert [p["name"] for p in full["related"]] == ["Run 2"]
    assert full["audience"] == "men"


def test_meta_by_audience(client, mgr):
    r = client.post("/api/products", headers=mgr, json={
        "name": "Kid", "brand": "Small", "category": "Сандалии", "audience": "kids",
        "variants": [{"size": "28", "price_minor": 20000, "stock": 2}]})
    assert r.status_code == 201
    mk(client, mgr, "Man", "men")
    all_ = client.get("/api/public/meta").json()
    assert all_["sizes"] == ["28", "42"]
    men = client.get("/api/public/meta?audience=men").json()
    assert men["sizes"] == ["42"] and men["brands"] == ["Brand"]
    assert men["categories"] == ["Кроссовки"] and men["price_min_minor"] == 50000
    kids = client.get("/api/public/meta?audience=kids").json()
    assert kids["sizes"] == ["28"] and kids["categories"] == ["Сандалии"]


def _photo(client, mgr, pid):
    import io

    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (400, 300), "white").save(b, "JPEG")
    r = client.post(f"/api/products/{pid}/photos", headers=mgr,
                    files={"file": ("p.jpg", b.getvalue(), "image/jpeg")})
    assert r.status_code == 201, r.text


def test_hero_slides_group_colors_by_model(client, mgr):
    def mk2(name, brand, color, featured=True, stock=3, photo=True):
        r = client.post("/api/products", headers=mgr, json={
            "name": name, "brand": brand, "color": color, "featured": featured,
            "variants": [{"size": "42", "price_minor": 120000, "stock": stock}]})
        assert r.status_code == 201, r.text
        if photo:
            _photo(client, mgr, r.json()["id"])
        return r.json()

    white = mk2("Air Force 1", "Nike", "white")
    black = mk2("air force 1 ", "NIKE", "black")       # та же модель, другой цвет
    nb = mk2("530", "New Balance", "grey")
    mk2("Hidden", "X", "red", featured=False)           # не отмечен для баннера
    mk2("Gone", "X", "red", stock=0)                    # нет в наличии
    mk2("NoPhoto", "X", "red", photo=False)             # без фото
    hero = client.get("/api/public/home").json()["hero"]
    assert [(s["brand"], s["name"]) for s in hero] == [("Nike", "Air Force 1"),
                                                       ("New Balance", "530")]
    af1 = hero[0]["items"]
    assert [i["color"] for i in af1] == ["white", "black"]
    assert all(i["photo"].endswith(".webp") for i in af1)
    assert af1[0]["id"] == white["id"] and af1[1]["id"] == black["id"]
    assert white["color"] == "white" and white["featured"] is True
    # страница товара — другие цвета той же модели
    colors = client.get(f"/api/public/products/{white['id']}").json()["colors"]
    assert [c["color"] for c in colors] == ["white", "black"]
    assert client.get(f"/api/public/products/{nb['id']}").json()["colors"] == []
    # снять с баннера
    client.patch(f"/api/products/{nb['id']}", headers=mgr, json={"featured": False})
    assert len(client.get("/api/public/home").json()["hero"]) == 1
    assert client.patch(f"/api/products/{nb['id']}", headers=mgr,
                        json={"color": "rainbow"}).status_code == 422
