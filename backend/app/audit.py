from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from app.models import AuditLog


def client_ip(request: Request | None) -> str | None:
    if request is None:
        return None
    # За прокси реальный адрес подставляет uvicorn (--proxy-headers) только для
    # доверенного прокси; сам заголовок X-Forwarded-For здесь не читаем — его можно подделать.
    return request.client.host if request.client else None


def audit(
    db: Session,
    *,
    user_id: int | None,
    action: str,
    entity: str,
    entity_id: Any = None,
    old: dict | None = None,
    new: dict | None = None,
    request: Request | None = None,
) -> None:
    """Пишет запись в audit_log. Коммит делает вызывающий код (в той же транзакции)."""
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            entity=entity,
            entity_id=None if entity_id is None else str(entity_id),
            old_values=old,
            new_values=new,
            ip=client_ip(request),
        )
    )
