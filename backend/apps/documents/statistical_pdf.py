"""
Publication-grade Statistical & Operational PDF Renderer for FarmPass.

Uses ReportLab Platypus + native vector charts (`reportlab.graphics`) to produce
clean, multi-page statistical and operational reports suitable for printing,
presentations, and official recordkeeping.

Strictly omits memorandum routing headers, signatory blocks, and copy-furnished
sections.
"""

import html
import math
import os
from io import BytesIO

from django.utils import timezone
from reportlab.graphics.charts.barcharts import HorizontalBarChart, VerticalBarChart
from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    HRFlowable,
    Image,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from apps.documents.pdf_builder import (
    AGRI_LOGO,
    OFFICIAL_LOGO,
    make_numbered_canvas,
)

# Institutional Statistical Publication Palette
PRIMARY_GREEN = colors.HexColor("#166534")
PRIMARY_GREEN_LIGHT = colors.HexColor("#dcfce7")
SLATE_900 = colors.HexColor("#0f172a")
SLATE_700 = colors.HexColor("#334155")
SLATE_500 = colors.HexColor("#64748b")
SLATE_300 = colors.HexColor("#cbd5e1")
SLATE_200 = colors.HexColor("#e2e8f0")
SLATE_100 = colors.HexColor("#f1f5f9")
SLATE_50 = colors.HexColor("#f8fafc")
TABLE_HEADER_BG = colors.HexColor("#1e293b")
CHART_PRIMARY = colors.HexColor("#15803d")
CHART_ACCENT = colors.HexColor("#0f766e")

PAGE_W, PAGE_H = A4
MARGIN_X = 1.5 * cm
CONTENT_W = PAGE_W - (2 * MARGIN_X)  # 18.0 cm


def _esc(val):
    return html.escape("" if val is None else str(val))


def _esc_lines(val):
    return _esc(val).replace("\n", "<br/>")


def _nice_axis_max(max_val):
    if max_val <= 0:
        return 10
    magnitude = 10 ** math.floor(math.log10(max_val))
    normalized = max_val / magnitude
    if normalized <= 1.2:
        step = 1.2
    elif normalized <= 1.5:
        step = 1.5
    elif normalized <= 2.0:
        step = 2.0
    elif normalized <= 2.5:
        step = 2.5
    elif normalized <= 3.0:
        step = 3.0
    elif normalized <= 4.0:
        step = 4.0
    elif normalized <= 5.0:
        step = 5.0
    elif normalized <= 6.0:
        step = 6.0
    elif normalized <= 8.0:
        step = 8.0
    else:
        step = 10.0
    return step * magnitude


def _axis_bounds(values):
    """Return (axis_max, axis_step, is_int_axis) with clean integer ticks for small counts."""
    max_val = max(values) if values else 0
    all_ints = all(abs(v - round(v)) < 1e-6 for v in values)
    if all_ints and max_val <= 5:
        top = max(int(math.ceil(max_val)), 1)
        return float(top), 1.0, True
    top = _nice_axis_max(max_val)
    step = top / 4.0
    is_int = all_ints and abs(step - round(step)) < 1e-6
    return top, step, is_int


