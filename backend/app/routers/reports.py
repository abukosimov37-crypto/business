"""Отчёты, расходы, выгрузка в Excel и PDF — этап 6.

Права:
* report.sales  — выручка, количество, каналы, продавцы, топ товаров;
* cost.view     — валовая прибыль (выручка − себестоимость на момент продажи);
* report.finance — расходы и чистая прибыль;
* expense.manage — ведение расходов; export — выгрузка файлов.
Считаются только проведённые (не отменённые) продажи; дни — по времени Душанбе.
"""

import io
from datetime import date
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.audit import audit
from app.deps import DB, require
from app.models import (
    Expense,
    ExpenseCategory,
    Product,
    Sale,
    SaleItem,
    SaleStatus,
    User,
    Variant,
)
from app.permissions import P
from app.product_schemas import MAX_MONEY
from app.routers.sales import TZ, day_bounds

router = APIRouter(prefix="/api", tags=["reports"])

Reporter = Annotated[User, Depends(require(P.REPORT_SALES))]
Accountant = Annotated[User, Depends(require(P.EXPENSE_MANAGE))]
Exporter = Annotated[User, Depends(require(P.EXPORT))]

Group = Literal["day", "week", "month"]
CATEGORY_RU = {"rent": "Аренда", "salary": "Зарплата", "other": "Прочее"}


def _range(date_from: date | None, date_to: date | None) -> tuple[date, date]:
    from datetime import datetime

    today = datetime.now(TZ).date()
    d_from = date_from or today
    d_to = date_to or d_from
    if d_to < d_from:
        d_from, d_to = d_to, d_from
    if (d_to - d_from).days > 3 * 366:
        raise HTTPException(400, detail={"code": "range_too_long"})
    return d_from, d_to


