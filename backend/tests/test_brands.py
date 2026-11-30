from app.brands import canonical_brand
from tests.conftest import auth_headers


def test_canonical_brand():
    assert canonical_brand(" nike ") == "Nike"
    assert canonical_brand("NEW BALANCE") == "New Balance"
    assert canonical_brand("newbalance") == "New Balance"
    assert canonical_brand("dr martens") == "Dr. Martens"
    assert canonical_brand("adidas") == "Adidas"
    assert canonical_brand("myshoes", ["MyShoes"]) == "MyShoes"
    assert canonical_brand("Local Brand") == "Local Brand"
    assert canonical_brand("") == ""


def test_meta_has_popular_brands_and_normalizes_on_save(client, users):
    h = auth_headers(client, "manager")
    meta = client.get("/api/products/meta", headers=h).json()
    for b in ("Nike", "Adidas", "New Balance", "Puma", "Asics"):
        assert b in meta["brands"]
    assert "Кроссовки" in meta["categories"]
    p = client.post("/api/products", headers=h, json={
        "name": "Air", "brand": "NIKE",
        "variants": [{"size": "42", "price_minor": 1, "stock": 1}]}).json()
    assert p["brand"] == "Nike"
    p2 = client.post("/api/products", headers=h, json={
        "name": "Local", "brand": "Zarina Shoes", "variants": []}).json()
    r = client.patch(f"/api/products/{p2['id']}", headers=h, json={"brand": "new balance"})
    assert r.json()["brand"] == "New Balance"
    meta = client.get("/api/products/meta", headers=h).json()
    assert meta["brands"].count("Nike") == 1  # свой и популярный не дублируются