def _build_styles():
    base = getSampleStyleSheet()
    return {
        "inst_sub": ParagraphStyle(
            "StatInstSub",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=7.5,
            leading=10,
            textColor=SLATE_500,
            alignment=1,
        ),
        "inst_main": ParagraphStyle(
            "StatInstMain",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9.5,
            leading=12,
            textColor=SLATE_900,
            alignment=1,
        ),
        "inst_office": ParagraphStyle(
            "StatInstOffice",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=10.5,
            leading=13,
            textColor=PRIMARY_GREEN,
            alignment=1,
        ),
        "report_code": ParagraphStyle(
            "StatCode",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.5,
            leading=10,
            textColor=PRIMARY_GREEN,
            alignment=0,
        ),
        "title": ParagraphStyle(
            "StatTitle",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=15,
            leading=18.5,
            textColor=SLATE_900,
            spaceAfter=2,
        ),
        "subtitle": ParagraphStyle(
            "StatSubtitle",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=9,
            leading=12,
            textColor=SLATE_500,
            spaceAfter=6,
        ),
        "meta_label": ParagraphStyle(
            "StatMetaLabel",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7,
            leading=9.5,
            textColor=SLATE_500,
        ),
        "meta_val": ParagraphStyle(
            "StatMetaVal",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8,
            leading=10.5,
            textColor=SLATE_900,
        ),
        "section_num": ParagraphStyle(
            "StatSection",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=10.5,
            leading=14,
            textColor=PRIMARY_GREEN,
            spaceBefore=6,
            spaceAfter=4,
            keepWithNext=True,
        ),
        "sub_heading": ParagraphStyle(
            "StatSubHeading",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9,
            leading=12,
            textColor=SLATE_900,
            spaceBefore=4,
            spaceAfter=2,
            keepWithNext=True,
        ),
        "caption": ParagraphStyle(
            "StatCaption",
            parent=base["Normal"],
            fontName="Helvetica-Oblique",
            fontSize=7.5,
            leading=10,
            textColor=SLATE_500,
            spaceAfter=4,
            keepWithNext=True,
        ),
        "body": ParagraphStyle(
            "StatBody",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=12.5,
            textColor=SLATE_700,
            spaceAfter=4,
        ),
        "bullet": ParagraphStyle(
            "StatBullet",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=12,
            textColor=SLATE_700,
            leftIndent=12,
            firstLineIndent=-8,
            spaceAfter=3,
        ),
        "kpi_label": ParagraphStyle(
            "StatKpiLabel",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=6.8,
            leading=9,
            textColor=SLATE_500,
        ),
        "kpi_value": ParagraphStyle(
            "StatKpiValue",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=12.5,
            leading=15,
            textColor=SLATE_900,
        ),
        "kpi_sub": ParagraphStyle(
            "StatKpiSub",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=7,
            leading=9.5,
            textColor=SLATE_500,
        ),
        "tbl_hdr": ParagraphStyle(
            "StatTblHdr",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.5,
            leading=9.5,
            textColor=colors.white,
        ),
        "tbl_cell": ParagraphStyle(
            "StatTblCell",
            parent=base["Normal"],
            fontName="Helvetica",
            fontSize=7.5,
            leading=10,
            textColor=SLATE_900,
        ),
        "tbl_total": ParagraphStyle(
            "StatTblTotal",
            parent=base["Normal"],
            fontName="Helvetica-Bold",
            fontSize=7.5,
            leading=10,
            textColor=SLATE_900,
        ),
        "footnote": ParagraphStyle(
            "StatFootnote",
            parent=base["Normal"],
            fontName="Helvetica-Oblique",
            fontSize=7,
            leading=9.5,
            textColor=SLATE_500,
            spaceBefore=3,
            spaceAfter=6,
        ),
        "empty": ParagraphStyle(
            "StatEmpty",
            parent=base["Normal"],
            fontName="Helvetica-Oblique",
            fontSize=8,
            leading=11,
            textColor=SLATE_500,
            alignment=1,
        ),
    }


def _build_kpi_grid(kpis, styles):
    if not kpis:
        return None
    cols = 3 if len(kpis) >= 5 else min(len(kpis), 4)
    col_w = CONTENT_W / cols
    rows = []
    for i in range(0, len(kpis), cols):
        chunk = kpis[i : i + cols]
        row_cells = []
        for kpi in chunk:
            cell = [
                Paragraph(_esc(str(kpi.get("label", "")).upper()), styles["kpi_label"]),
                Spacer(1, 2),
                Paragraph(_esc(kpi.get("value", "—")), styles["kpi_value"]),
                Spacer(1, 1),
                Paragraph(_esc(kpi.get("sublabel", "")), styles["kpi_sub"]),
            ]
            row_cells.append(cell)
        while len(row_cells) < cols:
            row_cells.append("")
        rows.append(row_cells)

    tbl = Table(rows, colWidths=[col_w] * cols)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SLATE_50),
                ("BOX", (0, 0), (-1, -1), 0.6, SLATE_300),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, SLATE_200),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    return tbl


