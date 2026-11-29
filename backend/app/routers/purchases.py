"""Приход товара, ручная корректировка и история движений остатка — этап 4."""

from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.audit import audit
from app.deps import DB, CurrentUser, require
from app.models import (
    Currency,
    Purchase,
    PurchaseItem,
    StockMovement,
    StockMovementKind,
    User,
    Variant,
)
from app.permissions import P
from app.product_schemas import MAX_MONEY
from app.routers.sales import TZ
from app.stock import change_stock, lock_variants

router = APIRouter(prefix="/api", tags=["purchases"])

Buyer = Annotated[User, Depends(require(P.PURCHASE_CREATE))]
Adjuster = Annotated[User, Depends(require(P.STOCK_ADJUST))]
Viewer = Annotated[User, Depends(require(P.PRODUCT_VIEW))]


class PurchaseItemIn(BaseModel):
    variant_id: int
    quantity: int = Field(ge=1, le=10_000)
    unit_price_minor: int = Field(ge=0, le=MAX_MONEY)  # в валюте прихода


class PurchaseIn(BaseModel):
    purchase_date: date | None = None
    supplier: str = Field(default="", max_length=255)
    currency: Currency = Currency.TJS
    # Сколько сомони за 1 единицу валюты на день прихода
    exchange_rate: Decimal = Field(default=Decimal(1), gt=0, le=100_000, decimal_places=6)
    delivery_cost_minor: int = Field(default=0, ge=0, le=MAX_MONEY)  # в валюте прихода
    note: str = Field(default="", max_length=1000)
    items: list[PurchaseItemIn] = Field(min_length=1, max_length=300)

    @field_validator("supplier", "note")
    @classmethod
    def strip(cls, v: str) -> str:
        return " ".join(v.split()) if v else v

    @model_validator(mode="after")
    def tjs_rate(self):
        if self.currency == Currency.TJS:
            self.exchange_rate = Decimal(1)
        return self


class AdjustIn(BaseModel):
    delta: int = Field(ge=-10_000, le=10_000)
    reason: str = Field(min_length=3, max_length=500)

    @field_validator("delta")
    @classmethod
    def nonzero(cls, v: int) -> int:
        if v == 0:
            raise ValueError("delta = 0")
        return v


def _round(x: Decimal) -> int:
    return int(x.quantize(Decimal(1), rounding=ROUND_HALF_UP))


def landed_costs(data: PurchaseIn) -> list[int]:
    """Себестоимость единицы в дирамах: цена × курс + доставка, поделённая на все пары."""
    rate = data.exchange_rate
    total_qty = sum(i.quantity for i in data.items)
    delivery_per_unit = Decimal(data.delivery_cost_minor) * rate / total_qty
    return [_round(Decimal(i.unit_price_minor) * rate + delivery_per_unit) for i in data.items]


def purchase_out(p: Purchase, show_cost: bool) -> dict:
    items = []
    for it in p.items:
        v = it.variant
        d = {"variant_id": it.variant_id, "product_id": v.product_id, "name": v.product.name,
             "size": v.size, "barcode": v.barcode, "quantity": it.quantity}
        if show_cost:
            d["unit_price_minor"] = it.unit_price_minor
        items.append(d)
    out = {
        "id": p.id,
        "purchase_date": p.purchase_date.isoformat(),
        "supplier": p.supplier,
        "currency": p.currency.value,
        "exchange_rate": str(p.exchange_rate.normalize()),
        "note": p.note,
        "created_by": p.created_by,
        "created_by_name": p.author.full_name if p.author else None,
        "created_at": p.created_at.isoformat(),
        "items": items,
        "total_qty": sum(i.quantity for i in p.items),
    }
    if show_cost:
        goods = sum(i.unit_price_minor * i.quantity for i in p.items)
        out["delivery_cost_minor"] = p.delivery_cost_minor
        out["total_minor"] = goods + p.delivery_cost_minor  # в валюте прихода
        out["total_tjs_minor"] = _round(Decimal(goods + p.delivery_cost_minor) * p.exchange_rate)
    return out


def _load(db: DB, pid: int) -> Purchase:
    p = db.scalar(select(Purchase).where(Purchase.id == pid).options(
        selectinload(Purchase.items).selectinload(PurchaseItem.variant)
        .selectinload(Variant.product), selectinload(Purchase.author)))
    if p is None:
        raise HTTPException(404, detail={"code": "not_found"})
    return p


