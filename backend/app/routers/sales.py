"""Продажи и отмена продаж — этап 3 (бизнес-правила 2–4 ТЗ)."""

import uuid
from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.audit import audit
from app.deps import DB, CurrentUser, require
from app.models import (
    Product,
    Sale,
    SaleChannel,
    SaleItem,
    SaleStatus,
    StockMovementKind,
    User,
    Variant,
)
from app.permissions import P
from app.product_schemas import MAX_MONEY
from app.routers.debts import PaymentIn, apply_sale_payment, cancel_sale_debts
from app.stock import change_stock, lock_variants

router = APIRouter(prefix="/api", tags=["sales"])

TZ = ZoneInfo("Asia/Dushanbe")
Seller = Annotated[User, Depends(require(P.SALE_CREATE))]
Canceller = Annotated[User, Depends(require(P.SALE_CANCEL))]


class SaleItemIn(BaseModel):
    variant_id: int
    quantity: int = Field(default=1, ge=1, le=100)
    # Цена продажи за единицу. Если отличается от цены в карточке — нужно право
    price_minor: int | None = Field(default=None, ge=0, le=MAX_MONEY)


class SaleIn(BaseModel):
    client_uuid: uuid.UUID | None = None  # создаётся на телефоне; защита от дублей
    items: list[SaleItemIn] = Field(min_length=1, max_length=50)
    note: str = Field(default="", max_length=500)
    # Время продажи на телефоне (для продаж, сделанных без сети)
    sold_at: datetime | None = None
    # Оплата (этап 9). Не указана — наличными
    payment: "PaymentIn | None" = None


class CancelIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


def sale_out(s: Sale, user: User) -> dict:
    show_cost = P.COST_VIEW in user.permission_codes
    items = []
    for it in s.items:
        v = it.variant
        d = {
            "id": it.id,
            "variant_id": it.variant_id,
            "product_id": v.product_id,
            "name": v.product.name,
            "size": v.size,
            "barcode": v.barcode,
            "quantity": it.quantity,
            "price_minor": it.price_minor,
            "thumb_url": v.product.photos[0].thumb_url if v.product.photos else None,
        }
        if show_cost:
            d["cost_minor"] = it.cost_minor
        items.append(d)
    out = {
        "id": s.id,
        "client_uuid": str(s.client_uuid) if s.client_uuid else None,
        "sold_at": s.sold_at.isoformat(),
        "seller_id": s.seller_id,
        "seller_name": s.seller.full_name if s.seller else None,
        "channel": s.channel.value,
        "status": s.status.value,
        "note": s.note,
        "cancelled_at": s.cancelled_at.isoformat() if s.cancelled_at else None,
        "cancel_reason": s.cancel_reason,
        "items": items,
        "total_minor": sum(i.price_minor * i.quantity for i in s.items),
        "payments": [{"method": p.method.value, "amount_minor": p.amount_minor}
                     for p in s.payments],
        "debt_minor": sum(d.amount_minor for d in s.debts if d.status.value != "cancelled"),
    }
    if show_cost:
        out["profit_minor"] = sum((i.price_minor - i.cost_minor) * i.quantity for i in s.items)
    return out


def _load_sale(db: DB, sale_id: int) -> Sale:
    s = db.scalar(
        select(Sale).where(Sale.id == sale_id).options(
            selectinload(Sale.items).selectinload(SaleItem.variant)
            .selectinload(Variant.product).selectinload(Product.photos),
            selectinload(Sale.seller), selectinload(Sale.payments), selectinload(Sale.debts),
        )
    )
    if s is None:
        raise HTTPException(404, detail={"code": "not_found"})
    return s


def _sold_at(value: datetime | None) -> datetime | None:
    """Время с телефона принимаем, только если оно правдоподобно."""
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    now = datetime.now(UTC)
    if value > now + timedelta(minutes=5) or value < now - timedelta(days=14):
        return None
    return value


