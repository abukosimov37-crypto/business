"""Публичный каталог и заказы с сайта — этап 8 (ТЗ 5.2).

Покупатель не видит себестоимость и точный остаток: только «в наличии» или
«осталось N» (когда пар мало). Заказ сразу резервирует товар — создаётся продажа
с каналом «онлайн» на общем складе; отмена заказа возвращает товар (правило 5).
"""

import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import exists, func, or_, select
from sqlalchemy.orm import selectinload

from app.audit import audit, client_ip
from app.deps import DB, require
from app.models import (
    Customer,
    Order,
    OrderStatus,
    Product,
    Sale,
    SaleChannel,
    SaleItem,
    User,
    Variant,
)
from app.permissions import P
from app.routers.notifications import notify
from app.routers.sales import SaleIn, cancel_sale, create_sale

router = APIRouter(prefix="/api", tags=["shop"])

FEW = 3  # «осталось N», если пар не больше этого
# Защита от спама. С одного IP — много (у мобильных операторов один адрес на сотни
# абонентов), с одного телефона — мало
ORDERS_PER_IP_PER_HOUR = 30
ORDERS_PER_PHONE_PER_HOUR = 5


# ------------------------------------------------------------------ каталог


def availability(stock: int) -> dict:
    if stock <= 0:
        return {"available": False, "label": "нет", "left": 0}
    if stock <= FEW:
        return {"available": True, "label": "few", "left": stock}
    return {"available": True, "label": "in_stock", "left": None}


def public_product(p: Product, full: bool = False) -> dict:
    sizes = sorted((v for v in p.variants), key=lambda v: _size_key(v.size))
    in_stock = [v for v in sizes if v.stock > 0]
    prices = [v.price_minor for v in in_stock] or [v.price_minor for v in sizes] or [0]
    d = {
        "id": p.id,
        "name": p.name,
        "brand": p.brand,
        "category": p.category,
        "photo": p.photos[0].url if p.photos else None,
        "thumb": (p.photos[0].thumb_url or p.photos[0].url) if p.photos else None,
        "price_from_minor": min(prices),
        "price_to_minor": max(prices),
        "sizes": [v.size for v in in_stock],
    }
    if full:
        d["description"] = p.description
        d["photos"] = [{"url": ph.url, "thumb": ph.thumb_url or ph.url} for ph in p.photos]
        d["variants"] = [{"id": v.id, "size": v.size, "price_minor": v.price_minor,
                          **availability(v.stock)} for v in sizes]
    return d


def _size_key(size: str):
    try:
        return (0, float(size.replace(",", ".")), size)
    except ValueError:
        return (1, 0.0, size)


def _public_base():
    return (select(Product).where(Product.archived.is_(False), Product.is_published.is_(True))
            .where(exists().where(Variant.product_id == Product.id, Variant.stock > 0)))


@router.get("/public/products")
def public_products(
    db: DB,
    q: Annotated[str | None, Query(max_length=100)] = None,
    size: str | None = None,
    brand: str | None = None,
    price_min: Annotated[int | None, Query(ge=0)] = None,
    price_max: Annotated[int | None, Query(ge=0)] = None,
    sort: Literal["new", "cheap", "expensive"] = "new",
    limit: Annotated[int, Query(ge=1, le=60)] = 24,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    query = _public_base()
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(Product.name.ilike(like), Product.brand.ilike(like),
                                Product.category.ilike(like)))
    if brand:
        query = query.where(Product.brand == brand)
    # Фильтры по размеру и цене — по размерам, которые есть в наличии
    cond = [Variant.product_id == Product.id, Variant.stock > 0]
    if size:
        cond.append(Variant.size == size)
    if price_min is not None:
        cond.append(Variant.price_minor >= price_min)
    if price_max is not None:
        cond.append(Variant.price_minor <= price_max)
    if len(cond) > 2:
        query = query.where(exists().where(*cond))
    min_price = (select(func.min(Variant.price_minor))
                 .where(Variant.product_id == Product.id, Variant.stock > 0).scalar_subquery())
    order = {"new": (Product.id.desc(),), "cheap": (min_price.asc(), Product.id.desc()),
             "expensive": (min_price.desc(), Product.id.desc())}[sort]
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.options(selectinload(Product.variants), selectinload(Product.photos))
                      .order_by(*order).limit(limit).offset(offset)).all()
    return {"total": total, "items": [public_product(p) for p in rows]}


