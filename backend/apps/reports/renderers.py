"""Render the neutral report structure (see builder.py) into XLSX / PDF / DOCX / CSV bytes.
Everything is generated locally — no external conversion services."""
import base64
import csv
import io
import os
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

PRIMARY = "183653"
FONT_CANDIDATES = [
    os.environ.get("REPORT_FONT", ""),
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",
    "C:/Windows/Fonts/arial.ttf",
    "/Library/Fonts/Arial Unicode.ttf",
]
BOLD_CANDIDATES = [
    os.environ.get("REPORT_FONT_BOLD", ""),
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
]


# ------------------------------------------------------------------ XLSX
def report_to_xlsx(report):
    wb = Workbook()
    ws = wb.active
    ws.title = "Report"
    bold = Font(bold=True)
    head_fill = PatternFill("solid", fgColor="E2E8F0")
    thin = Side(style="thin", color="CBD5E1")
    row = 1
    for line in (report["organization"], report["division"]):
        ws.cell(row=row, column=1, value=line).font = Font(bold=True, color=PRIMARY)
        row += 1
    ws.cell(row=row, column=1, value=report["title"]).font = Font(bold=True, size=14, color=PRIMARY)
    row += 1
    ws.cell(row=row, column=1, value=report["period"])
    row += 1
    ws.cell(row=row, column=1, value=report["generated"]).font = Font(color="64748B")
    row += 2
    widths = {}
    for s in report["sections"]:
        ws.cell(row=row, column=1, value=s["heading"]).font = Font(bold=True, size=12, color=PRIMARY)
        row += 1
        for label, value in s.get("metrics") or []:
            ws.cell(row=row, column=1, value=label)
            ws.cell(row=row, column=2, value=value).font = bold
            row += 1
        for p in s.get("paragraphs") or []:
            ws.cell(row=row, column=1, value=p)
            row += 1
        table = s.get("table")
        if table:
            header_row = row
            for c, name in enumerate(table["columns"], 1):
                cell = ws.cell(row=row, column=c, value=name)
                cell.font, cell.fill = bold, head_fill
                cell.border = Border(bottom=thin)
            row += 1
            for r in table["rows"]:
                for c, v in enumerate(r, 1):
                    cell = ws.cell(row=row, column=c, value=v)
                    cell.alignment = Alignment(vertical="top", wrap_text=True)
                    widths[c] = max(widths.get(c, 8), min(60, len(str(v)) + 2))
                row += 1
            if s.get("empty"):
                ws.cell(row=row, column=1, value=s["empty"]).font = Font(italic=True, color="64748B")
                row += 1
            chart = s.get("chart")
            if chart and table["rows"]:
                bc = BarChart()
                bc.type = "bar"
                bc.title = chart["title"]
                bc.style = 10
                bc.height, bc.width = 7, 16
                data_col = 3
                bc.add_data(Reference(ws, min_col=data_col, min_row=header_row, max_row=row - 1), titles_from_data=True)
                bc.set_categories(Reference(ws, min_col=1, min_row=header_row + 1, max_row=row - 1))
                bc.legend = None
                ws.add_chart(bc, f"{get_column_letter(len(table['columns']) + 2)}{header_row}")
        row += 1
    for c, w in widths.items():
        ws.column_dimensions[get_column_letter(c)].width = max(w, 12 if c > 1 else 18)
    ws.column_dimensions["A"].width = max(ws.column_dimensions["A"].width or 0, 28)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ------------------------------------------------------------------ CSV
def report_to_csv(report):
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([report["title"]])
    w.writerow([report["period"]])
    for s in report["sections"]:
        w.writerow([])
        w.writerow([s["heading"]])
        for label, value in s.get("metrics") or []:
            w.writerow([label, value])
        for p in s.get("paragraphs") or []:
            w.writerow([p])
        if s.get("table"):
            w.writerow(s["table"]["columns"])
            w.writerows(s["table"]["rows"])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")  # BOM so Excel opens UTF-8 correctly


