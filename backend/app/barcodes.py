"""Штрихкоды: проверка и генерация собственных EAN-13.

Собственные коды берутся из диапазона 200–299 (GS1 отдаёт его под внутреннее
использование магазина), поэтому они не пересекаются с заводскими кодами.
"""

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import Variant

INTERNAL_PREFIX = "200"


def ean13_check_digit(first12: str) -> str:
    if len(first12) != 12 or not first12.isdigit():
        raise ValueError("нужно 12 цифр")
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(first12))
    return str((10 - total % 10) % 10)


def is_valid_ean13(code: str) -> bool:
    return len(code) == 13 and code.isdigit() and ean13_check_digit(code[:12]) == code[12]


def generate_barcode(db: Session) -> str:
    """Следующий свободный внутренний EAN-13."""
    while True:
        n = db.execute(text("SELECT nextval('generated_barcode_seq')")).scalar_one()
        body = f"{INTERNAL_PREFIX}{n:09d}"
        code = body + ean13_check_digit(body)
        # Код мог быть занят вручную введённым штрихкодом — тогда берём следующий
        if not db.scalar(select(Variant.id).where(Variant.barcode == code)):
            return code