def create_sale(db: DB, data: SaleIn, user: User, channel: SaleChannel,
                request: Request | None, trusted_prices: bool = False) -> tuple[Sale, bool]:
    """Проводит продажу. Возвращает (продажа, создана_сейчас).

    trusted_prices — цены посчитал сам сервер (скидка по промокоду), право на смену
    цены не нужно."""
    if data.client_uuid:
        existing = db.scalar(select(Sale.id).where(Sale.client_uuid == data.client_uuid))
        if existing:
            return _load_sale(db, existing), False

    # Одинаковые размеры в одной продаже складываем
    qty: dict[int, int] = {}
    price: dict[int, int | None] = {}
    for it in data.items:
        qty[it.variant_id] = qty.get(it.variant_id, 0) + it.quantity
        price.setdefault(it.variant_id, it.price_minor)

    variants = lock_variants(db, list(qty))
    can_override = trusted_prices or P.SALE_PRICE_OVERRIDE in user.permission_codes
    for vid, v in variants.items():
        p = price[vid]
        if p is not None and p != v.price_minor and not can_override:
            raise HTTPException(403, detail={"code": "forbidden",
                                             "missing": [str(P.SALE_PRICE_OVERRIDE)]})

    sale = Sale(client_uuid=data.client_uuid, seller_id=user.id, channel=channel,
                status=SaleStatus.completed, note=data.note.strip())
    if (t := _sold_at(data.sold_at)) is not None:
        sale.sold_at = t
    db.add(sale)
    try:
        db.flush()
    except IntegrityError as e:  # тот же client_uuid пришёл параллельно
        db.rollback()
        existing = db.scalar(select(Sale.id).where(Sale.client_uuid == data.client_uuid))
        if existing:
            return _load_sale(db, existing), False
        raise e

    for vid, q in qty.items():
        v = variants[vid]
        unit = price[vid] if price[vid] is not None else v.price_minor
        # Себестоимость фиксируется на момент продажи (правило 3)
        db.add(SaleItem(sale_id=sale.id, variant_id=vid, quantity=q,
                        price_minor=unit, cost_minor=v.cost_minor))
        change_stock(db, v, -q, StockMovementKind.sale, user, reason=f"Продажа #{sale.id}",
                     sale_id=sale.id, request=request)
        if unit != v.price_minor:
            audit(db, user_id=user.id, action="sale_price_override", entity="sale",
                  entity_id=sale.id, old={"price_minor": v.price_minor},
                  new={"price_minor": unit, "variant_id": vid}, request=request)
    # Оплата: в магазине — сразу; заказ с сайта оплачивается при получении
    if channel == SaleChannel.store:
        total = sum((price[vid] if price[vid] is not None else variants[vid].price_minor) * q
                    for vid, q in qty.items())
        apply_sale_payment(db, sale, total, data.payment, user, request)
    audit(db, user_id=user.id, action="sale_create", entity="sale", entity_id=sale.id,
          new={"channel": channel.value, "items": {str(k): v for k, v in qty.items()}},
          request=request)
    return sale, True


def cancel_sale(db: DB, sale_id: int, reason: str, user: User, request: Request | None) -> Sale:
    """Отмена: продажа остаётся в базе со статусом «отменена», товар возвращается."""
    s = db.scalar(select(Sale).where(Sale.id == sale_id).with_for_update())
    if s is None:
        raise HTTPException(404, detail={"code": "not_found"})
    if s.status == SaleStatus.cancelled:
        raise HTTPException(409, detail={"code": "already_cancelled"})
    items = db.scalars(select(SaleItem).where(SaleItem.sale_id == s.id)).all()
    variants = lock_variants(db, [i.variant_id for i in items])
    for it in items:
        change_stock(db, variants[it.variant_id], it.quantity, StockMovementKind.cancel, user,
                     reason=f"Отмена продажи #{s.id}: {reason}", sale_id=s.id, request=request)
    cancel_sale_debts(db, s.id, user, request)
    s.status = SaleStatus.cancelled
    s.cancelled_at = datetime.now(UTC)
    s.cancelled_by = user.id
    s.cancel_reason = reason
    audit(db, user_id=user.id, action="sale_cancel", entity="sale", entity_id=s.id,
          old={"status": "completed"}, new={"status": "cancelled", "reason": reason},
          request=request)
    return s


