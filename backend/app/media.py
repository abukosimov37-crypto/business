"""Обработка фото товаров: проверка, поворот по EXIF, удаление метаданных,
уменьшение и сохранение в WebP. В БД хранится только ссылка на файл."""

import io
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import get_settings

MAX_UPLOAD_BYTES = 15 * 1024 * 1024
FULL_SIZE = 1600
THUMB_SIZE = 400
# Защита от «бомб» — картинок с огромным разрешением
Image.MAX_IMAGE_PIXELS = 60_000_000


class BadImage(Exception):
    pass


def _media_root() -> Path:
    root = Path(get_settings().media_dir) / "products"
    root.mkdir(parents=True, exist_ok=True)
    return root


def save_product_photo(data: bytes) -> tuple[str, str]:
    """Возвращает (url большого фото, url превью)."""
    if len(data) > MAX_UPLOAD_BYTES:
        raise BadImage("too_large")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        img = Image.open(io.BytesIO(data))
        if img.format not in {"JPEG", "PNG", "WEBP"}:
            raise BadImage("unsupported_image")
        img = ImageOps.exif_transpose(img)
        img = img.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
        raise BadImage("unsupported_image") from e

    name = uuid.uuid4().hex
    root = _media_root()
    full = img.copy()
    full.thumbnail((FULL_SIZE, FULL_SIZE), Image.Resampling.LANCZOS)
    # Без exif=…: метаданные (в т.ч. GPS с телефона) не сохраняются
    full.save(root / f"{name}.webp", "WEBP", quality=82, method=6)
    thumb = img.copy()
    thumb.thumbnail((THUMB_SIZE, THUMB_SIZE), Image.Resampling.LANCZOS)
    thumb.save(root / f"{name}_t.webp", "WEBP", quality=78, method=6)
    return f"/media/products/{name}.webp", f"/media/products/{name}_t.webp"


def delete_media(*urls: str) -> None:
    root = Path(get_settings().media_dir)
    for url in urls:
        if not url.startswith("/media/products/"):
            continue
        path = (root / url.removeprefix("/media/")).resolve()
        if root.resolve() in path.parents:
            path.unlink(missing_ok=True)
