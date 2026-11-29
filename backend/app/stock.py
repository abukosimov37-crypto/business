"""Единственная точка изменения остатка (бизнес-правила 1, 2, 8 ТЗ).

Любое движение — продажа, отмена, приход, ручная корректировка — проходит здесь:
* строка размера блокируется (SELECT … FOR UPDATE), поэтому две одновременные
  продажи последней пары не уйдут в минус;
* остаток проверяется до записи (и ещё раз ограничением CHECK в БД);
* каждое движение пишется в stock_movements и в audit_log.
"""

from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import audit
from app.models import StockMovement, StockMovementKind, User, Variant


class InsufficientStock(HTTPException):
    def __init__(self, variant: Variant, requested: int):
        super().__init__(
            409,
            detail={
                "code": "insufficient_stock",
                "variant_id": variant.id,
                "size": variant.size,
                "available": variant.stock,
                "requested": requested,
            },
        )


def lock_variants(db: Session, ids: list[int]) -> dict[int, Variant]:
    """Блокирует строки в порядке id — одинаковый порядок исключает взаимоблокировки."""
    # Сначала сохраняем несохранённые изменения этой транзакции, иначе refresh ниже их затрёт
    db.flush()
    rows = db.scalars(
        select(Variant).where(Variant.id.in_(sorted(set(ids)))).order_by(Variant.id)
        .with_for_update()
    ).all()
    found = {v.id: v for v in rows}
    missing = set(ids) - found.keys()
    if missing:
        raise HTTPException(404, detail={"code": "variant_not_found", "ids": sorted(missing)})
    # Данные могли устареть в сессии — перечитываем после блокировки
    for v in rows:
        db.refresh(v)
    return found


def change_stock(
    db: Session,
    variant: Variant,
    delta: int,
    kind: StockMovementKind,
    user: User | None,
    *,
    reason: str = "",
    sale_id: int | None = None,
    purchase_id: int | None = None,
    request: Request | None = None,
) -> StockMovement:
    """Меняет остаток уже заблокированного размера (см. lock_variants)."""
    if delta == 0:
        raise ValueError("delta = 0")
    if variant.stock + delta < 0:
        raise InsufficientStock(variant, -delta)
    old = variant.stock
    variant.stock = old + delta
    mv = StockMovement(
        variant_id=variant.id,
        delta=delta,
        stock_after=variant.stock,
        kind=kind,
        reason=reason,
        user_id=user.id if user else None,
        sale_id=sale_id,
        purchase_id=purchase_id,
    )
    db.add(mv)
    audit(db, user_id=user.id if user else None, action="stock_change", entity="variant",
          entity_id=variant.id, old={"stock": old},
          new={"stock": variant.stock, "kind": kind.value, "reason": reason,
               "sale_id": sale_id, "purchase_id": purchase_id},
          request=request)
    return mv
