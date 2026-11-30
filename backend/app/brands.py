"""Популярные бренды и категории обуви — подсказки в форме товара.

Написание бренда выравнивается: «nike», «NIKE » → «Nike», чтобы на витрине
один бренд не распадался на несколько в фильтре.
"""

POPULAR_BRANDS = [
    # спорт
    "Nike", "Jordan", "Adidas", "New Balance", "Puma", "Reebok", "Asics", "Converse",
    "Vans", "Skechers", "Fila", "Under Armour", "Saucony", "Mizuno", "Brooks", "Hoka",
    "On", "Salomon", "Diadora", "Kappa", "Lotto", "Umbro", "Champion", "Ellesse",
    "Le Coq Sportif", "Karhu", "Veja",
    # популярные в Азии
    "Li-Ning", "Anta", "Xtep", "Peak", "361°",
    # туризм и зима
    "Columbia", "The North Face", "Timberland", "Merrell", "Keen", "UGG",
    # классика и повседневная
    "Dr. Martens", "Clarks", "Ecco", "Geox", "Camper", "Crocs", "Birkenstock",
    "Lacoste", "Tommy Hilfiger", "Calvin Klein", "Hugo Boss", "Guess", "Michael Kors",
    "Steve Madden",
]

POPULAR_CATEGORIES = [
    "Кроссовки", "Кеды", "Ботинки", "Туфли", "Лоферы", "Мокасины", "Слипоны", "Сандалии",
    "Босоножки", "Шлёпанцы", "Сапоги", "Угги", "Балетки",
]


def _key(s: str) -> str:
    return "".join(ch for ch in s.casefold() if ch.isalnum())


_CANON = {_key(b): b for b in POPULAR_BRANDS}
_CANON.update({"newbalance": "New Balance", "nb": "New Balance", "airjordan": "Jordan",
               "drmartens": "Dr. Martens", "drmarten": "Dr. Martens", "lining": "Li-Ning",
               "underarmor": "Under Armour", "thenorthface": "The North Face",
               "tnf": "The North Face", "hokaoneone": "Hoka", "oncloud": "On"})


def canonical_brand(name: str, known: list[str] | None = None) -> str:
    """Популярный бренд — в фирменном написании; иначе — как уже записано в базе."""
    name = " ".join(name.split())
    if not name:
        return name
    k = _key(name)
    if k in _CANON:
        return _CANON[k]
    for b in known or []:
        if _key(b) == k:
            return b
    return name


def merge(existing: list[str], popular: list[str]) -> list[str]:
    seen = {_key(x) for x in existing}
    out = list(existing) + [p for p in popular if _key(p) not in seen]
    return sorted(out, key=str.casefold)
