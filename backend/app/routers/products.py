"""Товары, размеры (варианты), штрихкоды и фото — этап 2."""

from typing import Annotated, Literal

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Path,
    Query,
    Request,
    UploadFile,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app import barcode_lookup
from app.audit import audit
from app.barcodes import generate_barcode
from app.brands import POPULAR_BRANDS, POPULAR_CATEGORIES, canonical_brand, merge
from app.deps import DB, require
from app.media import MAX_UPLOAD_BYTES, BadImage, delete_media, save_product_photo
from app.models import (
    Product,
    ProductPhoto,
    StockMovement,
    StockMovementKind,
    User,
    Variant,
)
from app.permissions import P
from app.product_schemas import PhotoOrder, ProductIn, ProductUpdate, VariantIn, VariantUpdate

router = APIRouter(prefix="/api", tags=["products"])

Viewer = Annotated[User, Depends(require(P.PRODUCT_VIEW))]
Scanner = Annotated[User, Depends(require(P.SCAN))]
Editor = Annotated[User, Depends(require(P.PRODUCT_EDIT))]

LOW_STOCK = 2  # «заканчивается»: осталось 1–2 пары
MAX_PHOTOS = 10


def _err(code: int, name: str, **extra) -> HTTPException:
    return HTTPException(code, detail={"code": name, **extra})


# ------------------------------------------------------------------ вывод


def variant_out(v: Variant, user: User) -> dict:
    d = {
        "id": v.id,
        "product_id": v.product_id,
        "barcode": v.barcode,
        "barcode_generated": v.barcode_generated,
        "size": v.size,
        "price_minor": v.price_minor,
        "stock": v.stock,
    }
    # Себестоимость не уходит с сервера к тем, кому её видеть нельзя
    if P.COST_VIEW in user.permission_codes:
        d["cost_minor"] = v.cost_minor
    return d


def photo_out(ph: ProductPhoto) -> dict:
    return {"id": ph.id, "url": ph.url, "thumb_url": ph.thumb_url or ph.url}


def _size_key(size: str):
    # 38 < 38.5 < 39 < 40 …, буквенные размеры — после чисел
    try:
        return (0, float(size.replace(",", ".")), size)
    except ValueError:
        return (1, 0.0, size)


def product_out(p: Product, user: User) -> dict:
    variants = sorted(p.variants, key=lambda v: _size_key(v.size))
    return {
        "id": p.id,
        "name": p.name,
        "brand": p.brand,
        "category": p.category,
        "audience": p.audience,
        "color": p.color,
        "featured": p.featured,
        "description": p.description,
        "archived": p.archived,
        "is_published": p.is_published,
        "photos": [photo_out(ph) for ph in p.photos],
        "variants": [variant_out(v, user) for v in variants],
        "total_stock": sum(v.stock for v in variants),
    }


def _load(db: Session, product_id: int) -> Product:
    p = db.scalar(
        select(Product)
        .where(Product.id == product_id)
        .options(selectinload(Product.variants), selectinload(Product.photos))
    )
    if p is None:
        raise _err(404, "not_found")
    return p


