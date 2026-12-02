"""Схема базы данных (раздел 6 ТЗ).

Правила:
* Все денежные суммы — целые числа в минимальных единицах (дирамы, центы, фэни).
  Поля с суффиксом ``_minor``.
* Остаток не может быть отрицательным — это дополнительно проверяется в БД (CHECK).
* Продажи не удаляются, только меняют статус.
"""

from __future__ import annotations

import enum
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def _enum(e: type[enum.Enum], name: str) -> Enum:
    # Храним значения (а не имена) enum'ов как строки PostgreSQL ENUM
    return Enum(e, name=name, values_callable=lambda x: [m.value for m in x])


class Timestamped:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


# ---------------------------------------------------------------- перечисления


class SaleChannel(enum.StrEnum):
    store = "store"
    online = "online"


class SaleStatus(enum.StrEnum):
    completed = "completed"
    cancelled = "cancelled"


class OrderStatus(enum.StrEnum):
    new = "new"
    assembled = "assembled"
    delivered = "delivered"  # выдан или доставлен
    paid = "paid"
    cancelled = "cancelled"


class Currency(enum.StrEnum):
    TJS = "TJS"
    USD = "USD"
    CNY = "CNY"


class StockMovementKind(enum.StrEnum):
    purchase = "purchase"
    sale = "sale"
    cancel = "cancel"
    adjustment = "adjustment"
    initial = "initial"


class ExpenseCategory(enum.StrEnum):
    rent = "rent"
    salary = "salary"
    other = "other"


# ---------------------------------------------------------- пользователи/права


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(64))

    permissions: Mapped[list[Permission]] = relationship(
        secondary="role_permissions", lazy="selectin"
    )


class Permission(Base):
    __tablename__ = "permissions"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True)
    description: Mapped[str] = mapped_column(String(255), default="")


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id: Mapped[int] = mapped_column(
        ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True
    )
    permission_id: Mapped[int] = mapped_column(
        ForeignKey("permissions.id", ondelete="CASCADE"), primary_key=True
    )