def build_report(db: DB, user: User, d_from: date, d_to: date, group: Group) -> dict:
    perms = user.permission_codes
    show_cost = P.COST_VIEW in perms
    show_finance = P.REPORT_FINANCE in perms
    start, end = day_bounds(d_from, d_to)
    local = func.timezone(str(TZ), Sale.sold_at)
    revenue = func.sum(SaleItem.price_minor * SaleItem.quantity)
    cost = func.sum(SaleItem.cost_minor * SaleItem.quantity)
    qty = func.sum(SaleItem.quantity)
    base = (select().select_from(Sale).join(SaleItem, SaleItem.sale_id == Sale.id)
            .where(Sale.status == SaleStatus.completed, Sale.sold_at >= start,
                   Sale.sold_at < end))

    def row(r) -> dict:
        d = {"revenue_minor": int(r.revenue or 0), "items": int(r.qty or 0),
             "sales": int(r.sales or 0)}
        if show_cost:
            d["profit_minor"] = int((r.revenue or 0) - (r.cost or 0))
        return d

    sales_count = func.count(func.distinct(Sale.id))
    total = db.execute(base.add_columns(revenue.label("revenue"), cost.label("cost"),
                                        qty.label("qty"), sales_count.label("sales"))).one()
    period = func.date_trunc(group, local)
    by_period = db.execute(base.add_columns(
        period.label("p"), revenue.label("revenue"), cost.label("cost"), qty.label("qty"),
        sales_count.label("sales")).group_by(period).order_by(period)).all()
    by_channel = db.execute(base.add_columns(
        Sale.channel.label("channel"), revenue.label("revenue"), cost.label("cost"),
        qty.label("qty"), sales_count.label("sales")).group_by(Sale.channel)).all()
    by_seller = db.execute(base.join(User, User.id == Sale.seller_id).add_columns(
        User.id.label("uid"), User.full_name.label("name"), revenue.label("revenue"),
        cost.label("cost"), qty.label("qty"), sales_count.label("sales"))
        .group_by(User.id, User.full_name).order_by(revenue.desc())).all()
    top = db.execute(base.join(Variant, Variant.id == SaleItem.variant_id)
                     .join(Product, Product.id == Variant.product_id).add_columns(
        Product.id.label("pid"), Product.name.label("name"), revenue.label("revenue"),
        cost.label("cost"), qty.label("qty"), sales_count.label("sales"))
        .group_by(Product.id, Product.name).order_by(qty.desc(), revenue.desc())
        .limit(10)).all()

    t = row(total)
    out: dict = {
        "date_from": d_from.isoformat(), "date_to": d_to.isoformat(), "group": group,
        "total": {**t, "avg_check_minor": t["revenue_minor"] // t["sales"] if t["sales"] else 0},
        "by_period": [{"period": r.p.date().isoformat(), **row(r)} for r in by_period],
        "by_channel": [{"channel": r.channel.value, **row(r)} for r in by_channel],
        "by_seller": [{"seller_id": r.uid, "name": r.name, **row(r)} for r in by_seller],
        "top_products": [{"product_id": r.pid, "name": r.name, **row(r)} for r in top],
    }
    # Касса: деньги, поступившие за период, по способам оплаты (вкл. погашение долгов)
    from app.models import Debt, DebtStatus, Payment

    pays = db.execute(select(Payment.method, func.sum(Payment.amount_minor))
                      .where(Payment.paid_at >= start, Payment.paid_at < end)
                      .group_by(Payment.method)).all()
    out["by_method"] = {m.value: int(v) for m, v in pays}
    out["credit_given_minor"] = int(db.scalar(
        select(func.coalesce(func.sum(Debt.amount_minor), 0))
        .where(Debt.created_at >= start, Debt.created_at < end,
               Debt.status != DebtStatus.cancelled)) or 0)
    # Посетители сайта: сколько разных людей (браузеров) заходило за период
    from app.models import SiteVisit

    vis = db.execute(select(func.count(func.distinct(SiteVisit.visitor)),
                            func.coalesce(func.sum(SiteVisit.views), 0))
                     .where(SiteVisit.day >= d_from, SiteVisit.day <= d_to)).one()
    vperiod = func.date_trunc(group, SiteVisit.day)
    vis_by = db.execute(select(vperiod.label("p"), func.count(func.distinct(SiteVisit.visitor)),
                               func.sum(SiteVisit.views))
                        .where(SiteVisit.day >= d_from, SiteVisit.day <= d_to)
                        .group_by(vperiod).order_by(vperiod)).all()
    out["site"] = {"visitors": int(vis[0]), "views": int(vis[1]),
                   "by_period": [{"period": r[0].date().isoformat(), "visitors": int(r[1]),
                                  "views": int(r[2])} for r in vis_by]}
    if show_finance:
        exp_rows = db.execute(
            select(Expense.category, func.sum(Expense.amount_minor))
            .where(Expense.expense_date >= d_from, Expense.expense_date <= d_to)
            .group_by(Expense.category)).all()
        expenses = {c.value: int(s) for c, s in exp_rows}
        exp_total = sum(expenses.values())
        out["expenses"] = {"total_minor": exp_total, "by_category": expenses}
        out["net_profit_minor"] = t.get("profit_minor", 0) - exp_total
    return out


@router.get("/reports/summary")
def summary(db: DB, user: Reporter, date_from: date | None = None, date_to: date | None = None,
            group: Group = "day") -> dict:
    d_from, d_to = _range(date_from, date_to)
    return build_report(db, user, d_from, d_to, group)


# ------------------------------------------------------------------ расходы


class ExpenseIn(BaseModel):
    expense_date: date
    category: ExpenseCategory
    amount_minor: int = Field(gt=0, le=MAX_MONEY)
    comment: str = Field(default="", max_length=500)


def expense_out(e: Expense) -> dict:
    return {"id": e.id, "expense_date": e.expense_date.isoformat(), "category": e.category.value,
            "amount_minor": e.amount_minor, "comment": e.comment, "created_by": e.created_by}


@router.get("/expenses")
def list_expenses(db: DB, _: Annotated[User, Depends(require(P.REPORT_FINANCE))],
                  date_from: date | None = None, date_to: date | None = None) -> dict:
    d_from, d_to = _range(date_from, date_to)
    rows = db.scalars(select(Expense).where(Expense.expense_date >= d_from,
                                            Expense.expense_date <= d_to)
                      .order_by(Expense.expense_date.desc(), Expense.id.desc())).all()
    return {"items": [expense_out(e) for e in rows]}


@router.post("/expenses", status_code=status.HTTP_201_CREATED)
def create_expense(data: ExpenseIn, request: Request, db: DB, user: Accountant) -> dict:
    e = Expense(expense_date=data.expense_date, category=data.category,
                amount_minor=data.amount_minor, comment=data.comment.strip(), created_by=user.id)
    db.add(e)
    db.flush()
    audit(db, user_id=user.id, action="expense_create", entity="expense", entity_id=e.id,
          new=expense_out(e), request=request)
    db.commit()
    return expense_out(e)


@router.delete("/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(expense_id: int, request: Request, db: DB, user: Accountant) -> None:
    e = db.get(Expense, expense_id)
    if e is None:
        raise HTTPException(404, detail={"code": "not_found"})
    audit(db, user_id=user.id, action="expense_delete", entity="expense", entity_id=e.id,
          old=expense_out(e), request=request)
    db.delete(e)
    db.commit()


# ------------------------------------------------------------------ выгрузка


def _money(minor: int) -> float:
    return round(minor / 100, 2)


def _sales_rows(db: DB, d_from: date, d_to: date):
    start, end = day_bounds(d_from, d_to)
    return db.execute(
        select(Sale.id, Sale.sold_at, Sale.channel, Sale.status, User.full_name, Product.name,
               Variant.size, Variant.barcode, SaleItem.quantity, SaleItem.price_minor,
               SaleItem.cost_minor)
        .join(SaleItem, SaleItem.sale_id == Sale.id)
        .join(Variant, Variant.id == SaleItem.variant_id)
        .join(Product, Product.id == Variant.product_id).join(User, User.id == Sale.seller_id)
        .where(Sale.sold_at >= start, Sale.sold_at < end).order_by(Sale.sold_at)
    ).all()


def _file(data: bytes, name: str, mime: str) -> StreamingResponse:
    return StreamingResponse(io.BytesIO(data), media_type=mime, headers={
        "Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/reports/export.xlsx")
def export_xlsx(db: DB, user: Exporter, date_from: date | None = None,
                date_to: date | None = None) -> StreamingResponse:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    d_from, d_to = _range(date_from, date_to)
    rep = build_report(db, user, d_from, d_to, "day")
    show_cost = P.COST_VIEW in user.permission_codes
    wb = Workbook()
    head = Font(bold=True)
    fill = PatternFill("solid", fgColor="EBEBE8")
    money_fmt = '#,##0.00'

    def sheet(ws, header: list[str], rows: list[list], money_cols: set[int]):
        ws.append(header)
        for c in ws[1]:
            c.font = head
            c.fill = fill
        for r in rows:
            ws.append(r)
        for i in range(1, len(header) + 1):
            letter = get_column_letter(i)
            ws.column_dimensions[letter].width = max(12, min(45, max(
                len(str(c.value or "")) for c in ws[letter]) + 2))
            if i in money_cols:
                for c in ws[letter][1:]:
                    c.number_format = money_fmt
        ws.freeze_panes = "A2"

    ws = wb.active
    ws.title = "Сводка"
    t = rep["total"]
    summary_rows = [["Период", f"{d_from:%d.%m.%Y} — {d_to:%d.%m.%Y}"],
                    ["Выручка, смн", _money(t["revenue_minor"])], ["Продаж", t["sales"]],
                    ["Пар продано", t["items"]], ["Средний чек, смн", _money(t["avg_check_minor"])]]
    if show_cost:
        summary_rows.append(["Валовая прибыль, смн", _money(t["profit_minor"])])
    if "expenses" in rep:
        summary_rows += [["Расходы, смн", _money(rep["expenses"]["total_minor"])],
                         ["Чистая прибыль, смн", _money(rep["net_profit_minor"])]]
    for r in summary_rows:
        ws.append(r)
    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 26
    for r in ws.iter_rows(min_row=1, max_col=1):
        r[0].font = head

    hdr = ["Дата", "Выручка, смн", "Продаж", "Пар"] + (["Прибыль, смн"] if show_cost else [])
    sheet(wb.create_sheet("По дням"), hdr, [
        [r["period"], _money(r["revenue_minor"]), r["sales"], r["items"]]
        + ([_money(r["profit_minor"])] if show_cost else []) for r in rep["by_period"]],
        {2, 5})
    sheet(wb.create_sheet("По продавцам"), ["Продавец"] + hdr[1:], [
        [r["name"], _money(r["revenue_minor"]), r["sales"], r["items"]]
        + ([_money(r["profit_minor"])] if show_cost else []) for r in rep["by_seller"]],
        {2, 5})
    rows = []
    for r in _sales_rows(db, d_from, d_to):
        line = [r.id, r.sold_at.astimezone(TZ).strftime("%d.%m.%Y %H:%M"),
                "Магазин" if r.channel.value == "store" else "Онлайн",
                "Проведена" if r.status.value == "completed" else "Отменена", r.full_name,
                r.name, r.size, r.barcode, r.quantity, _money(r.price_minor),
                _money(r.price_minor * r.quantity)]
        if show_cost:
            line += [_money(r.cost_minor), _money((r.price_minor - r.cost_minor) * r.quantity)]
        rows.append(line)
    sheet(wb.create_sheet("Продажи"), ["№", "Дата и время", "Канал", "Статус", "Продавец",
                                        "Товар", "Размер", "Штрихкод", "Кол-во", "Цена",
                                        "Сумма"] + (["Себест.", "Прибыль"] if show_cost else []),
          rows, {10, 11, 12, 13})
    if P.REPORT_FINANCE in user.permission_codes:
        exps = db.scalars(select(Expense).where(Expense.expense_date >= d_from,
                                                Expense.expense_date <= d_to)
                          .order_by(Expense.expense_date)).all()
        sheet(wb.create_sheet("Расходы"), ["Дата", "Категория", "Сумма, смн", "Комментарий"],
              [[e.expense_date.isoformat(), CATEGORY_RU[e.category.value],
                _money(e.amount_minor), e.comment] for e in exps], {3})
    buf = io.BytesIO()
    wb.save(buf)
    return _file(buf.getvalue(), f"otchet_{d_from}_{d_to}.xlsx",
                 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


@router.get("/reports/stock.xlsx")
def export_stock(db: DB, user: Exporter) -> StreamingResponse:
    from openpyxl import Workbook
    from openpyxl.styles import Font

    show_cost = P.COST_VIEW in user.permission_codes
    wb = Workbook()
    ws = wb.active
    ws.title = "Остатки"
    ws.append(["Товар", "Бренд", "Категория", "Размер", "Штрихкод", "Остаток", "Цена, смн"]
              + (["Себест., смн", "Сумма по себест., смн"] if show_cost else []))
    for c in ws[1]:
        c.font = Font(bold=True)
    rows = db.execute(select(Product.name, Product.brand, Product.category, Variant.size,
                             Variant.barcode, Variant.stock, Variant.price_minor,
                             Variant.cost_minor)
                      .join(Variant, Variant.product_id == Product.id)
                      .where(Product.archived.is_(False))
                      .order_by(Product.name, Variant.size)).all()
    for r in rows:
        ws.append([r.name, r.brand, r.category, r.size, r.barcode, r.stock, _money(r.price_minor)]
                  + ([_money(r.cost_minor), _money(r.cost_minor * r.stock)] if show_cost else []))
    for col, w in zip("ABCDEFGHI", (36, 16, 16, 8, 16, 10, 12, 14, 20), strict=False):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    return _file(buf.getvalue(), "ostatki.xlsx",
                 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


# Сначала — шрифт из репозитория (backend/fonts), затем системный
FONT_DIRS = [str(Path(__file__).resolve().parents[2] / "fonts"),
             "/usr/share/fonts/truetype/dejavu", "/usr/share/fonts/dejavu"]


def _register_fonts() -> tuple[str, str]:
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    if "DejaVu" in pdfmetrics.getRegisteredFontNames():
        return "DejaVu", "DejaVu-Bold"
    for d in FONT_DIRS:
        reg, bold = Path(d) / "DejaVuSans.ttf", Path(d) / "DejaVuSans-Bold.ttf"
        if reg.exists() and bold.exists():
            pdfmetrics.registerFont(TTFont("DejaVu", str(reg)))
            pdfmetrics.registerFont(TTFont("DejaVu-Bold", str(bold)))
            return "DejaVu", "DejaVu-Bold"
    raise HTTPException(500, detail={"code": "pdf_font_missing"})


@router.get("/reports/export.pdf")
def export_pdf(db: DB, user: Exporter, date_from: date | None = None,
               date_to: date | None = None) -> StreamingResponse:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font, bold = _register_fonts()
    d_from, d_to = _range(date_from, date_to)
    group: Group = "day" if (d_to - d_from).days <= 31 else "month"
    rep = build_report(db, user, d_from, d_to, group)
    show_cost = P.COST_VIEW in user.permission_codes
    h1 = ParagraphStyle("h1", fontName=bold, fontSize=18, leading=22, spaceAfter=4)
    h2 = ParagraphStyle("h2", fontName=bold, fontSize=12, leading=16, spaceBefore=10,
                        spaceAfter=6)
    small = ParagraphStyle("s", fontName=font, fontSize=9, textColor=colors.HexColor("#5E5E63"))

    def m(x: int) -> str:
        return f"{x / 100:,.2f}".replace(",", " ").replace(".", ",") + " смн"

    def table(data, widths):
        tb = Table(data, colWidths=widths, repeatRows=1)
        tb.setStyle(TableStyle([
            ("FONTNAME", (0, 0), (-1, -1), font), ("FONTNAME", (0, 0), (-1, 0), bold),
            ("FONTSIZE", (0, 0), (-1, -1), 9), ("BACKGROUND", (0, 0), (-1, 0),
                                                 colors.HexColor("#EBEBE8")),
            ("ALIGN", (1, 0), (-1, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#DDDDDA")),
            ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))
        return tb

    t = rep["total"]
    story = [Paragraph("Отчёт по продажам", h1),
             Paragraph(f"{d_from:%d.%m.%Y} — {d_to:%d.%m.%Y} · сформирован для {user.full_name}",
                       small), Spacer(1, 8)]
    kpi = [["Показатель", "Значение"], ["Выручка", m(t["revenue_minor"])],
           ["Продаж", str(t["sales"])], ["Пар продано", str(t["items"])],
           ["Средний чек", m(t["avg_check_minor"])]]
    if show_cost:
        kpi.append(["Валовая прибыль", m(t["profit_minor"])])
    if "expenses" in rep:
        kpi += [["Расходы", m(rep["expenses"]["total_minor"])],
                ["Чистая прибыль", m(rep["net_profit_minor"])]]
    story += [table(kpi, [70 * mm, 60 * mm])]
    cols = ["Выручка", "Продаж"] + (["Прибыль"] if show_cost else [])

    def lines(rows, key):
        return [[str(r[key]), m(r["revenue_minor"]), str(r["sales"])]
                + ([m(r["profit_minor"])] if show_cost else []) for r in rows]

    widths = [60 * mm, 40 * mm, 25 * mm] + ([40 * mm] if show_cost else [])
    story += [Paragraph("По дням" if group == "day" else "По месяцам", h2),
              table([["Период", *cols], *lines(rep["by_period"], "period")], widths)]
    ch = [{**r, "channel": "Магазин" if r["channel"] == "store" else "Онлайн"}
          for r in rep["by_channel"]]
    story += [Paragraph("По каналам", h2), table([["Канал", *cols], *lines(ch, "channel")], widths)]
    story += [Paragraph("По продавцам", h2),
              table([["Продавец", *cols], *lines(rep["by_seller"], "name")], widths)]
    if rep["top_products"]:
        story += [Paragraph("Популярные товары", h2), table(
            [["Товар", "Выручка", "Пар"], *[[Paragraph(r["name"], ParagraphStyle(
                "c", fontName=font, fontSize=9)), m(r["revenue_minor"]), str(r["items"])]
                for r in rep["top_products"]]], [95 * mm, 40 * mm, 25 * mm])]
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                      topMargin=16 * mm, bottomMargin=16 * mm,
                      title="Отчёт по продажам").build(story)
    return _file(buf.getvalue(), f"otchet_{d_from}_{d_to}.pdf", "application/pdf")

