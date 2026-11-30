"""Поиск данных о товаре по штрихкоду в открытых базах в интернете.

Источники (бесплатные, без ключа):
  * UPCitemdb (trial: ~100 запросов в день с одного сервера);
  * Open Products Facts / Open Food Facts.
Обувь из Китая и Турции часто там отсутствует — тогда данные вводятся вручную.

Фото по ссылкам из найденных данных сервер скачивает сам (только эти ссылки,
только публичные адреса, без редиректов, с ограничением размера).
"""

import ipaddress
import json
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

TIMEOUT = 5
CACHE_TTL = 24 * 3600
CACHE_MAX = 500
MAX_IMAGES = 6
MAX_IMAGE_BYTES = 15 * 1024 * 1024
USER_AGENT = "ShopInventory/1.0"


@dataclass
class LookupResult:
    found: bool
    name: str = ""
    brand: str = ""
    category: str = ""
    description: str = ""
    images: list[str] = field(default_factory=list)
    source: str = ""

    def as_dict(self) -> dict:
        return {
            "found": self.found,
            "name": self.name,
            "brand": self.brand,
            "category": self.category,
            "description": self.description,
            "images": self.images,
            "source": self.source,
        }


_cache: dict[str, tuple[float, LookupResult]] = {}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _get(url: str, limit: int = 2 * 1024 * 1024) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    with _opener.open(req, timeout=TIMEOUT) as r:  # noqa: S310 — схема проверена вызывающим
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError("too_large")
    return data


def _clean(v: object, n: int) -> str:
    return " ".join(str(v or "").split())[:n]


def _http_images(urls: list) -> list[str]:
    out: list[str] = []
    for u in urls:
        if isinstance(u, str) and u.startswith(("https://", "http://")) and u not in out:
            out.append(u)
    return out[:MAX_IMAGES]


def _upcitemdb(code: str) -> LookupResult | None:
    url = "https://api.upcitemdb.com/prod/trial/lookup?" + urllib.parse.urlencode({"upc": code})
    data = json.loads(_get(url))
    items = data.get("items") or []
    if not items:
        return None
    it = items[0]
    category = _clean(it.get("category"), 200).split(">")[-1].strip()
    return LookupResult(
        found=True,
        name=_clean(it.get("title"), 200),
        brand=_clean(it.get("brand"), 64),
        category=_clean(category, 64),
        description=_clean(it.get("description"), 2000),
        images=_http_images(it.get("images") or []),
        source="upcitemdb",
    )


def _openfacts(code: str) -> LookupResult | None:
    for host in ("world.openproductsfacts.org", "world.openfoodfacts.org"):
        url = f"https://{host}/api/v2/product/{urllib.parse.quote(code)}.json"
        try:
            data = json.loads(_get(url))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                continue
            raise
        p = data.get("product") if data.get("status") == 1 else None
        if not p:
            continue
        name = p.get("product_name_ru") or p.get("product_name") or p.get("generic_name") or ""
        cats = _clean(p.get("categories"), 300).split(",")
        return LookupResult(
            found=True,
            name=_clean(name, 200),
            brand=_clean(_clean(p.get("brands"), 200).split(",")[0], 64),
            category=_clean(cats[-1] if cats and cats[-1] else "", 64),
            images=_http_images([p.get("image_url")]),
            source=host.split(".")[1],
        )
    return None


SOURCES = (_upcitemdb, _openfacts)


def lookup(code: str) -> LookupResult:
    code = code.strip()
    now = time.time()
    hit = _cache.get(code)
    if hit and now - hit[0] < CACHE_TTL:
        return hit[1]
    result = LookupResult(found=False)
    failed = False
    for source in SOURCES:
        try:
            r = source(code)
        except Exception:  # сеть, лимит, неожиданный ответ — пробуем следующий источник
            failed = True
            continue
        if r and (r.name or r.brand):
            result = r
            break
    # Ошибку сети не кэшируем — через минуту может заработать
    if result.found or not failed:
        if len(_cache) >= CACHE_MAX:
            _cache.pop(next(iter(_cache)))
        _cache[code] = (now, result)
    return result


def _public_host(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return False
    return bool(infos) and all(ipaddress.ip_address(i[4][0]).is_global for i in infos)


def download_image(url: str) -> bytes:
    """Скачивает фото по ссылке из результата поиска. Только http(s) и публичные адреса."""
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("bad_url")
    if not _public_host(parts.hostname):
        raise ValueError("bad_url")
    return _get(url, MAX_IMAGE_BYTES)
