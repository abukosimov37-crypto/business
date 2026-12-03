"""Подписка телефона сотрудника на push-уведомления."""

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select

from app import push
from app.config import get_settings
from app.deps import DB, CurrentUser
from app.models import PushSubscription

router = APIRouter(prefix="/api/push", tags=["push"])

MAX_PER_USER = 10


class Keys(BaseModel):
    p256dh: str = Field(min_length=20, max_length=255)
    auth: str = Field(min_length=8, max_length=64)


class SubscriptionIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)
    keys: Keys


class EndpointIn(BaseModel):
    endpoint: str = Field(min_length=10, max_length=2000)


@router.get("/key")
def vapid_key(db: DB, user: CurrentUser) -> dict:
    return {"key": push.public_key(db)}


@router.post("/subscribe", status_code=status.HTTP_204_NO_CONTENT)
def subscribe(data: SubscriptionIn, request: Request, db: DB, user: CurrentUser) -> None:
    if not push.allowed_endpoint(data.endpoint):
        raise HTTPException(422, detail={"code": "bad_push_endpoint"})
    sub = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == data.endpoint))
    if sub is None:
        sub = PushSubscription(endpoint=data.endpoint, user_id=user.id, p256dh="", auth="")
        db.add(sub)
    # Телефон мог перейти к другому сотруднику — подписка принадлежит тому, кто вошёл
    sub.user_id = user.id
    sub.p256dh, sub.auth = data.keys.p256dh, data.keys.auth
    sub.user_agent = (request.headers.get("user-agent") or "")[:255]
    db.flush()
    # Не больше MAX_PER_USER устройств на сотрудника: старые удаляем
    n = db.scalar(select(func.count()).select_from(PushSubscription)
                  .where(PushSubscription.user_id == user.id))
    if n > MAX_PER_USER:
        old = db.scalars(select(PushSubscription.id).where(PushSubscription.user_id == user.id)
                         .order_by(PushSubscription.id).limit(n - MAX_PER_USER)).all()
        db.execute(delete(PushSubscription).where(PushSubscription.id.in_(old)))
    db.commit()


@router.post("/unsubscribe", status_code=status.HTTP_204_NO_CONTENT)
def unsubscribe(data: EndpointIn, db: DB, user: CurrentUser) -> None:
    db.execute(delete(PushSubscription).where(PushSubscription.endpoint == data.endpoint,
                                              PushSubscription.user_id == user.id))
    db.commit()


@router.post("/test")
def test_push(db: DB, user: CurrentUser) -> dict:
    """Проверочное уведомление на все устройства текущего сотрудника (сразу, не в фоне)."""
    return push.send_to_users([user.id], {
        "title": f"{get_settings().brand}: уведомления работают",
        "body": "Так будут приходить новые заказы с сайта.",
        "url": "/notifications", "tag": "test"})
