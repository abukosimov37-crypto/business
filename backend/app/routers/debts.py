"""Оплата продаж, долги и рассрочка — этап 9.

* Продажа в магазине записывает оплату: наличные, карта или перевод.
* «В долг» (право sale.credit): покупатель (имя и телефон), предоплата
  и срок; остаток становится долгом. Платежи по долгу принимают менеджер,
  бухгалтер и владелец (право debt.manage); переплата не принимается.
* Отмена продажи отменяет и её долг (уже внесённые деньги остаются в истории —
  возврат покупателю оформляется вручную и виден в журнале).
"""

from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.audit import audit
from app.deps import DB, require
from app.models import (
    Customer,
    Debt,
    DebtStatus,
    Payment,
    PaymentMethod,
    Product,
    Sale,
    SaleItem,
    User,
    Variant,
)
from app.permissions import P
from app.product_schemas import MAX_MONEY

router = APIRouter(prefix="/api", tags=["debts"])


class PaymentIn(BaseModel):
    """Как оплачена продажа в магазине."""

    method: Literal["cash", "card", "transfer", "credit"] = "cash"
    # Только для «в долг»:
    prepaid_minor: int = Field(default=0, ge=0, le=MAX_MONEY)
    prepaid_method: Literal["cash", "card", "transfer"] = "cash"
    customer_name: str = Field(default="", max_length=128)
    customer_phone: str = Field(default="", max_length=32)
    due_date: date | None = None
    installments: int = Field(default=1, ge=1, le=24)
    comment: str = Field(default="", max_length=500)

    @field_validator("customer_name", "comment")
    @classmethod
    def clean(cls, v: str) -> str:
        return " ".join(v.split())


def apply_sale_payment(db: Session, sale: Sale, total: int, pay: PaymentIn | None, user: User,
                       request: Request | None) -> None:
    """Записывает оплату продажи (вызывается внутри транзакции продажи)."""
    from app.routers.shop import normalize_phone

    pay = pay or PaymentIn()
    if total <= 0:
        return
    if pay.method != "credit":
        db.add(Payment(sale_id=sale.id, method=PaymentMethod(pay.method), amount_minor=total,
                       created_by=user.id))
        return
    if P.SALE_CREDIT not in user.permission_codes:
        raise HTTPException(403, detail={"code": "forbidden", "missing": [str(P.SALE_CREDIT)]})
    phone = normalize_phone(pay.customer_phone)
    if len(pay.customer_name) < 2 or phone is None:
        raise HTTPException(422, detail={"code": "credit_customer_required"})
    if pay.prepaid_minor >= total:
        raise HTTPException(422, detail={"code": "credit_prepaid_too_big"})
    customer = db.scalar(select(Customer).where(Customer.phone == phone))
    if customer is None:
        customer = Customer(name=pay.customer_name, phone=phone)
        db.add(customer)
        db.flush()
    if pay.prepaid_minor:
        db.add(Payment(sale_id=sale.id, method=PaymentMethod(pay.prepaid_method),
                       amount_minor=pay.prepaid_minor, created_by=user.id))
    debt = Debt(customer_id=customer.id, sale_id=sale.id, amount_minor=total - pay.prepaid_minor,
                due_date=pay.due_date or (datetime.now(UTC).date() + timedelta(days=30)),
                installments=pay.installments, comment=pay.comment, created_by=user.id)
    db.add(debt)
    db.flush()
    audit(db, user_id=user.id, action="debt_create", entity="debt", entity_id=debt.id,
          new={"sale_id": sale.id, "amount_minor": debt.amount_minor, "customer": phone,
               "prepaid_minor": pay.prepaid_minor, "installments": pay.installments},
          request=request)


def cancel_sale_debts(db: Session, sale_id: int, user: User, request: Request | None) -> None:
    for d in db.scalars(select(Debt).where(Debt.sale_id == sale_id,
                                           Debt.status == DebtStatus.open)).all():
        d.status = DebtStatus.cancelled
        audit(db, user_id=user.id, action="debt_cancel", entity="debt", entity_id=d.id,
              old={"status": "open"}, new={"status": "cancelled", "sale_id": sale_id},
              request=request)


def record_order_payment(db: Session, sale_id: int, method: str, user: User) -> None:
    total = int(db.scalar(select(func.sum(SaleItem.price_minor * SaleItem.quantity))
                          .where(SaleItem.sale_id == sale_id)) or 0)
    already = int(db.scalar(select(func.coalesce(func.sum(Payment.amount_minor), 0))
                            .where(Payment.sale_id == sale_id)))
    if total - already > 0:
        db.add(Payment(sale_id=sale_id, method=PaymentMethod(method),
                       amount_minor=total - already, created_by=user.id))


# ------------------------------------------------------------------ долги

Viewer = Annotated[User, Depends(require(P.DEBT_VIEW))]
Manager = Annotated[User, Depends(require(P.DEBT_MANAGE))]