def _render_vector_chart(chart_spec, width=CONTENT_W, height=None):
    """Render a crisp vector Bar or Horizontal Bar chart Drawing for ReportLab."""
    data = chart_spec.get("data") or []
    chart_type = chart_spec.get("type", "bar")
    w = width
    compact = w < 12 * cm
    h = height or (4.5 * cm if compact else 4.8 * cm)

    if not data:
        empty_h = height or (2.0 * cm if compact else 1.5 * cm)
        d = Drawing(w, empty_h)
        d.add(Rect(0, 0, w, empty_h, fillColor=SLATE_50, strokeColor=SLATE_200, strokeWidth=0.6))
        msg = str(chart_spec.get("empty_message") or "No data available.")
        if compact and len(msg) > 42:
            msg = msg[:39].rstrip() + "..."
        d.add(
            String(
                w / 2,
                empty_h / 2 - 2.5,
                msg,
                fontName="Helvetica-Oblique",
                fontSize=7 if compact else 8,
                fillColor=SLATE_500,
                textAnchor="middle",
            )
        )
        return d

    values = [float(item.get("value") or 0) for item in data]
    axis_max, axis_step, is_int_axis = _axis_bounds(values)

    if chart_type == "horizontal_bar":
        item_count = len(data)
        if height is None:
            h = max(3.4 * cm, min(5.6 * cm, (item_count * 0.44 + 1.2) * cm))
        d = Drawing(w, h)
        d.add(Rect(0, 0, w, h, fillColor=colors.white, strokeColor=SLATE_200, strokeWidth=0.5))

        rev_data = list(reversed(data))
        rev_vals = [float(item.get("value") or 0) for item in rev_data]
        max_chars = 18 if compact else 26
        rev_labels = [
            (str(item.get("label", ""))[:max_chars] + ("..." if len(str(item.get("label", ""))) > max_chars else ""))
            for item in rev_data
        ]

        bc = HorizontalBarChart()
        bc.x = (2.85 * cm) if compact else (4.5 * cm)
        bc.y = 0.65 * cm
        bc.width = w - bc.x - (0.45 * cm)
        bc.height = h - 1.05 * cm
        bc.data = [rev_vals]
        bc.bars[0].fillColor = CHART_PRIMARY
        bc.bars[0].strokeColor = None
        bc.valueAxis.valueMin = 0
        bc.valueAxis.valueMax = axis_max
        bc.valueAxis.valueStep = axis_step
        if is_int_axis:
            bc.valueAxis.labelTextFormat = "%d"
        bc.valueAxis.labels.fontName = "Helvetica"
        bc.valueAxis.labels.fontSize = 6.2
        bc.valueAxis.labels.fillColor = SLATE_500
        bc.valueAxis.strokeColor = SLATE_300
        bc.valueAxis.visibleGrid = True
        bc.valueAxis.gridStrokeColor = SLATE_200
        bc.valueAxis.gridStrokeWidth = 0.4

        bc.categoryAxis.categoryNames = rev_labels
        bc.categoryAxis.labels.fontName = "Helvetica"
        bc.categoryAxis.labels.fontSize = 6.0 if compact else 6.8
        bc.categoryAxis.labels.fillColor = SLATE_700
        bc.categoryAxis.strokeColor = SLATE_300
        bc.barWidth = max(5, min(12, (bc.height / max(item_count, 1)) * 0.56))
        d.add(bc)
        return d

    # Default: Vertical Bar Chart (time-series or categorical)
    d = Drawing(w, h)
    d.add(Rect(0, 0, w, h, fillColor=colors.white, strokeColor=SLATE_200, strokeWidth=0.5))

    n = len(data)
    max_ticks = 6 if compact else 10
    stride = 1 if n <= max_ticks else math.ceil(n / max_ticks)
    cat_labels = [
        (str(item.get("label", ""))[:10] if (idx % stride == 0 or idx == n - 1) else "")
        for idx, item in enumerate(data)
    ]

    bc = VerticalBarChart()
    bc.x = (1.05 * cm) if compact else (1.5 * cm)
    bc.y = 0.9 * cm
    bc.width = w - bc.x - (0.4 * cm)
    bc.height = h - 1.45 * cm
    bc.data = [values]
    bc.bars[0].fillColor = CHART_PRIMARY
    bc.bars[0].strokeColor = None
    bc.valueAxis.valueMin = 0
    bc.valueAxis.valueMax = axis_max
    bc.valueAxis.valueStep = axis_step
    if is_int_axis:
        bc.valueAxis.labelTextFormat = "%d"
    bc.valueAxis.labels.fontName = "Helvetica"
    bc.valueAxis.labels.fontSize = 6.2
    bc.valueAxis.labels.fillColor = SLATE_500
    bc.valueAxis.strokeColor = SLATE_300
    bc.valueAxis.visibleGrid = True
    bc.valueAxis.gridStrokeColor = SLATE_200
    bc.valueAxis.gridStrokeWidth = 0.4

    bc.categoryAxis.categoryNames = cat_labels
    bc.categoryAxis.labels.fontName = "Helvetica"
    bc.categoryAxis.labels.fontSize = 6.0 if compact else 6.5
    bc.categoryAxis.labels.fillColor = SLATE_700
    bc.categoryAxis.labels.angle = 25 if n > (5 if compact else 7) else 0
    bc.categoryAxis.labels.dy = -4 if n > (5 if compact else 7) else -2
    bc.categoryAxis.strokeColor = SLATE_300

    # Prevent oversized edge-to-edge bars when reporting a short 1-3 day window
    if n <= 3:
        bc.barWidth = min(28, (bc.width / max(n, 1)) * 0.35)

    d.add(bc)

    series_label = str(chart_spec.get("series_label") or "")
    if series_label:
        lbl_x = w - (2.8 * cm if compact else 3.4 * cm)
        d.add(Rect(lbl_x, h - 0.4 * cm, 0.22 * cm, 0.18 * cm, fillColor=CHART_PRIMARY, strokeColor=None))
        d.add(String(lbl_x + 0.3 * cm, h - 0.37 * cm, series_label[:20], fontName="Helvetica", fontSize=6.2, fillColor=SLATE_500))

    return d


