from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select, update

from app.audit import audit
from app.deps import DB, require
from app.models import AuditLog, RefreshToken, Role, User
from app.permissions import PERMISSION_DESCRIPTIONS, P
from app.schemas import AuditOut, UserCreate, UserOut, UserUpdate
from app.security import hash_password

router = APIRouter(prefix="/api", tags=["users"])

UserManager = Annotated[User, Depends(require(P.USER_MANAGE))]


def _get_role(db: DB, code: str) -> Role:
    role = db.scalar(select(Role).where(Role.code == code))
    if role is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail={"code": "unknown_role"})
    return role


def _active_owner_count(db: DB) -> int:
    return db.scalar(
        select(func.count()).select_from(User).join(Role)
        .where(Role.code == "owner", User.is_active.is_(True))
    )


@router.get("/roles")
def list_roles(db: DB, _: UserManager) -> list[dict]:
    roles = db.scalars(select(Role).order_by(Role.id)).all()
    return [
        {
            "code": r.code,
            "name": r.name,
            "permissions": sorted(p.code for p in r.permissions),
        }
        for r in roles
    ]


@router.get("/permissions")
def list_permissions(_: UserManager) -> list[dict]:
    return [{"code": str(p), "description": d} for p, d in PERMISSION_DESCRIPTIONS.items()]


@router.get("/users", response_model=list[UserOut])
def list_users(db: DB, _: UserManager) -> list[User]:
    from app.seed import SITE_LOGIN

    return list(db.scalars(select(User).where(User.login != SITE_LOGIN).order_by(User.id)).all())


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(data: UserCreate, request: Request, db: DB, actor: UserManager) -> User:
    if db.scalar(select(User).where(User.login == data.login)):
        raise HTTPException(status.HTTP_409_CONFLICT, detail={"code": "login_taken"})
    role = _get_role(db, data.role)
    user = User(
        login=data.login,
        full_name=data.full_name,
        password_hash=hash_password(data.password),
        role=role,
    )
    db.add(user)
    db.flush()
    audit(db, user_id=actor.id, action="user_create", entity="user", entity_id=user.id,
          new={"login": user.login, "full_name": user.full_name, "role": role.code},
          request=request)
    db.commit()
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: int, data: UserUpdate, request: Request, db: DB, actor: UserManager
) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail={"code": "not_found"})

    old: dict = {}
    new: dict = {}
    revoke_sessions = False

    if data.full_name is not None and data.full_name.strip() != user.full_name:
        old["full_name"], new["full_name"] = user.full_name, data.full_name.strip()
        user.full_name = data.full_name.strip()

    if data.role is not None and data.role != user.role.code:
        role = _get_role(db, data.role)
        if user.role.code == "owner" and user.is_active and _active_owner_count(db) <= 1:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail={"code": "last_owner"})
        old["role"], new["role"] = user.role.code, role.code
        user.role = role
        revoke_sessions = True

    if data.is_active is not None and data.is_active != user.is_active:
        if not data.is_active:
            if user.id == actor.id:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST, detail={"code": "cannot_block_self"}
                )
            if user.role.code == "owner" and _active_owner_count(db) <= 1:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail={"code": "last_owner"})
            revoke_sessions = True
        old["is_active"], new["is_active"] = user.is_active, data.is_active
        user.is_active = data.is_active

    if data.password is not None:
        user.password_hash = hash_password(data.password)
        new["password"] = "changed"  # сам пароль в журнал не пишем
        revoke_sessions = True

    if revoke_sessions:
        user.token_version += 1
        db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )

    if new:
        audit(db, user_id=actor.id, action="user_update", entity="user", entity_id=user.id,
              old=old or None, new=new, request=request)
    db.commit()
    return user


@router.get("/audit")
def list_audit(
    db: DB,
    _: Annotated[User, Depends(require(P.AUDIT_VIEW))],
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    before_id: int | None = None,
    entity: str | None = None,
    action: str | None = None,
    user_id: int | None = None,
) -> list[dict]:
    """Журнал действий: кто, что, когда и какие значения изменил (новые сверху)."""
    q = (select(AuditLog, User.full_name).outerjoin(User, User.id == AuditLog.user_id)
         .order_by(AuditLog.id.desc()).limit(limit))
    if before_id:
        q = q.where(AuditLog.id < before_id)
    if entity:
        q = q.where(AuditLog.entity == entity)
    if action:
        q = q.where(AuditLog.action == action)
    if user_id:
        q = q.where(AuditLog.user_id == user_id)
    return [{**AuditOut.model_validate(a).model_dump(mode="json"), "user_name": name}
            for a, name in db.execute(q).all()]