def debt_out(d: Debt) -> dict:
    paid = sum(p.amount_minor for p in d.payments)
    today = datetime.now(UTC).date()
    left = d.amount_minor - paid
    items = []
    if d.sale_id:
        sale = d.__dict__.get("_sale")
        if sale:
            items = [{"name": i.variant.product.name, "size": i.variant.size,
                      "quantity": i.quantity} for i in sale.items]
    return {
        "id": d.id, "sale_id": d.sale_id, "amount_minor": d.amount_minor, "paid_minor": paid,
        "left_minor": left, "due_date": d.due_date.isoformat() if d.due_date else None,
        "overdue": d.status == DebtStatus.open and d.due_date is not None and d.due_date < today,
        "installments": d.installments,
        "per_installment_minor": -(-d.amount_minor // d.installments),
        "status": d.status.value, "comment": d.comment, "created_at": d.created_at.isoformat(),
        "customer": ({"id": d.customer.id, "name": d.customer.name, "phone": d.customer.phone}
                     if d.customer else None),
        "payments": [{"id": p.id, "amount_minor": p.amount_minor, "method": p.method.value,
                      "paid_at": p.paid_at.isoformat()} for p in d.payments],
        "items": items,
    }


def _attach_sales(db: Session, debts: list[Debt]) -> None:
    ids = [d.sale_id for d in debts if d.sale_id]
    if not ids:
        return
    sales = {s.id: s for s in db.scalars(select(Sale).where(Sale.id.in_(ids)).options(
        selectinload(Sale.items).selectinload(SaleItem.variant).selectinload(Variant.product)
        .selectinload(Product.photos))).all()}
    for d in debts:
        d.__dict__["_sale"] = sales.get(d.sale_id)


@router.get("/debts")
def list_debts(db: DB, _: Viewer, status_: Annotated[
        DebtStatus | None, Query(alias="status")] = DebtStatus.open,
        q: Annotated[str | None, Query(max_length=64)] = None) -> dict:
    query = select(Debt).options(selectinload(Debt.customer), selectinload(Debt.payments))
    if status_:
        query = query.where(Debt.status == status_)
    if q:
        like = f"%{q.strip()}%"
        query = query.join(Customer, Customer.id == Debt.customer_id).where(
            (Customer.name.ilike(like)) | (Customer.phone.ilike(like)))
    rows = list(db.scalars(query.order_by(Debt.due_date.asc().nullslast(), Debt.id)).all())
    _attach_sales(db, rows)
    items = [debt_out(d) for d in rows]
    open_total = int(db.scalar(
        select(func.coalesce(func.sum(Debt.amount_minor), 0)).where(Debt.status == DebtStatus.open)
    ) - db.scalar(
        select(func.coalesce(func.sum(Payment.amount_minor), 0))
        .join(Debt, Debt.id == Payment.debt_id).where(Debt.status == DebtStatus.open)))
    return {"items": items, "open_total_minor": open_total,
            "overdue_count": sum(1 for i in items if i["overdue"])}


@router.get("/debts/{debt_id}")
def get_debt(debt_id: int, db: DB, _: Viewer) -> dict:
    d = db.scalar(select(Debt).where(Debt.id == debt_id).options(
        selectinload(Debt.customer), selectinload(Debt.payments)))
    if d is None:
        raise HTTPException(404, detail={"code": "not_found"})
    _attach_sales(db, [d])
    return debt_out(d)


class DebtPaymentIn(BaseModel):
    amount_minor: int = Field(gt=0, le=MAX_MONEY)
    method: Literal["cash", "card", "transfer"] = "cash"


@router.post("/debts/{debt_id}/payments", status_code=status.HTTP_201_CREATED)
def pay_debt(debt_id: int, data: DebtPaymentIn, request: Request, db: DB, user: Manager) -> dict:
    d = db.scalar(select(Debt).where(Debt.id == debt_id).with_for_update())
    if d is None:
        raise HTTPException(404, detail={"code": "not_found"})
    if d.status != DebtStatus.open:
        raise HTTPException(409, detail={"code": "debt_not_open"})
    # sum() по bigint в PostgreSQL — numeric: приводим к целым дирамам
    paid = int(db.scalar(select(func.coalesce(func.sum(Payment.amount_minor), 0))
                         .where(Payment.debt_id == d.id)))
    left = d.amount_minor - paid
    if data.amount_minor > left:
        raise HTTPException(409, detail={"code": "overpay", "left": left / 100})
    db.add(Payment(debt_id=d.id, method=PaymentMethod(data.method),
                   amount_minor=data.amount_minor, created_by=user.id))
    if data.amount_minor == left:
        d.status = DebtStatus.closed
    audit(db, user_id=user.id, action="debt_payment", entity="debt", entity_id=d.id,
          old={"left_minor": left},
          new={"amount_minor": data.amount_minor, "method": data.method,
               "left_minor": left - data.amount_minor}, request=request)
    db.commit()
    return get_debt(d.id, db, user)
