"""Начальные данные: роли, права и первый владелец.

    python -m app.seed                               # синхронизировать роли и права
    python -m app.seed create-user LOGIN "Имя" ROLE  # создать пользователя (пароль спросит)
"""

import getpass
import sys

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import audit
from app.db import SessionLocal
from app.models import Permission, Role, User
from app.permissions import PERMISSION_DESCRIPTIONS, ROLES
from app.security import hash_password


def sync_roles(db: Session) -> None:
    """Идемпотентно приводит роли и права в БД к справочнику в permissions.py."""
    perms: dict[str, Permission] = {
        p.code: p for p in db.scalars(select(Permission)).all()
    }
    for code, desc in PERMISSION_DESCRIPTIONS.items():
        if str(code) not in perms:
            perm = Permission(code=str(code), description=desc)
            db.add(perm)
            perms[str(code)] = perm
        else:
            perms[str(code)].description = desc

    for code, (name, role_perms) in ROLES.items():
        role = db.scalar(select(Role).where(Role.code == code))
        if role is None:
            role = Role(code=code, name=name)
            db.add(role)
        role.name = name
        old = sorted(p.code for p in role.permissions)
        new = sorted(str(p) for p in role_perms)
        if old != new:
            role.permissions = [perms[c] for c in new]
            db.flush()
            audit(db, user_id=None, action="role_permissions_sync", entity="role",
                  entity_id=code, old={"permissions": old}, new={"permissions": new})
    db.flush()
    site_user(db)
    db.commit()


SITE_LOGIN = "__site__"


def site_user(db: Session) -> User:
    """Служебный «продавец» для заказов с сайта. Войти под ним нельзя (заблокирован)."""
    import secrets

    u = db.scalar(select(User).where(User.login == SITE_LOGIN))
    if u is None:
        role = db.scalar(select(Role).where(Role.code == "seller"))
        u = User(login=SITE_LOGIN, full_name="Сайт", role=role, is_active=False,
                 password_hash=hash_password(secrets.token_urlsafe(32)))
        db.add(u)
        db.flush()
    return u


def create_user(db: Session, login: str, full_name: str, role_code: str, password: str) -> User:
    role = db.scalar(select(Role).where(Role.code == role_code))
    if role is None:
        raise SystemExit(f"Неизвестная роль: {role_code}. Есть: {', '.join(ROLES)}")
    if db.scalar(select(User).where(User.login == login.lower())):
        raise SystemExit(f"Логин {login} уже занят")
    user = User(login=login.lower(), full_name=full_name, role=role,
                password_hash=hash_password(password))
    db.add(user)
    db.flush()
    audit(db, user_id=None, action="user_create", entity="user", entity_id=user.id,
          new={"login": user.login, "full_name": full_name, "role": role_code, "via": "cli"})
    db.commit()
    return user


def main(argv: list[str]) -> None:
    with SessionLocal() as db:
        sync_roles(db)
        if len(argv) >= 1 and argv[0] == "create-user":
            if len(argv) != 4:
                raise SystemExit(__doc__)
            _, login, full_name, role = argv
            password = getpass.getpass("Пароль (мин. 8 символов): ")
            if len(password) < 8:
                raise SystemExit("Пароль слишком короткий")
            if getpass.getpass("Повторите пароль: ") != password:
                raise SystemExit("Пароли не совпадают")
            u = create_user(db, login, full_name, role, password)
            print(f"Создан пользователь {u.login} ({role})")
        else:
            print("Роли и права синхронизированы")


if __name__ == "__main__":
    main(sys.argv[1:])
