"""Каждое право и роль сервера должны иметь перевод в интерфейсе."""

from pathlib import Path

from app.permissions import ROLES, P

RU = Path(__file__).resolve().parents[2] / "frontend" / "src" / "i18n" / "ru.ts"


def test_frontend_has_translation_for_every_permission_and_role():
    text = RU.read_text(encoding="utf-8")
    missing = [f"perm.{p}" for p in P if f"'perm.{p}'" not in text]
    missing += [f"role.{r}" for r in ROLES if f"'role.{r}'" not in text]
    assert not missing, f"нет перевода: {missing}"
