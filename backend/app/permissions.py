"""Справочник прав и ролей (раздел 3 ТЗ).

Права проверяются на сервере на каждом запросе. Интерфейс лишь прячет то,
на что у пользователя нет прав.
"""

from enum import StrEnum


class P(StrEnum):
    # продавец
    SCAN = "scan"  # сканер / поиск товара по штрихкоду
    PRODUCT_VIEW = "product.view"  # просмотр товаров и остатков
    SALE_CREATE = "sale.create"  # продажа
    # менеджер
    COST_VIEW = "cost.view"  # видеть себестоимость и прибыль
    PRODUCT_EDIT = "product.edit"  # добавление/изменение товаров
    PRICE_EDIT = "price.edit"  # смена цен
    SALE_PRICE_OVERRIDE = "sale.price_override"  # изменить цену в момент продажи
    SALE_CANCEL = "sale.cancel"  # отмена продажи
    PURCHASE_CREATE = "purchase.create"  # приход товара
    STOCK_ADJUST = "stock.adjust"  # ручная корректировка остатка
    ORDER_MANAGE = "order.manage"  # заказы с сайта
    REPORT_SALES = "report.sales"  # отчёты по продажам
    SALE_CREDIT = "sale.credit"  # продажа в долг / рассрочку
    DEBT_MANAGE = "debt.manage"  # приём платежей по долгам
    # бухгалтер
    REPORT_FINANCE = "report.finance"  # прибыль, финансовые отчёты
    EXPENSE_MANAGE = "expense.manage"  # расходы
    DEBT_VIEW = "debt.view"  # долги
    EXPORT = "export"  # выгрузка в Excel/PDF
    # владелец
    USER_MANAGE = "user.manage"  # управление пользователями
    AUDIT_VIEW = "audit.view"  # журнал действий


PERMISSION_DESCRIPTIONS: dict[P, str] = {
    P.SCAN: "Сканер штрихкодов",
    P.PRODUCT_VIEW: "Просмотр товаров и остатков",
    P.SALE_CREATE: "Продажа",
    P.COST_VIEW: "Видеть себестоимость и прибыль",
    P.PRODUCT_EDIT: "Добавление и изменение товаров",
    P.PRICE_EDIT: "Смена цен",
    P.SALE_PRICE_OVERRIDE: "Изменение цены при продаже",
    P.SALE_CANCEL: "Отмена продажи",
    P.PURCHASE_CREATE: "Приход товара",
    P.STOCK_ADJUST: "Ручная корректировка остатка",
    P.ORDER_MANAGE: "Заказы с сайта",
    P.REPORT_SALES: "Отчёты по продажам",
    P.SALE_CREDIT: "Продажа в долг и рассрочку",
    P.DEBT_MANAGE: "Приём платежей по долгам",
    P.REPORT_FINANCE: "Финансовые отчёты и прибыль",
    P.EXPENSE_MANAGE: "Расходы",
    P.DEBT_VIEW: "Долги",
    P.EXPORT: "Выгрузка в Excel и PDF",
    P.USER_MANAGE: "Управление пользователями",
    P.AUDIT_VIEW: "Журнал действий",
}

_SELLER = {P.SCAN, P.PRODUCT_VIEW, P.SALE_CREATE}

_MANAGER = _SELLER | {
    P.COST_VIEW,
    P.PRODUCT_EDIT,
    P.PRICE_EDIT,
    P.SALE_PRICE_OVERRIDE,
    P.SALE_CANCEL,
    P.PURCHASE_CREATE,
    P.STOCK_ADJUST,
    P.ORDER_MANAGE,
    P.REPORT_SALES,
    P.SALE_CREDIT,
    P.DEBT_VIEW,
    P.DEBT_MANAGE,
}

# Бухгалтер: отчёты, прибыль, расходы, долги, выгрузка. Не меняет товары и цены.
# Может смотреть товары в сканере (видит себестоимость), но не продаёт.
_ACCOUNTANT = {
    P.SCAN,
    P.PRODUCT_VIEW,
    P.COST_VIEW,
    P.REPORT_SALES,
    P.REPORT_FINANCE,
    P.EXPENSE_MANAGE,
    P.DEBT_VIEW,
    P.DEBT_MANAGE,
    P.EXPORT,
}

ROLES: dict[str, tuple[str, set[P]]] = {
    "seller": ("Продавец", _SELLER),
    "manager": ("Менеджер", _MANAGER),
    "accountant": ("Бухгалтер", _ACCOUNTANT),
    "owner": ("Владелец", set(P)),
}