def _commit_or_conflict(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        msg = str(e.orig)
        if "variants_barcode_key" in msg:
            raise _err(409, "barcode_taken") from e
        if "variants_product_size_unique" in msg:
            raise _err(409, "size_taken") from e
        raise


def _add_variant(db: Session, product: Product, data: VariantIn, actor: User, request) -> Variant:
    barcode = data.barcode
    generated = False
    if not barcode:
        barcode, generated = generate_barcode(db), True
    elif db.scalar(select(Variant.id).where(Variant.barcode == barcode)):
        raise _err(409, "barcode_taken", barcode=barcode)
    v = Variant(
        product=product,
        size=data.size,
        barcode=barcode,
        barcode_generated=generated,
        price_minor=data.price_minor,
        cost_minor=data.cost_minor,
        stock=data.stock,
    )
    db.add(v)
    db.flush()
    if data.stock:
        db.add(StockMovement(variant_id=v.id, delta=data.stock, stock_after=data.stock,
                             kind=StockMovementKind.initial, reason="Начальный остаток",
                             user_id=actor.id))
    audit(db, user_id=actor.id, action="variant_create", entity="variant", entity_id=v.id,
          new={"product_id": product.id, "size": v.size, "barcode": v.barcode,
               "price_minor": v.price_minor, "cost_minor": v.cost_minor, "stock": v.stock},
          request=request)
    return v


# ------------------------------------------------------------------ чтение


@router.get("/products")
def list_products(
    db: DB,
    user: Viewer,
    q: Annotated[str | None, Query(max_length=100)] = None,
    brand: str | None = None,
    category: str | None = None,
    stock: Literal["low", "out"] | None = None,
    archived: bool = False,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    query = select(Product).where(Product.archived.is_(archived))
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(
            Product.name.ilike(like),
            Product.brand.ilike(like),
            exists().where(Variant.product_id == Product.id, Variant.barcode == q.strip()),
        ))
    if brand:
        query = query.where(Product.brand == brand)
    if category:
        query = query.where(Product.category == category)
    total_stock = (
        select(func.coalesce(func.sum(Variant.stock), 0))
        .where(Variant.product_id == Product.id)
        .scalar_subquery()
    )
    if stock == "out":
        # Нет в наличии: хотя бы один размер закончился
        query = query.where(exists().where(Variant.product_id == Product.id, Variant.stock == 0))
    elif stock == "low":
        query = query.where(exists().where(Variant.product_id == Product.id,
                                           Variant.stock > 0, Variant.stock <= LOW_STOCK))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(
        query.options(selectinload(Product.variants), selectinload(Product.photos))
        .order_by(total_stock.asc() if stock else Product.created_at.desc(), Product.id.desc())
        .limit(limit).offset(offset)
    ).all()
    return {"total": total, "items": [product_out(p, user) for p in rows]}


@router.get("/products/meta")
def products_meta(db: DB, _: Viewer) -> dict:
    """Списки брендов и категорий для подсказок в формах и фильтрах."""
    brands = db.scalars(select(Product.brand).where(Product.brand != "").distinct()
                        .order_by(Product.brand)).all()
    cats = db.scalars(select(Product.category).where(Product.category != "").distinct()
                      .order_by(Product.category)).all()
    # Свои бренды и категории + популярные (подсказки при заведении товара)
    return {"brands": merge(list(brands), POPULAR_BRANDS),
            "categories": merge(list(cats), POPULAR_CATEGORIES), "low_stock": LOW_STOCK}


def _known_brands(db: Session) -> list[str]:
    return list(db.scalars(select(Product.brand).where(Product.brand != "").distinct()).all())


@router.get("/variants")
def list_variants(
    db: DB,
    user: Viewer,
    q: Annotated[str | None, Query(max_length=100)] = None,
    stock: Literal["low", "out", "in"] | None = None,
    sort: Literal["name", "stock", "price"] = "name",
    limit: Annotated[int, Query(ge=1, le=500)] = 200,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    """Остатки построчно (размер = строка) — таблица для админ-панели."""
    query = (select(Variant, Product).join(Product, Product.id == Variant.product_id)
             .where(Product.archived.is_(False)))
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(Product.name.ilike(like), Product.brand.ilike(like),
                                Variant.barcode == q.strip()))
    if stock == "out":
        query = query.where(Variant.stock == 0)
    elif stock == "low":
        query = query.where(Variant.stock > 0, Variant.stock <= LOW_STOCK)
    elif stock == "in":
        query = query.where(Variant.stock > 0)
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    order = {"name": (Product.name, Variant.size), "stock": (Variant.stock, Product.name),
             "price": (Variant.price_minor.desc(), Product.name)}[sort]
    rows = db.execute(query.order_by(*order).limit(limit).offset(offset)).all()
    show_cost = P.COST_VIEW in user.permission_codes
    items = []
    for v, p in rows:
        d = {**variant_out(v, user), "name": p.name, "brand": p.brand, "category": p.category}
        if show_cost:
            d["stock_cost_minor"] = v.cost_minor * v.stock
        items.append(d)
    totals = db.execute(select(func.coalesce(func.sum(Variant.stock), 0),
                               func.coalesce(func.sum(Variant.stock * Variant.price_minor), 0),
                               func.coalesce(func.sum(Variant.stock * Variant.cost_minor), 0))
                        .join(Product, Product.id == Variant.product_id)
                        .where(Product.archived.is_(False))).one()
    summary = {"pairs": int(totals[0]), "retail_minor": int(totals[1])}
    if show_cost:
        summary["cost_minor"] = int(totals[2])
    return {"total": total, "items": items, "summary": summary}


@router.get("/catalog/offline")
def offline_catalog(db: DB, user: Scanner) -> dict:
    """Весь справочник (без архива) — телефон кэширует его, чтобы сканер работал без сети."""
    rows = db.scalars(
        select(Product).where(Product.archived.is_(False))
        .options(selectinload(Product.variants), selectinload(Product.photos))
        .order_by(Product.id)
    ).all()
    return {"items": [product_out(p, user) for p in rows]}


@router.get("/products/{product_id}")
def get_product(product_id: int, db: DB, user: Viewer) -> dict:
    return product_out(_load(db, product_id), user)


@router.get("/variants/by-barcode/{barcode}")
def find_by_barcode(barcode: str, db: DB, user: Scanner) -> dict:
    v = db.scalar(select(Variant).where(Variant.barcode == barcode.strip()))
    if v is None:
        raise _err(404, "barcode_not_found", barcode=barcode)
    p = _load(db, v.product_id)
    return {"variant": variant_out(v, user), "product": product_out(p, user)}


# ------------------------------------------------------------------ изменение


@router.post("/products", status_code=status.HTTP_201_CREATED)
def create_product(data: ProductIn, request: Request, db: DB, user: Editor) -> dict:
    sizes = [v.size for v in data.variants]
    if len(sizes) != len(set(sizes)):
        raise _err(409, "size_taken")
    codes = [v.barcode for v in data.variants if v.barcode]
    if len(codes) != len(set(codes)):
        raise _err(409, "barcode_taken")
    p = Product(name=data.name, brand=canonical_brand(data.brand, _known_brands(db)),
                category=data.category, audience=data.audience, color=data.color,
                featured=data.featured, description=data.description)
    db.add(p)
    db.flush()
    audit(db, user_id=user.id, action="product_create", entity="product", entity_id=p.id,
          new={"name": p.name, "brand": p.brand, "category": p.category}, request=request)
    for vd in data.variants:
        _add_variant(db, p, vd, user, request)
    _commit_or_conflict(db)
    return product_out(_load(db, p.id), user)


@router.patch("/products/{product_id}")
def update_product(product_id: int, data: ProductUpdate, request: Request, db: DB,
                   user: Editor) -> dict:
    p = _load(db, product_id)
    old, new = {}, {}
    for field, value in data.model_dump(exclude_none=True).items():
        if field == "brand":
            value = canonical_brand(value, [b for b in _known_brands(db) if b != p.brand])
        if field == "name" and not value:
            raise _err(422, "validation")
        if getattr(p, field) != value:
            old[field], new[field] = getattr(p, field), value
            setattr(p, field, value)
    if new:
        audit(db, user_id=user.id, action="product_update", entity="product", entity_id=p.id,
              old=old, new=new, request=request)
    db.commit()
    return product_out(_load(db, p.id), user)


@router.post("/products/{product_id}/variants", status_code=status.HTTP_201_CREATED)
def add_variant(product_id: int, data: VariantIn, request: Request, db: DB,
                user: Editor) -> dict:
    p = _load(db, product_id)
    if any(v.size == data.size for v in p.variants):
        raise _err(409, "size_taken")
    v = _add_variant(db, p, data, user, request)
    _commit_or_conflict(db)
    return variant_out(v, user)


@router.patch("/variants/{variant_id}")
def update_variant(variant_id: int, data: VariantUpdate, request: Request, db: DB,
                   user: Editor) -> dict:
    v = db.get(Variant, variant_id)
    if v is None:
        raise _err(404, "not_found")
    changes = data.model_dump(exclude_none=True)
    # Цена и себестоимость — отдельное право (у бухгалтера и продавца его нет)
    if {"price_minor", "cost_minor"} & changes.keys() and P.PRICE_EDIT not in user.permission_codes:
        raise _err(403, "forbidden", missing=[str(P.PRICE_EDIT)])
    if "cost_minor" in changes and P.COST_VIEW not in user.permission_codes:
        raise _err(403, "forbidden", missing=[str(P.COST_VIEW)])
    old, new = {}, {}
    for field, value in changes.items():
        if getattr(v, field) != value:
            old[field], new[field] = getattr(v, field), value
            setattr(v, field, value)
    if "barcode" in new:
        v.barcode_generated = False
    if new:
        action = "price_change" if {"price_minor", "cost_minor"} & new.keys() else "variant_update"
        audit(db, user_id=user.id, action=action, entity="variant", entity_id=v.id,
              old=old, new=new, request=request)
    _commit_or_conflict(db)
    return variant_out(v, user)


@router.post("/barcodes/generate")
def new_barcode(db: DB, _: Editor) -> dict:
    code = generate_barcode(db)
    db.commit()
    return {"barcode": code}


# ------------------------------------------------------------------ фото


@router.post("/products/{product_id}/photos", status_code=status.HTTP_201_CREATED)
async def upload_photo(product_id: int, request: Request, db: DB, user: Editor,
                       file: Annotated[UploadFile, File()]) -> dict:
    p = _load(db, product_id)
    if len(p.photos) >= MAX_PHOTOS:
        raise _err(400, "too_many_photos", max=MAX_PHOTOS)
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    try:
        url, thumb = save_product_photo(data)
    except BadImage as e:
        raise _err(400, str(e)) from e
    ph = ProductPhoto(product_id=p.id, url=url, thumb_url=thumb,
                      position=max((x.position for x in p.photos), default=-1) + 1)
    db.add(ph)
    db.flush()
    audit(db, user_id=user.id, action="photo_add", entity="product", entity_id=p.id,
          new={"photo_id": ph.id, "url": url}, request=request)
    db.commit()
    return photo_out(ph)


BARCODE_RE = r"^[0-9A-Za-z-]+$"


class LookupPhotoIn(BaseModel):
    barcode: str = Field(min_length=4, max_length=32, pattern=BARCODE_RE)
    index: int = Field(ge=0, lt=barcode_lookup.MAX_IMAGES)


@router.get("/products/lookup/{barcode}")
def lookup_barcode(barcode: Annotated[str, Path(min_length=4, max_length=32, pattern=BARCODE_RE)],
                   user: Editor) -> dict:
    """Данные о товаре из открытых баз штрихкодов (для заполнения нового товара)."""
    return barcode_lookup.lookup(barcode).as_dict()


@router.post("/products/{product_id}/photos/from-lookup", status_code=status.HTTP_201_CREATED)
def photo_from_lookup(product_id: int, data: LookupPhotoIn, request: Request, db: DB,
                      user: Editor) -> dict:
    """Сохраняет фото, найденное по штрихкоду. Клиент передаёт не ссылку, а номер фото
    в результате поиска — сервер не скачивает произвольные адреса."""
    p = _load(db, product_id)
    if len(p.photos) >= MAX_PHOTOS:
        raise _err(400, "too_many_photos", max=MAX_PHOTOS)
    images = barcode_lookup.lookup(data.barcode).images
    if data.index >= len(images):
        raise _err(404, "not_found")
    try:
        raw = barcode_lookup.download_image(images[data.index])
        url, thumb = save_product_photo(raw)
    except BadImage as e:
        raise _err(400, str(e)) from e
    except Exception as e:
        raise _err(502, "photo_download_failed") from e
    ph = ProductPhoto(product_id=p.id, url=url, thumb_url=thumb,
                      position=max((x.position for x in p.photos), default=-1) + 1)
    db.add(ph)
    db.flush()
    audit(db, user_id=user.id, action="photo_add", entity="product", entity_id=p.id,
          new={"photo_id": ph.id, "url": url, "from": images[data.index]}, request=request)
    db.commit()
    return photo_out(ph)


@router.delete("/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_photo(photo_id: int, request: Request, db: DB, user: Editor) -> None:
    ph = db.get(ProductPhoto, photo_id)
    if ph is None:
        raise _err(404, "not_found")
    urls = (ph.url, ph.thumb_url)
    audit(db, user_id=user.id, action="photo_remove", entity="product", entity_id=ph.product_id,
          old={"photo_id": ph.id, "url": ph.url}, request=request)
    db.delete(ph)
    db.commit()
    delete_media(*urls)


@router.put("/products/{product_id}/photos/order")
def reorder_photos(product_id: int, data: PhotoOrder, db: DB, user: Editor) -> list[dict]:
    p = _load(db, product_id)
    by_id = {ph.id: ph for ph in p.photos}
    if sorted(data.ids) != sorted(by_id):
        raise _err(400, "photo_set_mismatch")
    for i, pid in enumerate(data.ids):
        by_id[pid].position = i
    db.commit()
    return [photo_out(by_id[i]) for i in data.ids]