class User(Timestamped, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    login: Mapped[str] = mapped_column(String(64), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    full_name: Mapped[str] = mapped_column(String(128))
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Увеличивается при смене пароля/роли/блокировке — все старые токены становятся недействительны
    token_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    role: Mapped[Role] = relationship(lazy="joined")

    @property
    def permission_codes(self) -> set[str]:
        return {p.code for p in self.role.permissions}


class RefreshToken(Timestamped, Base):
    __tablename__ = "refresh_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginAttempt(Timestamped, Base):
    __tablename__ = "login_attempts"

    id: Mapped[int] = mapped_column(primary_key=True)
    login: Mapped[str] = mapped_column(String(64), index=True)
    ip: Mapped[str] = mapped_column(String(64), index=True)
    success: Mapped[bool] = mapped_column(Boolean)


# ------------------------------------------------------------------- товары


class Product(Timestamped, Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    brand: Mapped[str] = mapped_column(String(128), default="", server_default="", index=True)
    category: Mapped[str] = mapped_column(String(128), default="", server_default="", index=True)
    # Для кого: men / women / kids / unisex / "" (не указано) — разделы витрины
    audience: Mapped[str] = mapped_column(String(16), default="", server_default="", index=True)
    # Цвет (код из COLORS в product_schemas) — для кружков цвета в баннере и на странице товара
    color: Mapped[str] = mapped_column(String(16), default="", server_default="")
    # Показывать в баннере-карусели на главной витрины
    featured: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    description: Mapped[str] = mapped_column(Text, default="", server_default="")
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # Товар не удаляется (на него ссылаются продажи) — только архивируется
    archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    photos: Mapped[list[ProductPhoto]] = relationship(
        back_populates="product", order_by="ProductPhoto.position", cascade="all, delete-orphan"
    )
    variants: Mapped[list[Variant]] = relationship(back_populates="product")


class ProductPhoto(Timestamped, Base):
    __tablename__ = "product_photos"

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    url: Mapped[str] = mapped_column(String(512))  # в БД только ссылка на файл
    thumb_url: Mapped[str] = mapped_column(String(512), default="", server_default="")
    position: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    product: Mapped[Product] = relationship(back_populates="photos")


class Variant(Timestamped, Base):
    __tablename__ = "variants"
    __table_args__ = (
        CheckConstraint("stock >= 0", name="variants_stock_non_negative"),
        CheckConstraint("price_minor >= 0", name="variants_price_non_negative"),
        CheckConstraint("cost_minor >= 0", name="variants_cost_non_negative"),
        UniqueConstraint("product_id", "size", name="variants_product_size_unique"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    barcode: Mapped[str] = mapped_column(String(64), unique=True)
    barcode_generated: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    size: Mapped[str] = mapped_column(String(16))
    price_minor: Mapped[int] = mapped_column(BigInteger)  # цена продажи, дирамы
    cost_minor: Mapped[int] = mapped_column(BigInteger, default=0)  # себестоимость, дирамы
    stock: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    product: Mapped[Product] = relationship(back_populates="variants")


# ------------------------------------------------------------------ приход


class Purchase(Timestamped, Base):
    __tablename__ = "purchases"

    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_date: Mapped[date] = mapped_column(Date, server_default=func.current_date())
    supplier: Mapped[str] = mapped_column(String(255), default="", server_default="")
    currency: Mapped[Currency] = mapped_column(_enum(Currency, "currency"))
    # курс: сколько сомони за 1 единицу валюты на день прихода
    exchange_rate: Mapped[Decimal] = mapped_column(Numeric(18, 6))
    # расходы на доставку — в валюте прихода, минимальные единицы
    delivery_cost_minor: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str] = mapped_column(Text, default="", server_default="")

    items: Mapped[list[PurchaseItem]] = relationship(back_populates="purchase")
    author: Mapped[User] = relationship(foreign_keys=[created_by])


class PurchaseItem(Base):
    __tablename__ = "purchase_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="purchase_items_qty_positive"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    purchase_id: Mapped[int] = mapped_column(ForeignKey("purchases.id"), index=True)
    variant_id: Mapped[int] = mapped_column(ForeignKey("variants.id"), index=True)
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price_minor: Mapped[int] = mapped_column(BigInteger)  # в валюте прихода

    purchase: Mapped[Purchase] = relationship(back_populates="items")
    variant: Mapped[Variant] = relationship()


# ------------------------------------------------------------------ продажи


class Sale(Base):
    __tablename__ = "sales"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Идентификатор, созданный на телефоне: повторная отправка не создаёт дубликат
    client_uuid: Mapped[uuid.UUID | None] = mapped_column(Uuid, unique=True)
    sold_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
    seller_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    channel: Mapped[SaleChannel] = mapped_column(_enum(SaleChannel, "sale_channel"))
    status: Mapped[SaleStatus] = mapped_column(
        _enum(SaleStatus, "sale_status"), default=SaleStatus.completed
    )
    note: Mapped[str] = mapped_column(Text, default="", server_default="")
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    cancel_reason: Mapped[str | None] = mapped_column(Text)

    items: Mapped[list[SaleItem]] = relationship(back_populates="sale")
    seller: Mapped[User] = relationship(foreign_keys=[seller_id])
    payments: Mapped[list[Payment]] = relationship(
        primaryjoin="and_(Payment.sale_id == Sale.id, Payment.debt_id.is_(None))",
        viewonly=True, order_by="Payment.id")
    debts: Mapped[list[Debt]] = relationship(viewonly=True)


class SaleItem(Base):
    __tablename__ = "sale_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="sale_items_qty_positive"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    sale_id: Mapped[int] = mapped_column(ForeignKey("sales.id"), index=True)
    variant_id: Mapped[int] = mapped_column(ForeignKey("variants.id"), index=True)
    quantity: Mapped[int] = mapped_column(Integer)
    price_minor: Mapped[int] = mapped_column(BigInteger)  # фактическая цена продажи за ед.
    cost_minor: Mapped[int] = mapped_column(BigInteger)  # себестоимость на момент продажи

    sale: Mapped[Sale] = relationship(back_populates="items")
    variant: Mapped[Variant] = relationship()


# ---------------------------------------------------------- заказы и клиенты


class Customer(Timestamped, Base):
    __tablename__ = "customers"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    phone: Mapped[str] = mapped_column(String(32), index=True)
    address: Mapped[str] = mapped_column(Text, default="", server_default="")


class Order(Timestamped, Base):
    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("customers.id"), index=True)
    # Копия данных на момент заказа
    customer_name: Mapped[str] = mapped_column(String(128))
    phone: Mapped[str] = mapped_column(String(32))
    address: Mapped[str] = mapped_column(Text)
    status: Mapped[OrderStatus] = mapped_column(
        _enum(OrderStatus, "order_status"), default=OrderStatus.new, index=True
    )
    sale_id: Mapped[int | None] = mapped_column(ForeignKey("sales.id"), unique=True)
    comment: Mapped[str] = mapped_column(Text, default="", server_default="")
    # Защита от двойной отправки формы и ограничение заказов с одного адреса
    client_token: Mapped[uuid.UUID | None] = mapped_column(Uuid, unique=True)
    ip: Mapped[str | None] = mapped_column(String(64), index=True)
    # Согласие покупателя на обработку персональных данных (Закон РТ № 1537, ст. 8–11):
    # когда дано и по какой редакции политики — доказательство для ст. 24–25
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consent_version: Mapped[str | None] = mapped_column(String(16))
    # Точка доставки, которую покупатель отметил на карте (необязательно)
    lat: Mapped[float | None] = mapped_column(Float)
    lng: Mapped[float | None] = mapped_column(Float)
    # Как покупатель хочет платить: cod — при получении, alif — переводом в Alif Mobi сразу
    pay_method: Mapped[str] = mapped_column(String(8), default="cod", server_default="cod")
    # Покупатель нажал «Я оплатил» (перевод ещё проверяет менеджер)
    pay_claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Промокод и скидка по нему (цены в продаже уже со скидкой)
    promo_code: Mapped[str | None] = mapped_column(String(32))
    discount_minor: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    status_changed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    sale: Mapped[Sale | None] = relationship()


# ------------------------------------------------------------- бухгалтерия


class Expense(Timestamped, Base):
    __tablename__ = "expenses"
    __table_args__ = (CheckConstraint("amount_minor > 0", name="expenses_amount_positive"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    expense_date: Mapped[date] = mapped_column(Date, index=True)
    category: Mapped[ExpenseCategory] = mapped_column(_enum(ExpenseCategory, "expense_category"))
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    comment: Mapped[str] = mapped_column(Text, default="", server_default="")
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))


class PaymentMethod(enum.StrEnum):
    cash = "cash"
    card = "card"
    transfer = "transfer"


class DebtStatus(enum.StrEnum):
    open = "open"
    closed = "closed"
    cancelled = "cancelled"


class Debt(Timestamped, Base):
    """Долг покупателя / рассрочка. Остаток долга = сумма − платежи по нему."""

    __tablename__ = "debts"
    __table_args__ = (CheckConstraint("amount_minor > 0", name="debts_amount_positive"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("customers.id"), index=True)
    sale_id: Mapped[int | None] = mapped_column(ForeignKey("sales.id"), index=True)
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    due_date: Mapped[date | None] = mapped_column(Date)
    installments: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    status: Mapped[DebtStatus] = mapped_column(
        _enum(DebtStatus, "debt_status"), default=DebtStatus.open, index=True)
    comment: Mapped[str] = mapped_column(Text, default="", server_default="")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))

    customer: Mapped[Customer | None] = relationship()
    payments: Mapped[list[Payment]] = relationship(
        back_populates="debt", order_by="Payment.id")


class Payment(Timestamped, Base):
    """Поступление денег: при продаже, по заказу с сайта или в счёт долга."""

    __tablename__ = "payments"
    __table_args__ = (CheckConstraint("amount_minor > 0", name="payments_amount_positive"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    sale_id: Mapped[int | None] = mapped_column(ForeignKey("sales.id"), index=True)
    debt_id: Mapped[int | None] = mapped_column(ForeignKey("debts.id"), index=True)
    method: Mapped[PaymentMethod] = mapped_column(_enum(PaymentMethod, "payment_method"))
    amount_minor: Mapped[int] = mapped_column(BigInteger)
    paid_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))

    debt: Mapped[Debt | None] = relationship(back_populates="payments")


# ------------------------------------------------------------- журналы


class StockMovement(Timestamped, Base):
    __tablename__ = "stock_movements"
    __table_args__ = (CheckConstraint("delta <> 0", name="stock_movements_delta_nonzero"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    variant_id: Mapped[int] = mapped_column(ForeignKey("variants.id"), index=True)
    delta: Mapped[int] = mapped_column(Integer)
    stock_after: Mapped[int] = mapped_column(Integer)
    kind: Mapped[StockMovementKind] = mapped_column(
        _enum(StockMovementKind, "stock_movement_kind")
    )
    reason: Mapped[str] = mapped_column(Text, default="", server_default="")
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    sale_id: Mapped[int | None] = mapped_column(ForeignKey("sales.id"))
    purchase_id: Mapped[int | None] = mapped_column(ForeignKey("purchases.id"))


class Notification(Timestamped, Base):
    """Уведомления в приложении (например, продажа без сети не прошла при синхронизации)."""

    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(255))
    body: Mapped[str] = mapped_column(Text, default="", server_default="")
    data: Mapped[dict | None] = mapped_column(JSONB)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PushSubscription(Timestamped, Base):
    """Подписка телефона/браузера сотрудника на push-уведомления (Web Push)."""

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(255))
    auth: Mapped[str] = mapped_column(String(64))
    user_agent: Mapped[str] = mapped_column(String(255), default="", server_default="")
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SiteVisit(Base):
    """Посетитель сайта за день (время Душанбе). Анонимно: случайный номер браузера,
    без IP и имени. Одна строка на посетителя в день, views — просмотры страниц."""

    __tablename__ = "site_visits"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    visitor: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True)
    views: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class AppSecret(Base):
    """Служебные ключи приложения, создаются автоматически (например, ключ VAPID для push)."""

    __tablename__ = "app_secrets"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True
    )
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)
    action: Mapped[str] = mapped_column(String(64), index=True)
    entity: Mapped[str] = mapped_column(String(64))
    entity_id: Mapped[str | None] = mapped_column(String(64))
    old_values: Mapped[dict | None] = mapped_column(JSONB)
    new_values: Mapped[dict | None] = mapped_column(JSONB)
    ip: Mapped[str | None] = mapped_column(String(64))