@router.get("/public/meta")
def public_meta(db: DB) -> dict:
    base = (select(Variant).join(Product, Product.id == Variant.product_id)
            .where(Product.archived.is_(False), Product.is_published.is_(True), Variant.stock > 0))
    sizes = sorted({v.size for v in db.scalars(base).all()}, key=_size_key)
    brands = db.scalars(select(Product.brand).where(
        Product.brand != "", Product.id.in_(_public_base().with_only_columns(Product.id)))
        .distinct().order_by(Product.brand)).all()
    prices = db.execute(
        select(func.min(Variant.price_minor), func.max(Variant.price_minor))
        .join(Product, Product.id == Variant.product_id)
        .where(Product.archived.is_(False), Product.is_published.is_(True), Variant.stock > 0)
    ).one()
    return {"sizes": sizes, "brands": list(brands),
            "price_min_minor": prices[0] or 0, "price_max_minor": prices[1] or 0}


@router.get("/public/products/{product_id}")
def public_product_one(product_id: int, db: DB) -> dict:
    p = db.scalar(select(Product).where(Product.id == product_id, Product.archived.is_(False),
                                        Product.is_published.is_(True))
                  .options(selectinload(Product.variants), selectinload(Product.photos)))
    if p is None:
        raise HTTPException(404, detail={"code": "not_found"})
    return public_product(p, full=True)


# ------------------------------------------------------------------ заказ


def normalize_phone(raw: str) -> str | None:
    """Таджикский номер → +992XXXXXXXXX. Принимаем 9 цифр или с кодом страны."""
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("00992"):
        digits = digits[2:]
    if len(digits) == 9:
        digits = "992" + digits
    if len(digits) == 12 and digits.startswith("992"):
        return "+" + digits
    return None


class OrderItemIn(BaseModel):
    variant_id: int
    quantity: int = Field(default=1, ge=1, le=10)


class OrderIn(BaseModel):
    client_token: uuid.UUID
    name: str = Field(min_length=2, max_length=128)
    phone: str = Field(min_length=7, max_length=32)
    address: str = Field(min_length=5, max_length=500)
    comment: str = Field(default="", max_length=500)
    items: list[OrderItemIn] = Field(min_length=1, max_length=20)
    website: str = ""  # ловушка для ботов: людям поле не видно

    @field_validator("name", "address", "comment")
    @classmethod
    def clean(cls, v: str) -> str:
        return " ".join(v.split())


def _order_public(o: Order) -> dict:
    items = []
    total = 0
    if o.sale:
        for it in o.sale.items:
            total += it.price_minor * it.quantity
            items.append({"name": it.variant.product.name, "size": it.variant.size,
                          "quantity": it.quantity, "price_minor": it.price_minor})
    return {"id": o.id, "status": o.status.value, "name": o.customer_name,
            "items": items, "total_minor": total, "created_at": o.created_at.isoformat()}


def _load_order(db: DB, oid: int) -> Order:
    o = db.scalar(select(Order).where(Order.id == oid).options(
        selectinload(Order.sale).selectinload(Sale.items).selectinload(SaleItem.variant)
        .selectinload(Variant.product).selectinload(Product.photos)))
    if o is None:
        raise HTTPException(404, detail={"code": "not_found"})
    return o


@router.post("/public/orders", status_code=status.HTTP_201_CREATED)
def place_order(data: OrderIn, request: Request, db: DB) -> dict:
    from app.routers.notifications import managers
    from app.seed import site_user

    existing = db.scalar(select(Order.id).where(Order.client_token == data.client_token))
    if existing:  # форму отправили дважды
        return _order_public(_load_order(db, existing))
    if data.website:
        raise HTTPException(400, detail={"code": "rejected"})
    phone = normalize_phone(data.phone)
    if phone is None:
        raise HTTPException(422, detail={"code": "bad_phone"})
    ip = client_ip(request) or "unknown"
    hour_ago = datetime.now(UTC) - timedelta(hours=1)
    by_ip = db.scalar(select(func.count()).select_from(Order).where(
        Order.ip == ip, Order.created_at > hour_ago))
    by_phone = db.scalar(select(func.count()).select_from(Order).where(
        Order.phone == phone, Order.created_at > hour_ago))
    if by_ip >= ORDERS_PER_IP_PER_HOUR or by_phone >= ORDERS_PER_PHONE_PER_HOUR:
        raise HTTPException(429, detail={"code": "too_many_orders"})
    # Только опубликованные товары
    ids = [i.variant_id for i in data.items]
    ok = set(db.scalars(select(Variant.id).join(Product).where(
        Variant.id.in_(ids), Product.archived.is_(False), Product.is_published.is_(True))).all())
    if set(ids) - ok:
        raise HTTPException(404, detail={"code": "variant_not_found"})

    site = site_user(db)
    sale, _ = create_sale(db, SaleIn(items=[{"variant_id": i.variant_id, "quantity": i.quantity}
                                            for i in data.items], note="Заказ с сайта"),
                          site, SaleChannel.online, request)
    customer = db.scalar(select(Customer).where(Customer.phone == phone))
    if customer is None:
        customer = Customer(name=data.name, phone=phone, address=data.address)
        db.add(customer)
    else:
        customer.name, customer.address = data.name, data.address
    db.flush()
    order = Order(customer_id=customer.id, customer_name=data.name, phone=phone,
                  address=data.address, comment=data.comment, status=OrderStatus.new,
                  sale_id=sale.id, client_token=data.client_token, ip=ip)
    db.add(order)
    db.flush()
    audit(db, user_id=None, action="order_create", entity="order", entity_id=order.id,
          new={"sale_id": sale.id, "phone": phone}, request=request)
    total = sum(i.price_minor * i.quantity for i in
                db.scalars(select(SaleItem).where(SaleItem.sale_id == sale.id)).all())
    notify(db, managers(db), "order_new", f"Новый заказ №{order.id}",
           f"{data.name}, {phone} — {total / 100:,.0f} смн".replace(",", " "),
           {"order_id": order.id})
    db.commit()
    return _order_public(_load_order(db, order.id))


