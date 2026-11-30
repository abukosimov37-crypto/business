"""Уведомления в приложении — этап 5."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app import push
from app.deps import DB, CurrentUser
from app.models import Notification, Permission, Role, RolePermission, User
from app.permissions import P

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


def managers(db: Session) -> list[User]:
    """Активные сотрудники, которые отвечают за склад (менеджеры и владелец)."""
    return list(db.scalars(
        select(User).join(Role).join(RolePermission).join(Permission)
        .where(Permission.code == str(P.SALE_CANCEL), User.is_active.is_(True)).distinct()
    ).all())


def notify(db: Session, users: list[User], kind: str, title: str, body: str = "",
           data: dict | None = None) -> None:
    ids = {u.id for u in users}
    for uid in ids:
        db.add(Notification(user_id=uid, kind=kind, title=title, body=body, data=data))
    # То же — push-сообщением на телефоны (уйдёт после commit)
    if ids:
        push.queue(db, ids, kind, title, body, data)


def notification_out(n: Notification) -> dict:
    return {"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "data": n.data,
            "created_at": n.created_at.isoformat(),
            "read_at": n.read_at.isoformat() if n.read_at else None}


@router.get("")
def list_notifications(db: DB, user: CurrentUser, unread: bool = False,
                       limit: Annotated[int, Query(ge=1, le=100)] = 50) -> dict:
    q = select(Notification).where(Notification.user_id == user.id)
    if unread:
        q = q.where(Notification.read_at.is_(None))
    rows = db.scalars(q.order_by(Notification.id.desc()).limit(limit)).all()
    count = db.scalar(select(func.count()).select_from(Notification).where(
        Notification.user_id == user.id, Notification.read_at.is_(None)))
    return {"unread": count, "items": [notification_out(n) for n in rows]}


@router.post("/{nid}/read", status_code=status.HTTP_204_NO_CONTENT)
def read_one(nid: int, db: DB, user: CurrentUser) -> None:
    n = db.get(Notification, nid)
    if n is None or n.user_id != user.id:
        raise HTTPException(404, detail={"code": "not_found"})
    n.read_at = n.read_at or datetime.now(UTC)
    db.commit()


@router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT)
def read_all(db: DB, user: CurrentUser) -> None:
    db.execute(update(Notification).where(Notification.user_id == user.id,
                                          Notification.read_at.is_(None))
               .values(read_at=datetime.now(UTC)))
    db.commit()