# ------------------------------------------------------------------ DOCX
def report_to_docx(report):
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Pt, RGBColor

    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Arial"
    style.font.size = Pt(10)
    logo = _logo_bytes(report.get("logo"))
    if logo:
        try:
            doc.add_picture(io.BytesIO(logo), height=Pt(36))
        except Exception:
            pass
    for line in (report["organization"], report["division"]):
        p = doc.add_paragraph(line)
        p.runs[0].bold = True
    if report.get("header"):
        doc.add_paragraph(report["header"])
    h = doc.add_heading(report["title"], level=1)
    for r in h.runs:
        r.font.color.rgb = RGBColor(0x18, 0x36, 0x53)
    doc.add_paragraph(report["period"])
    doc.add_paragraph(report["generated"]).runs[0].font.color.rgb = RGBColor(0x64, 0x74, 0x8B)
    for s in report["sections"]:
        doc.add_heading(s["heading"], level=2)
        metrics = s.get("metrics")
        if metrics:
            t = doc.add_table(rows=0, cols=2)
            t.style = "Light List"
            for label, value in metrics:
                cells = t.add_row().cells
                cells[0].text, cells[1].text = str(label), str(value)
        for p in s.get("paragraphs") or []:
            doc.add_paragraph(p)
        table = s.get("table")
        if table and table["rows"]:
            t = doc.add_table(rows=1, cols=len(table["columns"]))
            t.style = "Light Grid Accent 1"
            for i, name in enumerate(table["columns"]):
                t.rows[0].cells[i].text = str(name)
            for r in table["rows"]:
                cells = t.add_row().cells
                for i, v in enumerate(r):
                    cells[i].text = "" if v is None else str(v)
        elif s.get("empty"):
            doc.add_paragraph(s["empty"]).runs[0].italic = True
    if report.get("signatures"):
        doc.add_paragraph()
        for line in report["signatures"]:
            doc.add_paragraph(f"{line} ____________________")
    if report.get("footer"):
        p = doc.sections[0].footer.paragraphs[0]
        p.text = report["footer"]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _logo_bytes(data_url):
    if not data_url or not data_url.startswith("data:image/png;base64,") and not data_url.startswith("data:image/jpeg;base64,"):
        return None
    try:
        return base64.b64decode(data_url.split(",", 1)[1])
    except Exception:
        return None


# ------------------------------------------------------------------ PDF
_FONTS = None


def _fonts():
    global _FONTS
    if _FONTS:
        return _FONTS
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    regular = next((p for p in FONT_CANDIDATES if p and Path(p).exists()), None)
    bold = next((p for p in BOLD_CANDIDATES if p and Path(p).exists()), None)
    if regular:
        pdfmetrics.registerFont(TTFont("RptRegular", regular))
        pdfmetrics.registerFont(TTFont("RptBold", bold or regular))
        _FONTS = ("RptRegular", "RptBold")
    else:  # Latin-only fallback
        _FONTS = ("Helvetica", "Helvetica-Bold")
    return _FONTS