@router.post("/purchases", status_code=status.HTTP_201_CREATED)
def create_purchase(data: PurchaseIn, request: Request, db: DB, user: Buyer) -> dict:
    variants = lock_variants(db, [i.variant_id for i in data.items])
    p = Purchase(supplier=data.supplier, currency=data.currency,
                 exchange_rate=data.exchange_rate, delivery_cost_minor=data.delivery_cost_minor,
                 created_by=user.id, note=data.note)
    # Дата прихода — по времени Душанбе (часы сервера и БД идут по UTC)
    p.purchase_date = data.purchase_date or datetime.now(TZ).date()
    db.add(p)
    db.flush()
    for item, landed in zip(data.items, landed_costs(data), strict=True):
        v = variants[item.variant_id]
        db.add(PurchaseItem(purchase_id=p.id, variant_id=v.id, quantity=item.quantity,
                            unit_price_minor=item.unit_price_minor))
        # Одна себестоимость на размер (правило 6): средняя по остатку и новой партии
        before_qty = v.stock
        old_cost = v.cost_minor
        new_cost = landed if before_qty <= 0 else _round(
            (Decimal(before_qty) * old_cost + Decimal(item.quantity) * landed)
            / (before_qty + item.quantity))
        change_stock(db, v, item.quantity, StockMovementKind.purchase, user,
                     reason=f"Приход #{p.id}", purchase_id=p.id, request=request)
        if new_cost != old_cost:
            v.cost_minor = new_cost
            audit(db, user_id=user.id, action="price_change", entity="variant", entity_id=v.id,
                  old={"cost_minor": old_cost},
                  new={"cost_minor": new_cost, "reason": f"Приход #{p.id}",
                       "landed_minor": landed}, request=request)
    audit(db, user_id=user.id, action="purchase_create", entity="purchase", entity_id=p.id,
          new={"currency": data.currency.value, "rate": str(data.exchange_rate),
               "items": len(data.items), "qty": sum(i.quantity for i in data.items)},
          request=request)
    db.commit()
    return purchase_out(_load(db, p.id), True)


@router.get("/purchases")
def list_purchases(
    db: DB,
    user: CurrentUser,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    perms = user.permission_codes
    if P.PURCHASE_CREATE not in perms and P.REPORT_FINANCE not in perms:
        raise HTTPException(403, detail={"code": "forbidden"})
    q = select(Purchase)
    if date_from:
        q = q.where(Purchase.purchase_date >= date_from)
    if date_to:
        q = q.where(Purchase.purchase_date <= date_to)
    rows = db.scalars(q.order_by(Purchase.purchase_date.desc(), Purchase.id.desc())
                      .limit(limit).offset(offset).options(
        selectinload(Purchase.items).selectinload(PurchaseItem.variant)
        .selectinload(Variant.product), selectinload(Purchase.author))).all()
    show_cost = P.COST_VIEW in perms
    return {"items": [purchase_out(p, show_cost) for p in rows]}


@router.get("/purchases/{purchase_id}")
def get_purchase(purchase_id: int, db: DB, user: CurrentUser) -> dict:
    perms = user.permission_codes
    if P.PURCHASE_CREATE not in perms and P.REPORT_FINANCE not in perms:
        raise HTTPException(403, detail={"code": "forbidden"})
    return purchase_out(_load(db, purchase_id), P.COST_VIEW in perms)


@router.post("/variants/{variant_id}/adjust")
def adjust_stock(variant_id: int, data: AdjustIn, request: Request, db: DB,
                 user: Adjuster) -> dict:
    """Ручная корректировка (пересчёт, брак, потеря) — только с причиной."""
    v = lock_variants(db, [variant_id])[variant_id]
    change_stock(db, v, data.delta, StockMovementKind.adjustment, user,
                 reason=data.reason.strip(), request=request)
    db.commit()
    return {"variant_id": v.id, "stock": v.stock}


@router.get("/variants/{variant_id}/movements")
def movements(variant_id: int, db: DB, _: Viewer,
              limit: Annotated[int, Query(ge=1, le=200)] = 50) -> dict:
    if db.get(Variant, variant_id) is None:
        raise HTTPException(404, detail={"code": "not_found"})
    rows = db.execute(
        select(StockMovement, User.full_name)
        .outerjoin(User, User.id == StockMovement.user_id)
        .where(StockMovement.variant_id == variant_id)
        .order_by(StockMovement.id.desc()).limit(limit)
    ).all()
    return {"items": [{
        "id": m.id, "at": m.created_at.isoformat(), "delta": m.delta,
        "stock_after": m.stock_after, "kind": m.kind.value, "reason": m.reason,
        "user_name": name, "sale_id": m.sale_id, "purchase_id": m.purchase_id,
    } for m, name in rows]}