# ------------------------------------------------------------------ обработка

OrderManager = Annotated[User, Depends(require(P.ORDER_MANAGE))]

# Разрешённые переходы статусов
NEXT = {
    OrderStatus.new: {OrderStatus.assembled, OrderStatus.cancelled},
    OrderStatus.assembled: {OrderStatus.delivered, OrderStatus.cancelled},
    OrderStatus.delivered: {OrderStatus.paid, OrderStatus.cancelled},
    OrderStatus.paid: set(),
    OrderStatus.cancelled: set(),
}


def order_out(o: Order, user: User) -> dict:
    d = _order_public(o)
    d.update({"phone": o.phone, "address": o.address, "comment": o.comment,
              "sale_id": o.sale_id, "updated_at": o.updated_at.isoformat(),
              "next": sorted(s.value for s in NEXT[o.status])})
    if o.sale:
        for it, src in zip(d["items"], o.sale.items, strict=True):
            it["variant_id"] = src.variant_id
            it["product_id"] = src.variant.product_id
            it["barcode"] = src.variant.barcode
            ph = src.variant.product.photos
            it["thumb"] = (ph[0].thumb_url or ph[0].url) if ph else None
    return d


class StatusIn(BaseModel):
    status: OrderStatus
    reason: str = Field(default="", max_length=500)
    # Как оплатили при получении (для статуса «оплачен»)
    method: Literal["cash", "card", "transfer"] = "cash"


@router.get("/orders")
def list_orders(db: DB, user: OrderManager, status_: Annotated[
        OrderStatus | None, Query(alias="status")] = None,
        limit: Annotated[int, Query(ge=1, le=200)] = 100) -> dict:
    q = select(Order).options(
        selectinload(Order.sale).selectinload(Sale.items).selectinload(SaleItem.variant)
        .selectinload(Variant.product).selectinload(Product.photos))
    if status_:
        q = q.where(Order.status == status_)
    rows = db.scalars(q.order_by(Order.id.desc()).limit(limit)).all()
    counts = dict(db.execute(select(Order.status, func.count()).group_by(Order.status)).all())
    return {"items": [order_out(o, user) for o in rows],
            "counts": {s.value: counts.get(s, 0) for s in OrderStatus}}


@router.get("/orders/{order_id}")
def get_order(order_id: int, db: DB, user: OrderManager) -> dict:
    return order_out(_load_order(db, order_id), user)


@router.post("/orders/{order_id}/status")
def set_status(order_id: int, data: StatusIn, request: Request, db: DB,
               user: OrderManager) -> dict:
    o = db.scalar(select(Order).where(Order.id == order_id).with_for_update())
    if o is None:
        raise HTTPException(404, detail={"code": "not_found"})
    if data.status not in NEXT[o.status]:
        raise HTTPException(409, detail={"code": "bad_transition", "from": o.status.value,
                                         "to": data.status.value})
    if data.status == OrderStatus.cancelled:
        reason = data.reason.strip() or "Отмена заказа"
        if o.sale_id:
            cancel_sale(db, o.sale_id, f"Заказ №{o.id}: {reason}", user, request)  # правило 5
    if data.status == OrderStatus.paid and o.sale_id:
        from app.routers.debts import record_order_payment

        record_order_payment(db, o.sale_id, data.method, user)
    old = o.status
    o.status = data.status
    o.status_changed_by = user.id
    audit(db, user_id=user.id, action="order_status", entity="order", entity_id=o.id,
          old={"status": old.value}, new={"status": data.status.value, "reason": data.reason,
               **({"method": data.method} if data.status == OrderStatus.paid else {})},
          request=request)
    db.commit()
    return order_out(_load_order(db, o.id), user)