def report_to_pdf(report):
    from reportlab.graphics.charts.barcharts import HorizontalBarChart
    from reportlab.graphics.shapes import Drawing
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    regular, bold = _fonts()
    primary = colors.HexColor("#183653")
    muted = colors.HexColor("#64748B")
    base = ParagraphStyle("base", fontName=regular, fontSize=9, leading=12)
    small = ParagraphStyle("small", parent=base, fontSize=8, leading=10)
    h1 = ParagraphStyle("h1", parent=base, fontName=bold, fontSize=15, leading=19, textColor=primary, spaceAfter=4)
    h2 = ParagraphStyle("h2", parent=base, fontName=bold, fontSize=11, leading=14, textColor=primary, spaceBefore=10,
                        spaceAfter=5)
    org = ParagraphStyle("org", parent=base, fontName=bold, textColor=primary)
    buf = io.BytesIO()
    footer_text = report.get("footer") or ""

    def on_page(canvas, doc_):
        canvas.saveState()
        canvas.setFont(regular, 7.5)
        canvas.setFillColor(muted)
        canvas.drawString(15 * mm, 9 * mm, footer_text[:150])
        canvas.drawRightString(doc_.pagesize[0] - 15 * mm, 9 * mm, str(doc_.page))
        canvas.restoreState()

    pagesize = landscape(A4)
    doc = SimpleDocTemplate(buf, pagesize=pagesize, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=14 * mm,
                            bottomMargin=16 * mm, title=report["title"])
    width = pagesize[0] - 30 * mm
    esc = lambda v: str(v).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")  # noqa: E731
    story = []
    logo = _logo_bytes(report.get("logo"))
    if logo:
        try:
            story.append(Image(io.BytesIO(logo), height=12 * mm, width=12 * mm, kind="proportional", hAlign="LEFT"))
        except Exception:
            pass
    story += [Paragraph(esc(report["organization"]), org), Paragraph(esc(report["division"]), base)]
    if report.get("header"):
        story.append(Paragraph(esc(report["header"]), small))
    story += [Spacer(1, 4 * mm), Paragraph(esc(report["title"]), h1), Paragraph(esc(report["period"]), base),
              Paragraph(esc(report["generated"]), ParagraphStyle("g", parent=small, textColor=muted)), Spacer(1, 3 * mm)]
    grid = TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), regular),
        ("FONTNAME", (0, 0), (-1, 0), bold),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E2E8F0")),
        ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#CBD5E1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ])
    for s in report["sections"]:
        story.append(Paragraph(esc(s["heading"]), h2))
        metrics = s.get("metrics")
        if metrics:
            data = [[Paragraph(esc(k), base), Paragraph(f"<b>{esc(v)}</b>", base)] for k, v in metrics]
            t = Table(data, colWidths=[80 * mm, 40 * mm], hAlign="LEFT")
            t.setStyle(TableStyle([("FONTNAME", (0, 0), (-1, -1), regular),
                                   ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#E2E8F0"))]))
            story.append(t)
        for p in s.get("paragraphs") or []:
            story.append(Paragraph(esc(p), base))
        table = s.get("table")
        if table and table["rows"]:
            n = len(table["columns"])
            data = [[Paragraph(f"<b>{esc(c)}</b>", small) for c in table["columns"]]]
            data += [[Paragraph(esc("" if v is None else v), small) for v in r] for r in table["rows"]]
            weights = [1.0] * n
            for i, c in enumerate(table["columns"]):
                if i == 1 or c in ("Vazifa", "Задача", "Task", "Nomi", "Название", "Title", "Izoh", "Комментарий", "Comment"):
                    weights[i] = 3.0
            total = sum(weights)
            t = Table(data, colWidths=[width * w / total for w in weights], repeatRows=1, hAlign="LEFT")
            t.setStyle(grid)
            story.append(t)
        elif s.get("empty"):
            story.append(Paragraph(f"<i>{esc(s['empty'])}</i>", ParagraphStyle("e", parent=base, textColor=muted)))
        chart = s.get("chart")
        if chart and chart["values"] and any(chart["values"]):
            h = 14 * len(chart["values"]) + 30
            d = Drawing(width, h)
            bc = HorizontalBarChart()
            bc.x, bc.y, bc.height, bc.width = 120, 10, h - 25, width * 0.5
            bc.data = [chart["values"]]
            bc.categoryAxis.categoryNames = [n[:28] for n in chart["labels"]]
            bc.categoryAxis.labels.fontName = regular
            bc.categoryAxis.labels.fontSize = 7
            bc.valueAxis.labels.fontName = regular
            bc.valueAxis.labels.fontSize = 7
            bc.valueAxis.valueMin = 0
            bc.bars[0].fillColor = colors.HexColor("#2563EB")
            bc.bars[0].strokeColor = None
            d.add(bc)
            story += [Spacer(1, 3 * mm), Paragraph(esc(chart["title"]), small), d]
    if report.get("signatures"):
        story.append(Spacer(1, 10 * mm))
        for line in report["signatures"]:
            story.append(Paragraph(f"{esc(line)} ______________________", base))
            story.append(Spacer(1, 5 * mm))
    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    return buf.getvalue()


RENDERERS = {"xlsx": report_to_xlsx, "pdf": report_to_pdf, "docx": report_to_docx, "csv": report_to_csv}
CONTENT_TYPES = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "csv": "text/csv; charset=utf-8",
}


# ------------------------------------------------------------------ task table export
def tasks_to_xlsx(tasks, lang="uz"):
    from .builder import PRIORITY, STATUS, fmt_dt

    heads = {
        "uz": ["ID", "Vazifa", "Topshiriq bergan", "Ijrochi", "Nazoratchi", "Muhimlik", "Holat", "Boshlanish", "Muddat",
               "Bajarildi", "Muddati o‘tgan", "Progress %", "Hujjatlar", "Izohlar", "Yangilangan"],
        "ru": ["ID", "Задача", "Поручил", "Исполнитель", "Контролёр", "Приоритет", "Статус", "Начало", "Срок",
               "Выполнено", "Просрочено", "Прогресс %", "Документы", "Комментарии", "Обновлено"],
        "en": ["ID", "Task", "Assigned by", "Executor", "Supervisor", "Priority", "Status", "Start", "Deadline",
               "Completed", "Overdue", "Progress %", "Documents", "Comments", "Last update"],
    }[lang if lang in ("uz", "ru", "en") else "uz"]
    wb = Workbook()
    ws = wb.active
    ws.title = "Tasks"
    ws.append(heads)
    for c in ws[1]:
        c.font = Font(bold=True)
        c.fill = PatternFill("solid", fgColor="E2E8F0")
    yes = {"uz": "Ha", "ru": "Да", "en": "Yes"}.get(lang, "Ha")
    for t in tasks:
        ws.append([
            t.code, t.title, t.assigned_by.full_name if t.assigned_by else "",
            t.primary_executor.full_name if t.primary_executor else "", t.supervisor.full_name if t.supervisor else "",
            PRIORITY.get(lang, PRIORITY["uz"]).get(t.priority, t.priority), STATUS.get(lang, STATUS["uz"]).get(t.status, t.status),
            t.start_date.strftime("%d.%m.%Y") if t.start_date else "", fmt_dt(t.due_at, True) if t.due_at else "",
            fmt_dt(t.completed_at, True) if t.completed_at else "", yes if getattr(t, "is_overdue", False) else "",
            t.progress, getattr(t, "document_count", 0), getattr(t, "comment_count", 0), fmt_dt(t.updated_at, True),
        ])
    for i, w in enumerate([16, 50, 20, 20, 20, 10, 18, 12, 16, 16, 10, 10, 10, 10, 16], 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = ws.dimensions
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