def _offline_rejected(db: DB, data: SaleIn, user: User, err: HTTPException) -> None:
    """Продажа, сделанная без сети, не прошла: сообщаем продавцу и менеджерам (ТЗ, раздел 8)."""
    from app.routers.notifications import managers, notify

    db.rollback()
    detail = err.detail if isinstance(err.detail, dict) else {}
    names = []
    for it in data.items:
        v = db.get(Variant, it.variant_id)
        if v is not None:
            names.append(f"{v.product.name}, размер {v.size}")
    what = "; ".join(names) or "товар"
    t = _sold_at(data.sold_at)
    when = t.astimezone(TZ).strftime("%d.%m %H:%M") if t else ""
    reason = ("товар уже закончился на складе" if detail.get("code") == "insufficient_stock"
              else "товар не найден")
    notify(db, [user, *managers(db)], "offline_sale_rejected",
           "Продажа без сети не записана",
           f"{user.full_name}{', ' + when if when else ''}: {what} — {reason}.",
           {"client_uuid": str(data.client_uuid) if data.client_uuid else None,
            "seller_id": user.id, "items": [i.model_dump() for i in data.items],
            "error": detail})
    db.commit()


@router.post("/sales", status_code=status.HTTP_201_CREATED)
def post_sale(data: SaleIn, request: Request, response: Response, db: DB, user: Seller) -> dict:
    offline = request.headers.get("x-offline-sync") == "1"
    try:
        sale, created = create_sale(db, data, user, SaleChannel.store, request)
    except HTTPException as e:
        if offline and e.status_code in (404, 409):
            _offline_rejected(db, data, user, e)
        raise
    db.commit()
    if not created:
        response.status_code = status.HTTP_200_OK  # повторная отправка той же продажи
    return sale_out(_load_sale(db, sale.id), user)


@router.post("/sales/{sale_id}/cancel")
def post_cancel(sale_id: int, data: CancelIn, request: Request, db: DB, user: Canceller) -> dict:
    cancel_sale(db, sale_id, data.reason.strip(), user, request)
    db.commit()
    return sale_out(_load_sale(db, sale_id), user)


def day_bounds(d_from: date, d_to: date) -> tuple[datetime, datetime]:
    """Границы дней по времени Душанбе."""
    return (datetime.combine(d_from, time.min, TZ), datetime.combine(d_to + timedelta(days=1),
                                                                      time.min, TZ))


@router.get("/sales")
def list_sales(
    db: DB,
    user: CurrentUser,
    date_from: date | None = None,
    date_to: date | None = None,
    seller_id: int | None = None,
    status_: Annotated[SaleStatus | None, Query(alias="status")] = None,
    channel: SaleChannel | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    perms = user.permission_codes
    if P.REPORT_SALES not in perms:
        if P.SALE_CREATE not in perms:
            raise HTTPException(403, detail={"code": "forbidden"})
        seller_id = user.id  # продавец видит только свои продажи
    today = datetime.now(TZ).date()
    start, end = day_bounds(date_from or today, date_to or date_from or today)
    q = select(Sale).where(Sale.sold_at >= start, Sale.sold_at < end)
    if seller_id:
        q = q.where(Sale.seller_id == seller_id)
    if status_:
        q = q.where(Sale.status == status_)
    if channel:
        q = q.where(Sale.channel == channel)
    rows = db.scalars(
        q.order_by(Sale.sold_at.desc()).limit(limit).offset(offset).options(
            selectinload(Sale.items).selectinload(SaleItem.variant)
            .selectinload(Variant.product).selectinload(Product.photos),
            selectinload(Sale.seller), selectinload(Sale.payments), selectinload(Sale.debts),
        )
    ).all()
    return {"items": [sale_out(s, user) for s in rows]}


@router.get("/sales/{sale_id}")
def get_sale(sale_id: int, db: DB, user: CurrentUser) -> dict:
    s = _load_sale(db, sale_id)
    perms = user.permission_codes
    if P.REPORT_SALES not in perms and not (P.SALE_CREATE in perms and s.seller_id == user.id):
        raise HTTPException(403, detail={"code": "forbidden"})
    return sale_out(s, user)
