from typing import Literal

from pydantic import BaseModel, Field, field_validator

# Цифры, латиница, дефис: EAN/UPC/Code128 со склада
BARCODE_PATTERN = r"^[0-9A-Za-z\-]{4,64}$"
# Деньги — целые дирамы. Потолок защищает от опечаток (10 млн сомони)
MAX_MONEY = 1_000_000_000


def _clean(v: str | None) -> str | None:
    return None if v is None else " ".join(v.split())


class VariantIn(BaseModel):
    size: str = Field(min_length=1, max_length=16)
    barcode: str | None = Field(default=None, pattern=BARCODE_PATTERN)  # пусто → сгенерировать
    price_minor: int = Field(ge=0, le=MAX_MONEY)
    cost_minor: int = Field(default=0, ge=0, le=MAX_MONEY)
    stock: int = Field(default=0, ge=0, le=100_000)

    @field_validator("size")
    @classmethod
    def clean_size(cls, v: str | None) -> str | None:
        return _clean(v)


Audience = Literal["", "men", "women", "kids", "unisex"]
# Цвета товара (названия — в переводах интерфейса shop.color.*)
Color = Literal["", "white", "black", "grey", "beige", "brown", "blue", "lightblue", "green",
                "red", "pink", "yellow", "orange", "purple", "multi"]


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    brand: str = Field(default="", max_length=128)
    category: str = Field(default="", max_length=128)
    audience: Audience = ""
    color: Color = ""
    featured: bool = False
    description: str = Field(default="", max_length=5000)
    variants: list[VariantIn] = Field(default_factory=list, max_length=60)

    @field_validator("name", "brand", "category")
    @classmethod
    def clean(cls, v: str) -> str:
        v = _clean(v) or ""
        return v

    @field_validator("name")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v:
            raise ValueError("empty")
        return v


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    brand: str | None = Field(default=None, max_length=128)
    category: str | None = Field(default=None, max_length=128)
    audience: Audience | None = None
    color: Color | None = None
    featured: bool | None = None
    description: str | None = Field(default=None, max_length=5000)
    archived: bool | None = None
    is_published: bool | None = None

    @field_validator("name", "brand", "category")
    @classmethod
    def clean(cls, v: str | None) -> str | None:
        return _clean(v)


class VariantUpdate(BaseModel):
    size: str | None = Field(default=None, min_length=1, max_length=16)
    barcode: str | None = Field(default=None, pattern=BARCODE_PATTERN)
    price_minor: int | None = Field(default=None, ge=0, le=MAX_MONEY)
    cost_minor: int | None = Field(default=None, ge=0, le=MAX_MONEY)

    @field_validator("size")
    @classmethod
    def clean_size(cls, v: str | None) -> str | None:
        return _clean(v)


class PhotoOrder(BaseModel):
    ids: list[int] = Field(max_length=50)
