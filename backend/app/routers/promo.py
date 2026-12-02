"""Промокоды сайта.

Скидка зашивается в цены позиций продажи (как ручная смена цены у кассы),
поэтому отчёты, прибыль и сумма заказа считаются сами, без отдельных правил.
"""

import re
from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import audit
from app.deps import DB, require
from app.models import Product, PromoCode, User, Variant
from app.permissions import P
from app.product_schemas import MAX_MONEY

router = APIRouter(prefix="/api", tags=["promo"])
TZ = ZoneInfo("Asia/Dushanbe")
Editor = Annotated[User, Depends(require(P.PRICE_EDIT))]
CODE_RE = re.compile(r"^[A-Z0-9_-]{3,32}$")


def norm_code(v: str) -> str:
    return "".join(v.split()).upper()


def _reject(code: str, **extra) -> HTTPException:
    return HTTPException(422, detail={"code": code, **extra})


def find_promo(db: Session, raw: str, subtotal_minor: int, lock: bool = False) -> PromoCode:
    """Действующий промокод или ошибка 422 с понятной причиной."""
    q = select(PromoCode).where(PromoCode.code == norm_code(raw))
    promo = db.scalar(q.with_for_update() if lock else q)
    if promo is None or not promo.active:
        raise _reject("promo_invalid")
    if promo.expires_on and datetime.now(TZ).date() > promo.expires_on:
        raise _reject("promo_expired")
    if promo.max_uses is not None and promo.uses >= promo.max_uses:
        raise _reject("promo_used_up")
    if subtotal_minor < promo.min_total_minor:
        raise _reject("promo_min_total", min_total_minor=promo.min_total_minor)
    return promo


def discounted_prices(promo: PromoCode, lines: list[tuple[int, int, int]]) -> dict[int, int]:
    """lines = [(variant_id, quantity, price_minor)] → новая цена за единицу по variant_id.

    Процент — с каждой единицы. Сумма — делится между позициями пропорционально
    их стоимости (округление вниз: покупатель получает не больше обещанного)."""
    total = sum(q * p for _, q, p in lines)
    out: dict[int, int] = {}
    if promo.percent is not None:
        for vid, _, p in lines:
            out[vid] = p - p * promo.percent // 100
        return out
    off = min(promo.amount_minor or 0, total)
    for vid, q, p in lines:
        share = off * q * p // total if total else 0
        out[vid] = p - share // q
    return out


# ------------------------------------------------------------ покупатель


class CheckItem(BaseModel):
    variant_id: int
    quantity: int = Field(default=1, ge=1, le=10)


class CheckIn(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    items: list[CheckItem] = Field(min_length=1, max_length=20)


def site_lines(db: Session, items: list[CheckItem]) -> list[tuple[int, int, int]]:
    """Позиции корзины с ценами из базы (только опубликованные товары)."""
    qty: dict[int, int] = {}
    for it in items:
        qty[it.variant_id] = qty.get(it.variant_id, 0) + it.quantity
    rows = db.execute(select(Variant.id, Variant.price_minor).join(Product).where(
        Variant.id.in_(qty), Product.archived.is_(False),
        Product.is_published.is_(True))).all()
    if len(rows) != len(qty):
        raise HTTPException(404, detail={"code": "variant_not_found"})
    return [(vid, qty[vid], price) for vid, price in rows]


@router.post("/public/promo")
def check_promo(data: CheckIn, db: DB) -> dict:
    """Проверка промокода в корзине: сколько будет скидка (заказ ещё не создан)."""
    lines = site_lines(db, data.items)
    subtotal = sum(q * p for _, q, p in lines)
    promo = find_promo(db, data.code, subtotal)
    prices = discounted_prices(promo, lines)
    total = sum(q * prices[vid] for vid, q, _ in lines)
    return {"code": promo.code, "percent": promo.percent, "amount_minor": promo.amount_minor,
            "subtotal_minor": subtotal, "discount_minor": subtotal - total, "total_minor": total}


# ------------------------------------------------------------ управление


class PromoIn(BaseModel):
    code: str
    percent: int | None = Field(default=None, ge=1, le=90)
    amount_minor: int | None = Field(default=None, gt=0, le=MAX_MONEY)
    min_total_minor: int = Field(default=0, ge=0, le=MAX_MONEY)
    expires_on: date | None = None
    max_uses: int | None = Field(default=None, ge=1, le=1_000_000)

    @field_validator("code")
    @classmethod
    def check_code(cls, v: str) -> str:
        v = norm_code(v)
        if not CODE_RE.match(v):
            raise ValueError("code")
        return v

    @model_validator(mode="after")
    def one_kind(self) -> "PromoIn":
        if (self.percent is None) == (self.amount_minor is None):
            raise ValueError("percent_or_amount")
        return self


class PromoPatch(BaseModel):
    active: bool


def promo_out(p: PromoCode) -> dict:
    return {"id": p.id, "code": p.code, "percent": p.percent, "amount_minor": p.amount_minor,
            "min_total_minor": p.min_total_minor,
            "expires_on": p.expires_on.isoformat() if p.expires_on else None,
            "max_uses": p.max_uses, "uses": p.uses, "active": p.active,
            "created_at": p.created_at.isoformat()}


@router.get("/promos")
def list_promos(db: DB, user: Editor) -> dict:
    rows = db.scalars(select(PromoCode).order_by(PromoCode.id.desc())).all()
    return {"items": [promo_out(p) for p in rows]}


@router.post("/promos", status_code=status.HTTP_201_CREATED)
def create_promo(data: PromoIn, request: Request, db: DB, user: Editor) -> dict:
    p = PromoCode(code=data.code, percent=data.percent, amount_minor=data.amount_minor,
                  min_total_minor=data.min_total_minor, expires_on=data.expires_on,
                  max_uses=data.max_uses, created_by=user.id)
    db.add(p)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, detail={"code": "promo_exists"}) from None
    audit(db, user_id=user.id, action="promo_create", entity="promo", entity_id=p.id,
          new=data.model_dump(mode="json"), request=request)
    db.commit()
    return promo_out(p)


@router.patch("/promos/{promo_id}")
def patch_promo(promo_id: int, data: PromoPatch, request: Request, db: DB,
                user: Editor) -> dict:
    p = db.get(PromoCode, promo_id)
    if p is None:
        raise HTTPException(404, detail={"code": "not_found"})
    old = p.active
    p.active = data.active
    audit(db, user_id=user.id, action="promo_update", entity="promo", entity_id=p.id,
          old={"active": old}, new={"active": data.active}, request=request)
    db.commit()
    return promo_out(p)
