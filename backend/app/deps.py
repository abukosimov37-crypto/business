from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User
from app.permissions import P
from app.security import decode_access_token

_bearer = HTTPBearer(auto_error=False)

DB = Annotated[Session, Depends(get_db)]


def _unauthorized(code: str = "not_authenticated") -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        detail={"code": code},
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    db: DB,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    if creds is None:
        raise _unauthorized()
    payload = decode_access_token(creds.credentials)
    if payload is None:
        raise _unauthorized("invalid_token")
    user = db.get(User, int(payload["sub"]))
    # Пользователь читается из БД на каждом запросе: блокировка и смена роли
    # действуют сразу, а не после истечения токена.
    if user is None or not user.is_active or user.token_version != payload.get("ver"):
        raise _unauthorized("invalid_token")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require(*perms: P) -> Callable[[User], User]:
    """Зависимость FastAPI: пользователь должен иметь все перечисленные права."""

    def checker(user: CurrentUser) -> User:
        missing = [p for p in perms if p not in user.permission_codes]
        if missing:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail={"code": "forbidden", "missing": [str(p) for p in missing]},
            )
        return user

    return checker