__all__ = [
    "AppSecret",
    "AuditLog",
    "Currency",
    "Customer",
    "Debt",
    "DebtStatus",
    "PaymentMethod",
    "Expense",
    "ExpenseCategory",
    "LoginAttempt",
    "Notification",
    "Order",
    "OrderStatus",
    "Payment",
    "Permission",
    "Product",
    "ProductPhoto",
    "Purchase",
    "PushSubscription",
    "PurchaseItem",
    "RefreshToken",
    "Role",
    "RolePermission",
    "Sale",
    "SaleChannel",
    "SaleItem",
    "SaleStatus",
    "SiteVisit",
    "StockMovement",
    "StockMovementKind",
    "User",
    "Variant",
]


class PromoCode(Base):
    """Промокод для сайта: скидка в процентах (percent) или суммой (amount_minor)."""

    __tablename__ = "promo_codes"
    __table_args__ = (
        CheckConstraint("(percent IS NULL) <> (amount_minor IS NULL)", name="promo_one_kind"),
        CheckConstraint("percent IS NULL OR (percent >= 1 AND percent <= 90)",
                        name="promo_percent_range"),
        CheckConstraint("amount_minor IS NULL OR amount_minor > 0", name="promo_amount_positive"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)  # всегда ЗАГЛАВНЫМИ
    percent: Mapped[int | None] = mapped_column(Integer)
    amount_minor: Mapped[int | None] = mapped_column(BigInteger)
    min_total_minor: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    expires_on: Mapped[date | None] = mapped_column(Date)  # последний день (Душанбе)
    max_uses: Mapped[int | None] = mapped_column(Integer)
    uses: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
