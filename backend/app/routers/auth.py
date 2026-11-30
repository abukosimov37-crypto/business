from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import func, select, update

from app.audit import audit, client_ip
from app.config import get_settings
from app.deps import DB, CurrentUser
from app.models import LoginAttempt, RefreshToken, User
from app.schemas import ChangePasswordIn, LoginIn, MeOut, RefreshIn, RoleOut, TokenOut
from app.security import (
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _issue_tokens(db: DB, user: User) -> TokenOut:
    access, expires_in = create_access_token(user.id, user.token_version)
    refresh, refresh_hash = new_refresh_token()
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=refresh_hash,
            expires_at=datetime.now(UTC) + timedelta(days=get_settings().refresh_token_days),
        )
    )
    return TokenOut(access_token=access, refresh_token=refresh, expires_in=expires_in)


def _too_many_attempts(db: DB, login: str, ip: str) -> bool:
    s = get_settings()
    since = datetime.now(UTC) - timedelta(minutes=s.login_window_minutes)
    # Считаем неудачи после последнего успешного входа по этому логину;
    # отдельно — по IP (защита от перебора разных логинов).
    last_ok = db.scalar(
        select(func.max(LoginAttempt.created_at)).where(
            LoginAttempt.login == login, LoginAttempt.success.is_(True)
        )
    )
    window_start = max(since, last_ok) if last_ok else since
    by_login = db.scalar(
        select(func.count()).where(
            LoginAttempt.login == login,
            LoginAttempt.success.is_(False),
            LoginAttempt.created_at > window_start,
        )
    )
    by_ip = db.scalar(
        select(func.count()).where(
            LoginAttempt.ip == ip,
            LoginAttempt.success.is_(False),
            LoginAttempt.created_at > since,
        )
    )
    return by_login >= s.login_max_failures or by_ip >= s.login_max_failures * 4


# Логины только латиницей. Кириллические буквы, неотличимые на экране от латинских
# (набраны русской/таджикской раскладкой), заменяем на латинские.
LOGIN_LOOKALIKES = str.maketrans("авеёкмнорстухі", "abeekmhopctyxi")


def normalize_login(value: str) -> str:
    return value.strip().lower().translate(LOGIN_LOOKALIKES)


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, request: Request, db: DB) -> TokenOut:
    login_name = normalize_login(data.login)
    ip = client_ip(request) or "unknown"

    if _too_many_attempts(db, login_name, ip):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "code": "too_many_attempts",
                "retry_minutes": get_settings().login_window_minutes,
            },
        )

    user = db.scalar(select(User).where(User.login == login_name))
    ok = verify_password(data.password, user.password_hash if user else None)
    if ok and user is not None and not user.is_active:
        ok = False

    db.add(LoginAttempt(login=login_name, ip=ip, success=ok))
    if not ok or user is None:
        db.commit()
        # Одинаковый ответ для «нет логина», «неверный пароль» и «заблокирован»
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail={"code": "invalid_credentials"})

    tokens = _issue_tokens(db, user)
    audit(db, user_id=user.id, action="login", entity="user", entity_id=user.id, request=request)
    db.commit()
    return tokens


@router.post("/refresh", response_model=TokenOut)
def refresh(data: RefreshIn, db: DB) -> TokenOut:
    now = datetime.now(UTC)
    # Атомарно отзываем токен (ротация): повторно использовать его нельзя
    row = db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(data.refresh_token),
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        .values(revoked_at=now)
        .returning(RefreshToken.user_id)
    ).first()
    if row is None:
        db.rollback()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail={"code": "invalid_token"})
    user = db.get(User, row.user_id)
    if user is None or not user.is_active:
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail={"code": "invalid_token"})
    tokens = _issue_tokens(db, user)
    db.commit()
    return tokens


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(data: RefreshIn, db: DB) -> None:
    db.execute(
        update(RefreshToken)
        .where(
            RefreshToken.token_hash == hash_refresh_token(data.refresh_token),
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
    )
    db.commit()


@router.get("/me", response_model=MeOut)
def me(user: CurrentUser) -> MeOut:
    return MeOut(
        id=user.id,
        login=user.login,
        full_name=user.full_name,
        role=RoleOut.model_validate(user.role),
        permissions=sorted(user.permission_codes),
    )


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(data: ChangePasswordIn, request: Request, user: CurrentUser, db: DB) -> None:
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail={"code": "wrong_password"})
    user.password_hash = hash_password(data.new_password)
    user.token_version += 1
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(UTC))
    )
    audit(db, user_id=user.id, action="password_change", entity="user", entity_id=user.id,
          request=request)
    db.commit()