def _align_to_reportlab(align):
    return {"right": 2, "center": 1}.get(align, 0)


def _build_data_table(table_spec, styles):
    columns = table_spec.get("columns") or []
    rows = table_spec.get("rows") or []
    totals_row = table_spec.get("totals_row")

    if not rows:
        empty_box = Table(
            [[Paragraph(_esc(table_spec.get("empty_message") or "No records in this reporting period."), styles["empty"])]],
            colWidths=[CONTENT_W],
        )
        empty_box.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), SLATE_50),
                    ("BOX", (0, 0), (-1, -1), 0.5, SLATE_200),
                    ("TOPPADDING", (0, 0), (-1, -1), 10),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
                ]
            )
        )
        return empty_box

    total_pct = sum(float(c.get("width_pct") or 10) for c in columns) or 100.0
    col_widths = [(float(c.get("width_pct") or 10) / total_pct) * CONTENT_W for c in columns]

    # Build aligned Paragraph styles per column to guarantee clean wrapping without clipping
    hdr_styles = []
    cell_styles = []
    tot_styles = []
    for idx, col in enumerate(columns):
        aln = _align_to_reportlab(col.get("align", "left"))
        hdr_styles.append(ParagraphStyle(f"Hdr{idx}", parent=styles["tbl_hdr"], alignment=aln))
        cell_styles.append(ParagraphStyle(f"Cell{idx}", parent=styles["tbl_cell"], alignment=aln))
        tot_styles.append(ParagraphStyle(f"Tot{idx}", parent=styles["tbl_total"], alignment=aln))

    matrix = [
        [Paragraph(_esc(col.get("label", "")), hdr_styles[i]) for i, col in enumerate(columns)]
    ]
    for r in rows:
        matrix.append(
            [Paragraph(_esc(r.get(col["key"], "")), cell_styles[i]) for i, col in enumerate(columns)]
        )
    if totals_row:
        matrix.append(
            [Paragraph(_esc(totals_row.get(col["key"], "")), tot_styles[i]) for i, col in enumerate(columns)]
        )

    style_cmds = [
        ("BACKGROUND", (0, 0), (-1, 0), TABLE_HEADER_BG),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, 0), 5),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 5),
        ("TOPPADDING", (0, 1), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("LINEBELOW", (0, 0), (-1, 0), 1.0, PRIMARY_GREEN),
        ("LINEBELOW", (0, 1), (-1, -1), 0.35, SLATE_200),
        ("BOX", (0, 0), (-1, -1), 0.5, SLATE_300),
        ("ROWBACKGROUNDS", (0, 1), (-1, -2 if totals_row else -1), [colors.white, SLATE_50]),
    ]
    if totals_row:
        style_cmds.extend(
            [
                ("BACKGROUND", (0, -1), (-1, -1), SLATE_100),
                ("LINEABOVE", (0, -1), (-1, -1), 1.0, SLATE_700),
                ("TOPPADDING", (0, -1), (-1, -1), 5),
                ("BOTTOMPADDING", (0, -1), (-1, -1), 5),
            ]
        )

    tbl = Table(matrix, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(TableStyle(style_cmds))
    return tbl


def render_statistical_report_pdf(report_data):
    """
    Render a statistical/operational report payload into a multi-page PDF BytesIO buffer.
    """
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=MARGIN_X,
        rightMargin=MARGIN_X,
        topMargin=1.9 * cm,
        bottomMargin=1.9 * cm,
        title=str(report_data.get("report_title") or "FarmPass Statistical Report"),
        author="Sariaya Municipal Agriculture Office — FarmPass",
    )

    styles = _build_styles()
    story = []

    metadata = report_data.get("metadata") or {}
    period = report_data.get("period") or {}
    period_label = period.get("label") or report_data.get("period_str") or ""
    report_title = str(report_data.get("report_title") or "Statistical Report")
    report_subtitle = str(report_data.get("subtitle") or "")
    report_code = str(report_data.get("report_code") or "FP-STAT")

    # 1. Official Institutional Masthead (non-memorandum publication style)
    logo_size = 1.65 * cm
    left_logo = Image(OFFICIAL_LOGO, width=logo_size, height=logo_size) if os.path.exists(OFFICIAL_LOGO) else ""
    right_logo = Image(AGRI_LOGO, width=logo_size, height=logo_size) if os.path.exists(AGRI_LOGO) else ""
    center_masthead = [
        Paragraph("Republic of the Philippines • Province of Quezon", styles["inst_sub"]),
        Paragraph("MUNICIPALITY OF SARIAYA", styles["inst_main"]),
        Paragraph(_esc(str(metadata.get("institution") or "OFFICE OF THE MUNICIPAL AGRICULTURIST").upper()), styles["inst_office"]),
        Paragraph("FarmPass Livestock Transport & Biosecurity Information System", styles["inst_sub"]),
    ]
    masthead_tbl = Table(
        [[left_logo, center_masthead, right_logo]],
        colWidths=[2.1 * cm, CONTENT_W - 4.2 * cm, 2.1 * cm],
    )
    masthead_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(masthead_tbl)
    story.append(HRFlowable(width="100%", thickness=1.5, color=PRIMARY_GREEN, spaceBefore=2, spaceAfter=8))

    # Report Code & Title Banner
    story.append(Paragraph(f"STATISTICAL &amp; OPERATIONAL REPORT &nbsp;|&nbsp; {_esc(report_code)}", styles["report_code"]))
    story.append(Paragraph(_esc(report_title), styles["title"]))
    if report_subtitle:
        story.append(Paragraph(_esc(report_subtitle), styles["subtitle"]))

    # 2. Reporting Period & Generation Metadata Strip
    meta_rows = [
        [
            [
                Paragraph("REPORTING PERIOD", styles["meta_label"]),
                Paragraph(f"<b>{_esc(period_label)}</b> ({period.get('days', '—')} days)", styles["meta_val"]),
            ],
            [
                Paragraph("GENERATED ON", styles["meta_label"]),
                Paragraph(_esc(metadata.get("generated_at") or timezone.localtime().strftime("%B %d, %Y %I:%M %p")), styles["meta_val"]),
            ],
            [
                Paragraph("PREPARED BY / SYSTEM", styles["meta_label"]),
                Paragraph(_esc(metadata.get("generated_by") or "FarmPass System"), styles["meta_val"]),
            ],
        ],
    ]
    if metadata.get("data_scope"):
        meta_rows.append(
            [
                [
                    Paragraph("DATASET SCOPE", styles["meta_label"]),
                    Paragraph(_esc(metadata.get("data_scope")), styles["meta_val"]),
                ],
                "",
                "",
            ]
        )

    meta_tbl = Table(meta_rows, colWidths=[CONTENT_W * 0.44, CONTENT_W * 0.28, CONTENT_W * 0.28])
    meta_style = [
        ("BACKGROUND", (0, 0), (-1, -1), SLATE_50),
        ("BOX", (0, 0), (-1, -1), 0.6, SLATE_300),
        ("INNERGRID", (0, 0), (-1, -1), 0.4, SLATE_200),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
    ]
    if len(meta_rows) > 1:
        meta_style.append(("SPAN", (0, 1), (2, 1)))
    meta_tbl.setStyle(TableStyle(meta_style))
    story.append(meta_tbl)
    story.append(Spacer(1, 6))

    section_idx = 1

    # 3. Executive Summary
    exec_summary = report_data.get("executive_summary")
    if exec_summary:
        story.append(Paragraph(f"{section_idx}. Executive Summary", styles["section_num"]))
        story.append(Paragraph(_esc_lines(exec_summary), styles["body"]))
        story.append(Spacer(1, 4))
        section_idx += 1

    # 4. Key Performance Indicators
    kpis = report_data.get("kpis") or []
    if kpis:
        kpi_tbl = _build_kpi_grid(kpis, styles)
        story.append(
            KeepTogether(
                [
                    Paragraph(f"{section_idx}. Key Performance Indicators", styles["section_num"]),
                    kpi_tbl,
                    Spacer(1, 6),
                ]
            )
        )
        section_idx += 1

    # 5. Statistical Charts & Visualizations (2-column compact pairing to prevent awkward page gaps)
    charts = report_data.get("charts") or []
    if charts:
        story.append(Paragraph(f"{section_idx}. Statistical Visualizations", styles["section_num"]))
        gutter = 0.4 * cm
        half_w = (CONTENT_W - gutter) / 2.0

        idx = 0
        while idx < len(charts):
            if idx + 1 < len(charts):
                left_spec = charts[idx]
                right_spec = charts[idx + 1]
                max_h_items = max(
                    len(left_spec.get("data") or []) if left_spec.get("type") == "horizontal_bar" else 0,
                    len(right_spec.get("data") or []) if right_spec.get("type") == "horizontal_bar" else 0,
                )
                pair_h = 5.0 * cm if max_h_items >= 7 else 4.5 * cm

                def _chart_cell(spec, fig_num):
                    cell = [
                        Paragraph(f"Figure {fig_num}: {_esc(spec.get('title') or f'Chart {fig_num}')}", styles["sub_heading"]),
                    ]
                    if spec.get("subtitle"):
                        cell.append(Paragraph(_esc(spec["subtitle"]), styles["caption"]))
                    cell.append(_render_vector_chart(spec, width=half_w, height=pair_h))
                    return cell

                pair_tbl = Table(
                    [[_chart_cell(left_spec, idx + 1), "", _chart_cell(right_spec, idx + 2)]],
                    colWidths=[half_w, gutter, half_w],
                )
                pair_tbl.setStyle(
                    TableStyle(
                        [
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ("LEFTPADDING", (0, 0), (-1, -1), 0),
                            ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                            ("TOPPADDING", (0, 0), (-1, -1), 0),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                        ]
                    )
                )
                story.append(KeepTogether([pair_tbl, Spacer(1, 6)]))
                idx += 2
            else:
                spec = charts[idx]
                block = [
                    Paragraph(f"Figure {idx + 1}: {_esc(spec.get('title') or f'Chart {idx + 1}')}", styles["sub_heading"]),
                ]
                if spec.get("subtitle"):
                    block.append(Paragraph(_esc(spec["subtitle"]), styles["caption"]))
                block.append(_render_vector_chart(spec, width=CONTENT_W))
                block.append(Spacer(1, 6))
                story.append(KeepTogether(block))
                idx += 1
        section_idx += 1

    # 6. Detailed Data Tables & Breakdowns
    tables = report_data.get("tables") or []
    if tables:
        story.append(Paragraph(f"{section_idx}. Detailed Data Breakdowns", styles["section_num"]))
        for tbl_num, table_spec in enumerate(tables, start=1):
            t_title = table_spec.get("title") or f"Table {tbl_num}"
            t_sub = table_spec.get("subtitle") or ""
            story.append(Paragraph(f"Table {tbl_num}: {_esc(t_title)}", styles["sub_heading"]))
            if t_sub:
                story.append(Paragraph(_esc(t_sub), styles["caption"]))
            story.append(_build_data_table(table_spec, styles))
            if table_spec.get("footnote"):
                story.append(Paragraph(_esc(table_spec["footnote"]), styles["footnote"]))
            else:
                story.append(Spacer(1, 8))
        section_idx += 1

    # 7. Trends, Comparisons & Statistical Analysis
    analysis_items = report_data.get("analysis") or []
    if analysis_items:
        story.append(Paragraph(f"{section_idx}. Trends & Statistical Analysis", styles["section_num"]))
        for item in analysis_items:
            if item.get("title"):
                story.append(Paragraph(_esc(item["title"]), styles["sub_heading"]))
            if item.get("body"):
                story.append(Paragraph(_esc_lines(item["body"]), styles["body"]))
        story.append(Spacer(1, 6))
        section_idx += 1

    # 8. Findings & Operational Insights
    findings = [f for f in (report_data.get("findings") or []) if str(f).strip()]
    if findings:
        story.append(Paragraph(f"{section_idx}. Findings & Operational Insights", styles["section_num"]))
        for f_text in findings:
            story.append(Paragraph(f"&bull;&nbsp; {_esc_lines(f_text)}", styles["bullet"]))
        story.append(Spacer(1, 6))
        section_idx += 1

    # 9. Recommendations (only included when supported by actual findings)
    recommendations = [r for r in (report_data.get("recommendations") or []) if str(r).strip()]
    if recommendations:
        story.append(Paragraph(f"{section_idx}. Recommendations", styles["section_num"]))
        for idx, rec in enumerate(recommendations, start=1):
            story.append(Paragraph(f"<b>{idx}.</b>&nbsp; {_esc_lines(rec)}", styles["bullet"]))
        story.append(Spacer(1, 6))
        section_idx += 1

    # 10. Data Sources & Methodology
    methodology = report_data.get("methodology") or {}
    if methodology:
        meth_block = [
            HRFlowable(width="100%", thickness=0.6, color=SLATE_200, spaceBefore=4, spaceAfter=6),
            Paragraph(f"{section_idx}. Data Sources & Methodology", styles["section_num"]),
        ]
        for label, key in (
            ("Data Sources", "data_sources"),
            ("Metric Definitions", "definitions"),
            ("Scope & Data Limitations", "limitations"),
        ):
            items = methodology.get(key) or []
            if items:
                meth_block.append(Paragraph(label, styles["sub_heading"]))
                for entry in items:
                    meth_block.append(Paragraph(f"&bull;&nbsp; {_esc_lines(entry)}", styles["bullet"]))
        story.extend(meth_block)

    footer_ts = timezone.localtime().strftime("%Y-%m-%d %I:%M %p")
    canvas_factory = make_numbered_canvas(
        report_title=report_title,
        date_range_str=period_label,
        footer_text=f"FarmPass Statistical Report ({report_code}) • Generated {footer_ts}",
        primary_color=PRIMARY_GREEN,
    )

    doc.build(story, canvasmaker=canvas_factory)
    buffer.seek(0)
    return buffer
