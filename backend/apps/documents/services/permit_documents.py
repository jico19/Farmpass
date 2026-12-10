import logging
import os
import html
from datetime import timedelta
from io import BytesIO

import qrcode
from django.conf import settings
from django.core.files import File
from django.db import transaction
from django.tasks import task
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    Image as RLImage,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.lib.styles import ParagraphStyle

from apps.documents.pdf_builder import (
    GREEN as PDF_GREEN,
    TEXT_MAIN as PDF_TEXT_MAIN,
    TEXT_MUTED as PDF_TEXT_MUTED,
    BORDER_COLOR as PDF_BORDER_COLOR,
    ACCENT_BG as PDF_ACCENT_BG,
    OFFICIAL_LOGO,
    AGRI_LOGO,
)

from apps.permits.models import (
    IssuedPermit,
    PermitApplication,
    SubmittedDocument,
    ApplicationSignatory,
)

logger = logging.getLogger(__name__)


def _retry_pdf_task(task_fn, task_name, permit_application_id, current_attempt, error, extra_kwargs=None):
    if current_attempt < 3:
        wait_time = 10 * current_attempt
        logger.warning(
            f"Failed to generate {task_name} PDF for {permit_application_id}. "
            f"Retrying in {wait_time}s... (Attempt {current_attempt})"
        )
        task_fn.using(run_after=timezone.now() + timedelta(seconds=wait_time)).enqueue(
            permit_application_id, current_attempt=current_attempt + 1, **(extra_kwargs or {})
        )
    else:
        logger.error(
            f"Max attempts reached for {task_name} PDF generation on application {permit_application_id}: {str(error)}"
        )
        raise error

def format_heads_in_words(n):
    """Convert an integer head count to formal words."""
    if not n or n <= 0:
        return "ZERO"
    ones = ["", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE",
            "TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN",
            "SEVENTEEN", "EIGHTEEN", "NINETEEN"]
    tens = ["", "", "TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"]

    def convert_chunk(num):
        res = []
        if num >= 100:
            res.append(ones[num // 100] + " HUNDRED")
            num %= 100
        if 0 < num < 20:
            res.append(ones[num])
        elif num >= 20:
            t = tens[num // 10]
            o = ones[num % 10]
            res.append(f"{t}-{o}" if o else t)
        return " ".join(res)

    parts = []
    if n >= 1000000:
        parts.append(f"{convert_chunk(n // 1000000)} MILLION")
        n %= 1000000
    if n >= 1000:
        parts.append(f"{convert_chunk(n // 1000)} THOUSAND")
        n %= 1000
    if n > 0:
        parts.append(convert_chunk(n))
    return " ".join(parts).strip()


def render_permit_pdf_buffer(ctx):
    """
    Render a redesigned Modern Official Security Pass Livestock Transport Permit
    as a ReportLab Platypus PDF BytesIO buffer.
    """
    PRIMARY_GREEN = colors.HexColor("#166534")
    DARK_GREEN = colors.HexColor("#14532d")
    MINT_TINT = colors.HexColor("#f0fdf4")
    MINT_TEXT = colors.HexColor("#dcfce7")
    SLATE_900 = colors.HexColor("#0f172a")
    SLATE_700 = colors.HexColor("#334155")
    SLATE_500 = colors.HexColor("#64748b")
    SLATE_300 = colors.HexColor("#cbd5e1")
    SLATE_200 = colors.HexColor("#e2e8f0")
    SLATE_100 = colors.HexColor("#f1f5f9")
    SLATE_50 = colors.HexColor("#f8fafc")
    TABLE_HDR_BG = colors.HexColor("#1e293b")
    WATERMARK_COLOR = colors.HexColor("#f1f5f9")

    CONTENT_W = A4[0] - 2.8 * cm  # 18.2 cm inside 1.4 cm left/right margins
    generated_ts = ctx.get("generated_ts") or timezone.localtime().strftime("%Y-%m-%d %I:%M:%S %p")

    def _draw_permit_chrome(canv, doc):
        canv.saveState()
        w, h = A4

        # Subtle diagonal security watermark behind content
        canv.saveState()
        canv.translate(w / 2, h / 2)
        canv.rotate(34)
        canv.setFont("Helvetica-Bold", 34)
        canv.setFillColor(WATERMARK_COLOR)
        canv.drawCentredString(0, 12, "OFFICIAL TRANSPORT PASS")
        canv.setFont("Helvetica-Bold", 18)
        canv.drawCentredString(0, -16, "MUNICIPALITY OF SARIAYA • MAO")
        canv.restoreState()

        # Outer forest-green frame + inner hairline frame
        canv.setStrokeColor(PRIMARY_GREEN)
        canv.setLineWidth(1.25)
        canv.rect(0.9 * cm, 0.9 * cm, w - 1.8 * cm, h - 1.8 * cm, fill=False, stroke=True)

        canv.setStrokeColor(SLATE_300)
        canv.setLineWidth(0.45)
        canv.rect(1.06 * cm, 1.06 * cm, w - 2.12 * cm, h - 2.12 * cm, fill=False, stroke=True)

        # Micro-footer
        canv.setStrokeColor(SLATE_200)
        canv.setLineWidth(0.5)
        canv.line(1.4 * cm, 1.42 * cm, w - 1.4 * cm, 1.42 * cm)

        canv.setFont("Helvetica", 6.5)
        canv.setFillColor(SLATE_500)
        canv.drawString(
            1.4 * cm,
            1.18 * cm,
            f"FarmPass Electronic Livestock Clearance System • Municipality of Sariaya • Generated {generated_ts}",
        )
        canv.drawRightString(
            w - 1.4 * cm,
            1.18 * cm,
            "Computer-generated clearance. Any alteration, tampering, or erasure voids this permit.",
        )
        canv.restoreState()

    def _esc(val):
        return html.escape("" if val is None else str(val))

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=1.4 * cm,
        rightMargin=1.4 * cm,
        topMargin=1.3 * cm,
        bottomMargin=1.65 * cm,
        title=f"Livestock Transport Permit {ctx['permit_number']}",
        author="Office of the Municipal Agriculturist — Sariaya, Quezon",
    )

    # Typography styles
    st_inst_sub = ParagraphStyle("PInstSub", fontName="Helvetica", fontSize=7.5, leading=9.5, textColor=SLATE_500, alignment=1)
    st_inst_main = ParagraphStyle("PInstMain", fontName="Helvetica-Bold", fontSize=9.5, leading=11.5, textColor=SLATE_900, alignment=1)
    st_inst_office = ParagraphStyle("PInstOff", fontName="Helvetica-Bold", fontSize=10.5, leading=12.5, textColor=PRIMARY_GREEN, alignment=1)

    st_banner_title = ParagraphStyle("PBannerTitle", fontName="Helvetica-Bold", fontSize=13.5, leading=16, textColor=colors.white)
    st_banner_sub = ParagraphStyle("PBannerSub", fontName="Helvetica", fontSize=7, leading=9, textColor=MINT_TEXT)
    st_status_badge = ParagraphStyle("PStatusBadge", fontName="Helvetica-Bold", fontSize=7.5, leading=9.5, textColor=colors.white, alignment=1)

    st_ref_lbl = ParagraphStyle("PRefLbl", fontName="Helvetica-Bold", fontSize=6.5, leading=8, textColor=SLATE_500, alignment=1)
    st_ref_num = ParagraphStyle("PRefNum", fontName="Courier-Bold", fontSize=11.5, leading=13.5, textColor=PRIMARY_GREEN, alignment=1)
    st_ref_dark = ParagraphStyle("PRefDark", fontName="Helvetica-Bold", fontSize=9.5, leading=11.5, textColor=SLATE_900, alignment=1)
    st_ref_green = ParagraphStyle("PRefGreen", fontName="Helvetica-Bold", fontSize=9.5, leading=11.5, textColor=PRIMARY_GREEN, alignment=1)

    st_sec_hdr = ParagraphStyle("PSecHdr", fontName="Helvetica-Bold", fontSize=7.5, leading=9.5, textColor=PRIMARY_GREEN)
    st_field_lbl = ParagraphStyle("PFieldLbl", fontName="Helvetica-Bold", fontSize=6.5, leading=8, textColor=SLATE_500)
    st_field_val = ParagraphStyle("PFieldVal", fontName="Helvetica-Bold", fontSize=8.5, leading=10.5, textColor=SLATE_900, wordWrap="CJK")
    st_field_norm = ParagraphStyle("PFieldNorm", fontName="Helvetica", fontSize=8.2, leading=10.2, textColor=SLATE_900, wordWrap="CJK")

    st_tbl_hdr_l = ParagraphStyle("PTblHdrL", fontName="Helvetica-Bold", fontSize=7, leading=9, textColor=colors.white, alignment=0)
    st_tbl_hdr_r = ParagraphStyle("PTblHdrR", fontName="Helvetica-Bold", fontSize=7, leading=9, textColor=colors.white, alignment=2)
    st_tbl_cell_l = ParagraphStyle("PTblCellL", fontName="Helvetica", fontSize=7.5, leading=9.5, textColor=SLATE_900, alignment=0)
    st_tbl_cell_r = ParagraphStyle("PTblCellR", fontName="Helvetica", fontSize=7.5, leading=9.5, textColor=SLATE_900, alignment=2)
    st_tbl_tot_l = ParagraphStyle("PTblTotL", fontName="Helvetica-Bold", fontSize=7.5, leading=9.5, textColor=SLATE_900, alignment=0)
    st_tbl_tot_r = ParagraphStyle("PTblTotR", fontName="Helvetica-Bold", fontSize=7.5, leading=9.5, textColor=PRIMARY_GREEN, alignment=2)
    st_words = ParagraphStyle("PWords", fontName="Helvetica-Bold", fontSize=7.5, leading=9.5, textColor=SLATE_700)

    st_qr_title = ParagraphStyle("PQRTitle", fontName="Helvetica-Bold", fontSize=8.5, leading=10.5, textColor=SLATE_900)
    st_qr_body = ParagraphStyle("PQRBody", fontName="Helvetica", fontSize=7.2, leading=9.5, textColor=SLATE_500)
    st_qr_token = ParagraphStyle("PQRToken", fontName="Courier-Bold", fontSize=7.8, leading=9.8, textColor=PRIMARY_GREEN)

    st_attest = ParagraphStyle("PAttest", fontName="Helvetica-Oblique", fontSize=7.3, leading=9.5, textColor=SLATE_700, alignment=1)
    st_sig_meta_hdr = ParagraphStyle("PSigMetaH", fontName="Helvetica-Bold", fontSize=7.2, leading=9.5, textColor=SLATE_700)
    st_sig_meta = ParagraphStyle("PSigMeta", fontName="Helvetica", fontSize=7, leading=9.5, textColor=SLATE_500)
    st_sig_name = ParagraphStyle("PSigName", fontName="Helvetica-Bold", fontSize=9.5, leading=11.5, textColor=SLATE_900, alignment=1)
    st_sig_role = ParagraphStyle("PSigRole", fontName="Helvetica", fontSize=7.5, leading=9.5, textColor=SLATE_500, alignment=1)

    story = []

    # 1. Institutional Masthead
    logo_sz = 1.55 * cm
    left_logo = RLImage(OFFICIAL_LOGO, width=logo_sz, height=logo_sz) if os.path.exists(OFFICIAL_LOGO) else ""
    right_logo = RLImage(AGRI_LOGO, width=logo_sz, height=logo_sz) if os.path.exists(AGRI_LOGO) else ""
    masthead = Table(
        [
            [
                left_logo,
                [
                    Paragraph("Republic of the Philippines • Province of Quezon", st_inst_sub),
                    Paragraph("MUNICIPALITY OF SARIAYA", st_inst_main),
                    Paragraph("OFFICE OF THE MUNICIPAL AGRICULTURIST", st_inst_office),
                ],
                right_logo,
            ]
        ],
        colWidths=[2.0 * cm, CONTENT_W - 4.0 * cm, 2.0 * cm],
    )
    masthead.setStyle(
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
    story.append(masthead)

    # 2. Forest-Green Security Identity Banner
    badge_tbl = Table(
        [[Paragraph("CLEARED FOR MOVEMENT", st_status_badge)]],
        colWidths=[4.2 * cm],
    )
    badge_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), DARK_GREEN),
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#86efac")),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    banner = Table(
        [
            [
                [
                    Paragraph("LIVESTOCK TRANSPORT PERMIT", st_banner_title),
                    Paragraph("OFFICIAL LIVESTOCK MOVEMENT CLEARANCE &amp; MANIFEST", st_banner_sub),
                ],
                badge_tbl,
            ]
        ],
        colWidths=[CONTENT_W - 4.6 * cm, 4.6 * cm],
    )
    banner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), PRIMARY_GREEN),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (1, 0), (1, 0), "RIGHT"),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(banner)

    # 3. 3-Column Identity Strip (Permit #, Date Issued, Valid Until)
    id_strip = Table(
        [
            [
                [Paragraph("PERMIT NUMBER", st_ref_lbl), Paragraph(_esc(ctx["permit_number"]), st_ref_num)],
                [Paragraph("DATE ISSUED", st_ref_lbl), Paragraph(_esc(ctx["date_issued_str"]), st_ref_dark)],
                [Paragraph("VALID UNTIL", st_ref_lbl), Paragraph(_esc(ctx["valid_until_str"]), st_ref_green)],
            ]
        ],
        colWidths=[CONTENT_W * 0.36, CONTENT_W * 0.32, CONTENT_W * 0.32],
    )
    id_strip.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SLATE_50),
                ("BOX", (0, 0), (-1, -1), 0.6, SLATE_300),
                ("LINEBEFORE", (1, 0), (2, 0), 0.5, SLATE_200),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(id_strip)
    story.append(Spacer(1, 7))

    # 4. Section I: Permittee, Route & Carrier Specifications
    carrier_str = (
        f"Plate: {_esc(ctx['plate_number'])}  |  Reg #: {_esc(ctx['carrier_reg'])}"
        if ctx["plate_number"] != "Not on file" or ctx["carrier_reg"] != "Not on file"
        else "Not on file"
    )
    route_tbl = Table(
        [
            [Paragraph("I. PERMITTEE, ROUTE &amp; CARRIER SPECIFICATIONS", st_sec_hdr), ""],
            [
                [Paragraph("REGISTERED PERMITTEE (FARMER)", st_field_lbl), Paragraph(_esc(ctx["farmer_name"]), st_field_val)],
                [Paragraph("SYSTEM APPLICATION ID", st_field_lbl), Paragraph(_esc(ctx["application_id"]), st_field_val)],
            ],
            [
                [Paragraph("FINAL DESTINATION ADDRESS", st_field_lbl), Paragraph(_esc(ctx["destination"]), st_field_norm)],
                [Paragraph("SCHEDULED TRANSPORT DATE", st_field_lbl), Paragraph(_esc(ctx["transport_date_str"]), st_field_val)],
            ],
            [
                [Paragraph("AUTHORIZED PURPOSE", st_field_lbl), Paragraph(_esc(ctx["purpose"]), st_field_norm)],
                [Paragraph("TRANSPORT CARRIER / VEHICLE", st_field_lbl), Paragraph(carrier_str, st_field_norm)],
            ],
        ],
        colWidths=[CONTENT_W * 0.54, CONTENT_W * 0.46],
    )
    route_tbl.setStyle(
        TableStyle(
            [
                ("SPAN", (0, 0), (1, 0)),
                ("BACKGROUND", (0, 0), (1, 0), MINT_TINT),
                ("LINEBEFORE", (0, 0), (0, 0), 2.5, PRIMARY_GREEN),
                ("BOX", (0, 0), (-1, -1), 0.5, SLATE_300),
                ("INNERGRID", (0, 1), (-1, -1), 0.4, SLATE_200),
                ("LINEBELOW", (0, 0), (1, 0), 0.5, SLATE_200),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(route_tbl)
    story.append(Spacer(1, 7))

    # 5. Section II: Per-Origin Livestock Consignment Manifest Table
    manifest_hdr_bar = Table(
        [[Paragraph("II. LIVESTOCK CONSIGNMENT MANIFEST (BY ORIGIN BARANGAY)", st_sec_hdr)]],
        colWidths=[CONTENT_W],
    )
    manifest_hdr_bar.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), MINT_TINT),
                ("LINEBEFORE", (0, 0), (0, 0), 2.5, PRIMARY_GREEN),
                ("BOX", (0, 0), (-1, -1), 0.5, SLATE_300),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(manifest_hdr_bar)

    m_cols = [
        CONTENT_W * 0.30,
        CONTENT_W * 0.10,
        CONTENT_W * 0.10,
        CONTENT_W * 0.10,
        CONTENT_W * 0.10,
        CONTENT_W * 0.10,
        CONTENT_W * 0.09,
        CONTENT_W * 0.11,
    ]
    manifest_matrix = [
        [
            Paragraph("Origin Barangay", st_tbl_hdr_l),
            Paragraph("Fattener", st_tbl_hdr_r),
            Paragraph("Grower", st_tbl_hdr_r),
            Paragraph("Starter", st_tbl_hdr_r),
            Paragraph("Inahin", st_tbl_hdr_r),
            Paragraph("Barako", st_tbl_hdr_r),
            Paragraph("Bulaw", st_tbl_hdr_r),
            Paragraph("Subtotal", st_tbl_hdr_r),
        ]
    ]
    for row in ctx["origin_rows"]:
        manifest_matrix.append(
            [
                Paragraph(_esc(row["barangay"]), st_tbl_cell_l),
                Paragraph(f"{row['fattener']:,}", st_tbl_cell_r),
                Paragraph(f"{row['grower']:,}", st_tbl_cell_r),
                Paragraph(f"{row['starter']:,}", st_tbl_cell_r),
                Paragraph(f"{row['inahin']:,}", st_tbl_cell_r),
                Paragraph(f"{row['barako']:,}", st_tbl_cell_r),
                Paragraph(f"{row['bulaw']:,}", st_tbl_cell_r),
                Paragraph(f"<b>{row['total']:,}</b>", st_tbl_cell_r),
            ]
        )
    tot = ctx["totals"]
    manifest_matrix.append(
        [
            Paragraph(f"GRAND TOTAL ({len(ctx['origin_rows'])} Origin{'s' if len(ctx['origin_rows']) != 1 else ''})", st_tbl_tot_l),
            Paragraph(f"{tot['fattener']:,}", st_tbl_tot_l if False else st_tbl_tot_r),
            Paragraph(f"{tot['grower']:,}", st_tbl_tot_r),
            Paragraph(f"{tot['starter']:,}", st_tbl_tot_r),
            Paragraph(f"{tot['inahin']:,}", st_tbl_tot_r),
            Paragraph(f"{tot['barako']:,}", st_tbl_tot_r),
            Paragraph(f"{tot['bulaw']:,}", st_tbl_tot_r),
            Paragraph(f"{tot['total']:,} HEADS", st_tbl_tot_r),
        ]
    )

    manifest_tbl = Table(manifest_matrix, colWidths=m_cols, repeatRows=1)
    manifest_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), TABLE_HDR_BG),
                ("BACKGROUND", (0, -1), (-1, -1), SLATE_100),
                ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, SLATE_50]),
                ("BOX", (0, 0), (-1, -1), 0.5, SLATE_300),
                ("LINEBELOW", (0, 0), (-1, 0), 1.0, PRIMARY_GREEN),
                ("LINEBELOW", (0, 1), (-1, -2), 0.35, SLATE_200),
                ("LINEABOVE", (0, -1), (-1, -1), 0.9, SLATE_700),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(manifest_tbl)

    words_bar = Table(
        [[Paragraph(f"TOTAL IN WORDS: &nbsp;<font color='#166534'>{_esc(ctx['in_words_str'])}</font>", st_words)]],
        colWidths=[CONTENT_W],
    )
    words_bar.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), SLATE_50),
                ("BOX", (0, 0), (-1, -1), 0.5, SLATE_300),
                ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(words_bar)
    story.append(Spacer(1, 7))

    # 6. Section III: Linked Regulatory Clearances Strip
    ref_strip = Table(
        [
            [Paragraph("III. LINKED REGULATORY CLEARANCES &amp; PAYMENT REFERENCE", st_sec_hdr), "", ""],
            [
                [Paragraph("ANIMAL INSPECTION CERT (AIC #)", st_field_lbl), Paragraph(_esc(ctx["aic_number"]), st_field_val)],
                [Paragraph("MAO ASF-FREE CERTIFICATE #", st_field_lbl), Paragraph(_esc(ctx["mao_cert_number"]), st_field_val)],
                [Paragraph("PAYMENT / OFFICIAL RECEIPT", st_field_lbl), Paragraph(_esc(ctx["payment_ref"]), st_field_val)],
            ],
        ],
        colWidths=[CONTENT_W * 0.30, CONTENT_W * 0.38, CONTENT_W * 0.32],
    )
    ref_strip.setStyle(
        TableStyle(
            [
                ("SPAN", (0, 0), (2, 0)),
                ("BACKGROUND", (0, 0), (2, 0), MINT_TINT),
                ("LINEBEFORE", (0, 0), (0, 0), 2.5, PRIMARY_GREEN),
                ("BACKGROUND", (0, 1), (-1, 1), SLATE_50),
                ("BOX", (0, 0), (-1, -1), 0.5, SLATE_300),
                ("INNERGRID", (0, 1), (-1, 1), 0.4, SLATE_200),
                ("LINEBELOW", (0, 0), (2, 0), 0.5, SLATE_200),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(ref_strip)
    story.append(Spacer(1, 7))

    # 7. Section IV: Digital Security & Checkpoint QR Verification Dock
    qr = qrcode.QRCode(version=1, box_size=10, border=3)
    qr.add_data(ctx["qr_url"])
    qr.make(fit=True)
    qr_img = qr.make_image(fill_color="black", back_color="white")
    qr_buf = BytesIO()
    qr_img.save(qr_buf, format="PNG")
    qr_buf.seek(0)
    qr_rl_img = RLImage(qr_buf, width=3.1 * cm, height=3.1 * cm)

    qr_dock = Table(
        [
            [Paragraph("IV. DIGITAL SECURITY &amp; CHECKPOINT QR VERIFICATION", st_sec_hdr), ""],
            [
                qr_rl_img,
                [
                    Paragraph("SECURE FIELD INSPECTION QR VERIFICATION", st_qr_title),
                    Spacer(1, 2),
                    Paragraph(
                        "This permit is registered in the FarmPass municipal livestock transport tracking registry. "
                        "Authorized Checkpoint Officers, Police, and Abattoir Inspectors must scan this QR code using "
                        "the FarmPass Inspector App to authenticate live validity and manifest details.",
                        st_qr_body,
                    ),
                    Spacer(1, 4),
                    Paragraph(f"<b>VERIFICATION TOKEN:</b> {_esc(ctx['qr_token'])}", st_qr_token),
                ],
            ],
        ],
        colWidths=[3.7 * cm, CONTENT_W - 3.7 * cm],
    )
    qr_dock.setStyle(
        TableStyle(
            [
                ("SPAN", (0, 0), (1, 0)),
                ("BACKGROUND", (0, 0), (1, 0), MINT_TINT),
                ("LINEBEFORE", (0, 0), (0, 0), 2.5, PRIMARY_GREEN),
                ("BACKGROUND", (0, 1), (-1, 1), SLATE_50),
                ("BOX", (0, 0), (-1, -1), 0.5, SLATE_300),
                ("LINEBEFORE", (1, 1), (1, 1), 0.5, SLATE_200),
                ("LINEBELOW", (0, 0), (1, 0), 0.5, SLATE_200),
                ("ALIGN", (0, 1), (0, 1), "CENTER"),
                ("VALIGN", (0, 1), (-1, 1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(KeepTogether([qr_dock, Spacer(1, 7)]))

    # 8. Section V: Official Attestation & Signatory Block
    attest_p = Paragraph(
        "This certifies that the livestock movement specified herein has complied with municipal animal welfare guidelines, "
        "veterinary quarantine health clearances, and local transport ordinances of the Municipality of Sariaya, Province of Quezon.",
        st_attest,
    )
    sig_line = Table([[""]], colWidths=[7.6 * cm], rowHeights=[1])
    sig_line.setStyle(
        TableStyle(
            [
                ("LINEABOVE", (0, 0), (-1, -1), 0.8, SLATE_900),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    sig_block = Table(
        [
            [
                [
                    Paragraph("OFFICIAL MUNICIPAL CLEARANCE", st_sig_meta_hdr),
                    Paragraph(f"Electronic Authorization Ref: #{int(ctx['application_pk']):05d}", st_sig_meta),
                    Paragraph(f"Certified Issued: {_esc(ctx['date_issued_str'])}", st_sig_meta),
                    Paragraph("Valid strictly within stated validity window.", st_sig_meta),
                ],
                [
                    Spacer(1, 16),
                    sig_line,
                    Spacer(1, 3),
                    Paragraph(_esc(ctx["oic_name"].upper()), st_sig_name),
                    Paragraph(_esc(ctx["oic_title"]), st_sig_role),
                    Paragraph("Office of the Municipal Agriculturist — Sariaya, Quezon", st_sig_role),
                ],
            ]
        ],
        colWidths=[CONTENT_W * 0.48, CONTENT_W * 0.52],
    )
    sig_block.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "BOTTOM"),
                ("ALIGN", (1, 0), (1, 0), "CENTER"),
                ("LEFTPADDING", (0, 0), (-1, -1), 2),
                ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(KeepTogether([attest_p, Spacer(1, 5), sig_block]))

    doc.build(story, onFirstPage=_draw_permit_chrome, onLaterPages=_draw_permit_chrome)
    buffer.seek(0)
    return buffer


@task()
def generate_permit_pdf(permit_application_id, current_attempt=1):
    """
    Background task to generate the redesigned Modern Official Security Pass
    Livestock Transport Permit PDF.
    """
    try:
        with transaction.atomic():
            application = (
                PermitApplication.objects.select_related("farmer", "issued_permit")
                .prefetch_related("origins__barangay")
                .get(pk=permit_application_id)
            )
            issued_permit = application.issued_permit
            origins = list(application.origins.all())

            origin_rows = []
            totals = {
                "fattener": 0,
                "grower": 0,
                "starter": 0,
                "inahin": 0,
                "barako": 0,
                "bulaw": 0,
                "total": 0,
            }
            for o in origins:
                row = {
                    "barangay": o.barangay.name,
                    "fattener": o.fattener or 0,
                    "grower": o.grower or 0,
                    "starter": o.starter or 0,
                    "inahin": o.inahin or 0,
                    "barako": o.barako or 0,
                    "bulaw": o.bulaw or 0,
                    "total": o.number_of_pigs or 0,
                }
                origin_rows.append(row)
                for key in totals:
                    totals[key] += row[key]

            # Carrier details from OCR-extracted transport_carrier_reg if present
            transport_carrier_doc = SubmittedDocument.objects.filter(
                origin__application=application,
                document_type="transport_carrier_reg",
            ).first()
            carrier_data = {}
            if transport_carrier_doc and hasattr(transport_carrier_doc, "ocr"):
                ocr = transport_carrier_doc.ocr
                carrier_data = {**(ocr.extracted_field or {}), **(ocr.overridden_fields or {})}

            plate_number = carrier_data.get("plate_no") or "Not on file"
            carrier_reg = (
                carrier_data.get("license_number")
                or carrier_data.get("registration_number")
                or "Not on file"
            )

            # Linked regulatory clearances & payment reference
            aic_number = issued_permit.aic_number or application.aic_number or "Not yet issued"
            mao_cert_number = (
                issued_permit.mao_certificate_number
                or application.mao_certificate_number
                or "Not yet issued"
            )
            payment_history = getattr(issued_permit, "payment_history", None)
            or_num = payment_history.or_number if payment_history and payment_history.or_number else ""
            if issued_permit.is_paid and or_num:
                payment_ref = f"PAID (OR #{or_num})"
            elif issued_permit.is_paid:
                payment_ref = "PAID"
            else:
                payment_ref = "PENDING PAYMENT"

            # Signatory config — resolved per application/document type
            from apps.permits.services.signatory import resolve_signatory
            oic_name, oic_title = resolve_signatory(
                application, ApplicationSignatory.DocumentType.PERMIT
            )

            farmer_name = (
                application.farmer.get_full_name() or application.farmer.username
            ).upper()
            date_issued_str = (
                issued_permit.date_issued.strftime("%B %d, %Y")
                if issued_permit.date_issued
                else timezone.now().strftime("%B %d, %Y")
            )
            valid_until_str = (
                issued_permit.valid_until.strftime("%B %d, %Y")
                if issued_permit.valid_until
                else "N/A"
            )
            transport_date_str = (
                application.transport_date.strftime("%B %d, %Y")
                if application.transport_date
                else "N/A"
            )
            in_words_str = f"{format_heads_in_words(totals['total'])} ({totals['total']:,}) HEADS ONLY"

            buffer = render_permit_pdf_buffer(
                {
                    "permit_number": issued_permit.permit_number,
                    "application_id": application.application_id,
                    "application_pk": application.pk,
                    "farmer_name": farmer_name,
                    "destination": application.destination or "N/A",
                    "transport_date_str": transport_date_str,
                    "purpose": application.purpose or "Livestock Trade / Transport",
                    "date_issued_str": date_issued_str,
                    "valid_until_str": valid_until_str,
                    "plate_number": plate_number,
                    "carrier_reg": carrier_reg,
                    "origin_rows": origin_rows,
                    "totals": totals,
                    "in_words_str": in_words_str,
                    "aic_number": aic_number,
                    "mao_cert_number": mao_cert_number,
                    "payment_ref": payment_ref,
                    "qr_url": f"{settings.FRONTEND_URL}/inspector/verify/{issued_permit.qr_token}",
                    "qr_token": str(issued_permit.qr_token),
                    "oic_name": oic_name,
                    "oic_title": oic_title,
                }
            )

            filename = f"PERMIT_{issued_permit.permit_number}.pdf"

            application.is_issued = True
            application.issued_at = timezone.now()
            application.save()

            issued_permit.permit_pdf.save(filename, File(buffer), save=True)
            logger.info(
                f"Successfully generated redesigned PDF for application {permit_application_id}"
            )

            return f"PDF Generated: {filename}"

    except PermitApplication.DoesNotExist:
        logger.error(f"PermitApplication {permit_application_id} not found.")
    except Exception as e:
        _retry_pdf_task(generate_permit_pdf, "permit", permit_application_id, current_attempt, e)

@task()
def generate_aic_pdf(permit_application_id, current_attempt=1, issued_by_user_id=None):
    """
    Background task to generate a professional PDF Animal Inspection Certificate (AIC).
    Populates fields from OCR-extracted Handler's License and Transport Carrier Accreditation.
    """
    try:
        with transaction.atomic():
            application = (
                PermitApplication.objects.select_related("farmer")
                .prefetch_related("origins__barangay")
                .get(pk=permit_application_id)
            )
            issued_permit = getattr(application, "issued_permit", None)

            # Ensure AIC number and issue timestamp on application
            if not application.aic_number:
                from apps.permits.services.numbers import get_aic_number
                application.aic_number = get_aic_number(application)
                application.aic_issued_at = timezone.now()
                application.save(update_fields=["aic_number", "aic_issued_at"])
            elif not application.aic_issued_at:
                application.aic_issued_at = timezone.now()
                application.save(update_fields=["aic_issued_at"])

            if issued_permit and not issued_permit.aic_number:
                issued_permit.aic_number = application.aic_number
                issued_permit.save(update_fields=["aic_number"])
            
            # 1. Fetch config or use defaults
            # Signatory config — resolved per application/document type
            from apps.permits.services.signatory import resolve_signatory
            oic_name, oic_title = resolve_signatory(
                application, ApplicationSignatory.DocumentType.AIC
            )
            
            # 2. Get OCR documents data
            handlers_license_doc = SubmittedDocument.objects.filter(
                origin__application=application,
                document_type='handlers_license'
            ).first()

            transport_carrier_doc = SubmittedDocument.objects.filter(
                origin__application=application,
                document_type='transport_carrier_reg'
            ).first()

            handlers_data = {}
            if handlers_license_doc and hasattr(handlers_license_doc, 'ocr'):
                ocr = handlers_license_doc.ocr
                handlers_data = {**(ocr.extracted_field or {}), **(ocr.overridden_fields or {})}

            carrier_data = {}
            if transport_carrier_doc and hasattr(transport_carrier_doc, 'ocr'):
                ocr = transport_carrier_doc.ocr
                carrier_data = {**(ocr.extracted_field or {}), **(ocr.overridden_fields or {})}

            # 3. Aggregate origins data
            origins = application.origins.all()
            total_pigs = sum(o.number_of_pigs for o in origins)
            
            # Classifications
            is_breeder = any(o.inahin > 0 or o.barako > 0 for o in origins)
            is_grower = any(o.grower > 0 for o in origins)
            is_slaughter = any(o.fattener > 0 for o in origins)
            
            class_str = []
            if is_breeder: class_str.append("Breeder")
            if is_grower: class_str.append("Grower")
            if is_slaughter: class_str.append("Slaughter Animal")
            if not class_str: class_str.append("Slaughter Animal")
            
            # Gather shipper name/address
            shipper_name = (
                handlers_data.get('name_of_applicant') or 
                carrier_data.get('name_of_applicant') or 
                application.farmer.get_full_name() or 
                application.farmer.username
            ).upper()
            
            shipper_address = (
                handlers_data.get('address') or 
                carrier_data.get('address') or 
                "SARIAYA, QUEZON"
            ).upper()

            # Gather license details
            handlers_lic = handlers_data.get('registration_number') or handlers_data.get('license_number') or "N/A"
            handlers_expiry = handlers_data.get('date_of_expiration') or "N/A"
            
            carrier_acc = carrier_data.get('license_number') or carrier_data.get('registration_number') or "N/A"
            carrier_expiry = carrier_data.get('date_of_expiration') or "N/A"
            
            plate_number = carrier_data.get('plate_no') or "N/A"
            cp_number = application.farmer.phone_no or handlers_data.get('cp_no') or "N/A"
            
            origin_barangays = ", ".join(o.barangay.name for o in origins).upper()
            destination = application.destination.upper()
            company_address = carrier_data.get('address') or "N/A"
            
            # Or number and date
            or_num = "N/A"
            if issued_permit and hasattr(issued_permit, 'payment_history') and issued_permit.payment_history and issued_permit.payment_history.or_number:
                or_num = issued_permit.payment_history.or_number
                
            # Processed by
            issuer = None
            if issued_by_user_id:
                from django.contrib.auth import get_user_model
                User = get_user_model()
                issuer = User.objects.filter(pk=issued_by_user_id).first()
            elif issued_permit and issued_permit.issued_by:
                issuer = issued_permit.issued_by
            else:
                from apps.api.models import AuditTrail
                review_audit = AuditTrail.objects.filter(
                    what_performed__icontains=f"Application #{application.application_id}"
                ).order_by("-when_performed").first()
                if review_audit and review_audit.who_performed:
                    issuer = review_audit.who_performed

            processed_by = (
                issuer.get_full_name() or issuer.username if issuer else "MUNICIPAL AGRICULTURIST STAFF"
            ).upper()

            buffer = BytesIO()
            p = canvas.Canvas(buffer, pagesize=A4)
            width, height = A4

            # --- Layout & Styling ---
            PRIMARY_GREEN, TEXT_MAIN, TEXT_MUTED, BORDER_COLOR, ACCENT_BG = (
                PDF_GREEN, PDF_TEXT_MAIN, PDF_TEXT_MUTED, PDF_BORDER_COLOR, PDF_ACCENT_BG
            )

            # 1. Outer Border
            p.setFillColor(colors.white)
            p.rect(0, 0, width, height, fill=True, stroke=False)
            p.setStrokeColor(BORDER_COLOR)
            p.setLineWidth(1)
            p.rect(1.0 * cm, 1.0 * cm, width - 2.0 * cm, height - 2.0 * cm, fill=False, stroke=True)

            # 2. Header Logos & Text
            logo_size = 2.2 * cm
            if os.path.exists(OFFICIAL_LOGO):
                p.drawImage(OFFICIAL_LOGO, 1.5 * cm, height - 3.8 * cm, width=logo_size, height=logo_size, mask="auto")
            if os.path.exists(AGRI_LOGO):
                p.drawImage(AGRI_LOGO, width - 1.5 * cm - logo_size, height - 3.8 * cm, width=logo_size, height=logo_size, mask="auto")

            p.setFillColor(TEXT_MUTED)
            p.setFont("Helvetica", 9.5)
            p.drawCentredString(width / 2, height - 1.5 * cm, "Republic of the Philippines")
            p.drawCentredString(width / 2, height - 2.0 * cm, "Region IV-A (CALABARZON)")
            p.drawCentredString(width / 2, height - 2.5 * cm, "Province of Quezon")
            p.setFont("Helvetica-Bold", 11)
            p.setFillColor(TEXT_MAIN)
            p.drawCentredString(width / 2, height - 3.0 * cm, "MUNICIPALITY OF SARIAYA")

            p.setStrokeColor(PRIMARY_GREEN)
            p.setLineWidth(1.5)
            p.line(1.5 * cm, height - 3.8 * cm, width - 1.5 * cm, height - 3.8 * cm)

            # Title
            p.setFont("Helvetica-Bold", 12)
            p.setFillColor(TEXT_MUTED)
            p.drawCentredString(width / 2, height - 4.4 * cm, "OFFICE OF THE MUNICIPAL AGRICULTURIST")
            p.setFont("Helvetica-Bold", 16)
            p.setFillColor(PRIMARY_GREEN)
            p.drawCentredString(width / 2, height - 5.1 * cm, "ANIMAL INSPECTION CERTIFICATE")

            # 3. Certification Body Text
            p.setFillColor(TEXT_MAIN)
            p.setFont("Helvetica", 9.5)
            body_text = (
                "This is to certify that the following animals described below were found to be apparently healthy "
                "at the time of inspection. Furthermore, the animals are from areas where there are no reported "
                "outbreaks of animal diseases and will be transported in appropriately sanitized and accredited transport vehicle."
            )
            style = ParagraphStyle('AICBody', fontName='Helvetica', fontSize=9, leading=13, textColor=TEXT_MAIN)
            p_body = Paragraph(body_text, style)
            p_body.wrapOn(p, width - 3.0 * cm, 3 * cm)
            p_body.drawOn(p, 1.5 * cm, height - 6.7 * cm)

            current_y = height - 7.0 * cm

            def start_continuation_page():
                p.showPage()
                p.setStrokeColor(BORDER_COLOR)
                p.setLineWidth(1)
                p.rect(1.0 * cm, 1.0 * cm, width - 2.0 * cm, height - 2.0 * cm)
                p.setFillColor(PRIMARY_GREEN)
                p.setFont("Helvetica-Bold", 10)
                p.drawString(1.5 * cm, height - 1.8 * cm, "ANIMAL INSPECTION CERTIFICATE (CONTINUED)")
                p.setFillColor(TEXT_MUTED)
                p.setFont("Helvetica", 8)
                p.drawString(1.5 * cm, height - 2.3 * cm, f"AIC No. {application.aic_number}")
                return height - 3.0 * cm

            def draw_paginated_table(table, top):
                # Canvas tables need explicit pagination, including rows whose
                # wrapped contents are taller than the remaining page space.
                while True:
                    available_height = top - 1.5 * cm
                    _, table_height = table.wrapOn(p, width - 3.0 * cm, available_height)
                    if table_height <= available_height:
                        table.drawOn(p, 1.5 * cm, top - table_height)
                        return top - table_height
                    parts = table.splitOn(p, width - 3.0 * cm, available_height)
                    if parts:
                        first, table = parts
                        _, part_height = first.wrapOn(p, width - 3.0 * cm, available_height)
                        first.drawOn(p, 1.5 * cm, top - part_height)
                    top = start_continuation_page()

            in_words_str = f"{format_heads_in_words(total_pigs)} HEADS ONLY"
            
            details_data = [
                [
                    Paragraph(f"<b>Total Number of Heads:</b> {total_pigs}<br/>In words: {html.escape(in_words_str)}", style),
                    Paragraph(f"<b>Classification:</b><br/>{html.escape(', '.join(class_str))}", style)
                ],
                [
                    Paragraph(f"<b>Name of Shipper:</b> {html.escape(str(shipper_name))}", style),
                    Paragraph(f"<b>Address of Shipper:</b> {html.escape(str(shipper_address))}", style)
                ],
                [
                    Paragraph(f"<b>Livestock Handlers License:</b> {html.escape(str(handlers_lic))}", style),
                    Paragraph(f"<b>Expiration Date:</b> {html.escape(str(handlers_expiry))}", style)
                ],
                [
                    Paragraph(f"<b>Transport Carrier Accreditation:</b> {html.escape(str(carrier_acc))}", style),
                    Paragraph(f"<b>Expiration Date:</b> {html.escape(str(carrier_expiry))}", style)
                ],
                [
                    Paragraph(f"<b>Plate Number:</b> {html.escape(str(plate_number))}", style),
                    Paragraph(f"<b>CP #:</b> {html.escape(str(cp_number))}", style)
                ],
                [
                    Paragraph(f"<b>Origin:</b> {html.escape(str(origin_barangays))}", style),
                    Paragraph(f"<b>Destination:</b> {html.escape(str(destination))}", style)
                ],
                [
                    Paragraph("<b>Source Farm/s:</b> VARIOUS FARMS", style),
                    Paragraph(f"<b>Company Address:</b> {html.escape(str(company_address))}", style)
                ]
            ]

            table_details = Table(details_data, colWidths=[9.0 * cm, 9.0 * cm], splitInRow=1)
            table_details.setStyle(TableStyle([
                ('GRID', (0, 0), (-1, -1), 0.5, BORDER_COLOR),
                ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('LEFTPADDING', (0, 0), (-1, -1), 6),
                ('RIGHTPADDING', (0, 0), (-1, -1), 6),
            ]))
            
            current_y = draw_paginated_table(table_details, current_y)
            current_y -= 0.6 * cm

            if current_y < 3.0 * cm:
                current_y = start_continuation_page()

            # Animal Breakdown Table Title
            p.setFont("Helvetica-Bold", 10)
            p.setFillColor(PRIMARY_GREEN)
            p.drawString(1.5 * cm, current_y, "ANIMAL DESCRIPTION & BREAKDOWN")
            current_y -= 0.4 * cm

            # Table for Animals
            table_headers = ["SPECIE", "NAME OF OWNER", "BARANGAY", "NO. OF ANIMALS", "REMARKS"]
            animal_cell_style = ParagraphStyle(
                'AICAnimalCell', fontName='Helvetica', fontSize=8, leading=10,
                alignment=1, textColor=TEXT_MAIN, splitLongWords=True,
            )
            animal_header_style = ParagraphStyle(
                'AICAnimalHeader', parent=animal_cell_style,
                fontName='Helvetica-Bold', fontSize=8.5, textColor=colors.white,
            )
            animal_end_style = ParagraphStyle(
                'AICAnimalEnd', parent=animal_cell_style, fontName='Helvetica-Bold',
            )
            table_rows = [[Paragraph(label, animal_header_style) for label in table_headers]]
            for o in origins:
                breakdown = []
                if o.inahin: breakdown.append(f"{o.inahin} Breeder(Sow)")
                if o.barako: breakdown.append(f"{o.barako} Breeder(Boar)")
                if o.fattener: breakdown.append(f"{o.fattener} Fattener")
                if o.grower: breakdown.append(f"{o.grower} Grower")
                if o.bulaw: breakdown.append(f"{o.bulaw} Bulaw")
                if o.starter: breakdown.append(f"{o.starter} Starter")
                remarks_str = ", ".join(breakdown) if breakdown else "FATTENER"
                
                values = [
                    "SWINE",
                    (application.farmer.get_full_name() or application.farmer.username).upper(),
                    o.barangay.name.upper(),
                    str(o.number_of_pigs),
                    remarks_str.upper()
                ]
                table_rows.append([
                    Paragraph(html.escape(value), animal_cell_style) for value in values
                ])
            table_rows.append([Paragraph("NOTHING FOLLOWS", animal_end_style), "", "", "", ""])

            table_animals = Table(
                table_rows, colWidths=[3.0 * cm, 4.0 * cm, 3.5 * cm, 3.0 * cm, 4.5 * cm],
                repeatRows=1, splitInRow=1,
            )
            table_animals.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), PRIMARY_GREEN),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
                ('FONTSIZE', (0, 0), (-1, 0), 8.5),
                ('BOTTOMPADDING', (0, 0), (-1, 0), 6),
                ('TOPPADDING', (0, 0), (-1, 0), 6),
                ('GRID', (0, 0), (-1, -1), 0.5, BORDER_COLOR),
                ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
                ('FONTSIZE', (0, 1), (-1, -1), 8),
                ('SPAN', (0, -1), (-1, -1)),
                ('FONTNAME', (0, -1), (0, -1), 'Helvetica-Bold'),
            ]))
            
            current_y = draw_paginated_table(table_animals, current_y)
            current_y -= 0.6 * cm
            # Reserve space for the issuance line and the entire signature block.
            if current_y - 4.7 * cm < 1.5 * cm:
                current_y = start_continuation_page()

            # Issuance Text
            p.setFillColor(TEXT_MAIN)
            p.setFont("Helvetica-Bold", 9)
            issue_date = application.aic_issued_at or (issued_permit.date_issued if issued_permit else timezone.localtime())
            if hasattr(issue_date, "tzinfo") and issue_date.tzinfo is not None:
                issue_date = timezone.localtime(issue_date)
            date_str = issue_date.strftime("%B %d, %Y")
            p.drawString(1.5 * cm, current_y, f"Issued this {date_str}, as transport requirement in the Province of Quezon and valid within 48 hours.")
            current_y -= 1.0 * cm

            # Footer / Signatures
            sig_y = current_y
            
            # Left Footer Block
            p.setFont("Helvetica-Bold", 8)
            p.drawString(1.5 * cm, sig_y, "AIC No.")
            p.setFont("Helvetica", 8)
            p.drawString(4.0 * cm, sig_y, application.aic_number or "PENDING")
            
            p.setFont("Helvetica-Bold", 8)
            p.drawString(1.5 * cm, sig_y - 0.4 * cm, "Official Receipt No.")
            p.setFont("Helvetica", 8)
            p.drawString(4.0 * cm, sig_y - 0.4 * cm, or_num)

            p.setFont("Helvetica-Bold", 8)
            p.drawString(1.5 * cm, sig_y - 0.8 * cm, "Date Issued")
            p.setFont("Helvetica", 8)
            p.drawString(4.0 * cm, sig_y - 0.8 * cm, date_str)

            # Processed By
            p.setFont("Helvetica-Bold", 8)
            p.drawString(1.5 * cm, sig_y - 1.6 * cm, "Processed by:")
            p.line(1.5 * cm, sig_y - 2.5 * cm, 7.5 * cm, sig_y - 2.5 * cm)
            p.setFont("Helvetica-Bold", 8.5)
            p.drawCentredString(4.5 * cm, sig_y - 2.9 * cm, processed_by)
            p.setFont("Helvetica-Oblique", 7.5)
            p.drawCentredString(4.5 * cm, sig_y - 3.3 * cm, "Signature over Printed Name")

            # Signatory
            p.line(width - 7.5 * cm, sig_y - 2.5 * cm, width - 1.5 * cm, sig_y - 2.5 * cm)
            p.setFont("Helvetica-Bold", 9)
            p.drawCentredString(width - 4.5 * cm, sig_y - 2.9 * cm, oic_name.upper())
            p.setFont("Helvetica", 8)
            p.setFillColor(TEXT_MUTED)
            p.drawCentredString(width - 4.5 * cm, sig_y - 3.3 * cm, oic_title)
            p.drawCentredString(width - 4.5 * cm, sig_y - 3.7 * cm, "Date Signed: " + date_str)

            p.showPage()
            p.save()

            buffer.seek(0)
            filename = f"AIC_{application.application_id}.pdf"
            application.aic_pdf.save(filename, File(buffer), save=True)
            if issued_permit:
                buffer.seek(0)
                issued_permit.aic_number = application.aic_number
                issued_permit.aic_pdf.save(filename, File(buffer), save=True)
            logger.info(f"Successfully generated AIC PDF for application {permit_application_id}")
            return f"AIC PDF Generated: {filename}"
            
    except PermitApplication.DoesNotExist:
        logger.error(f"PermitApplication {permit_application_id} not found.")
    except Exception as e:
        _retry_pdf_task(
            generate_aic_pdf, "AIC", permit_application_id, current_attempt, e,
            extra_kwargs={"issued_by_user_id": issued_by_user_id},
        )


def get_ordinal_day(day: int) -> str:
    """Return ordinal day string e.g. 24th, 1st, 2nd, 3rd."""
    if 11 <= (day % 100) <= 13:
        suffix = 'th'
    else:
        suffix = {1: 'st', 2: 'nd', 3: 'rd'}.get(day % 10, 'th')
    return f"{day}{suffix}"


@task()
def generate_mao_certificate_pdf(permit_application_id, current_attempt=1, issued_by_user_id=None, force=False):
    """
    Background task to generate an official Office of the Municipal Agriculturist (OMA / MAO)
    ASF-Free & Swine Health Monitoring Certification PDF.
    Matches the official physical certification layout from Municipality of Sariaya OMA.
    """
    try:
        with transaction.atomic():
            # Match payment release's lock order: issued permit before application.
            # A permit created later will receive its PDF on payment release.
            issued_permit = IssuedPermit.objects.select_for_update().filter(
                application_id=permit_application_id,
            ).first()
            application = (
                PermitApplication.objects.select_for_update(of=("self",)).select_related("farmer")
                .prefetch_related("origins__barangay")
                .get(pk=permit_application_id)
            )
            opv_validation = getattr(application, "opv_validation", None)
            if (
                application.status not in {
                    PermitApplication.Status.OPV_VALIDATED,
                    PermitApplication.Status.PAYMENT_PENDING,
                    PermitApplication.Status.RELEASED,
                }
                or not opv_validation
                or opv_validation.status != opv_validation.Status.VALIDATED
                or not opv_validation.veterinary_health_certificate
                or not opv_validation.transportation_pass
                or not application.mao_confirmed_at
                or not application.mao_confirmed_by_id
                or not application.mao_confirmation_reference
            ):
                logger.info(
                    "Skipped MAO Certificate PDF for application %s: MAO confirmation, OPV approval and both documents are required.",
                    permit_application_id,
                )
                return "Skipped MAO Certificate PDF: MAO confirmation, OPV approval and both documents are required."

            # Only confirmation assigns metadata. Delayed jobs use the recorded officer.
            issued_by_user_id = application.mao_confirmed_by_id
            if not application.mao_certificate_number or not application.mao_cert_issued_at:
                return "Skipped MAO Certificate PDF: confirmation metadata is incomplete."

            # Retain existing files, including certificates created before deployment,
            # unless explicitly regenerated (e.g. on release to embed issued_permit.qr_token).
            existing_pdf = application.mao_certificate_pdf or (issued_permit.mao_certificate_pdf if issued_permit else None)
            if existing_pdf and not force:
                if not application.mao_certificate_pdf:
                    application.mao_certificate_pdf = existing_pdf.name
                    application.save(update_fields=["mao_certificate_pdf"])
                if issued_permit:
                    if not issued_permit.mao_certificate_number:
                        issued_permit.mao_certificate_number = application.mao_certificate_number
                    if not issued_permit.mao_certificate_pdf:
                        issued_permit.mao_certificate_pdf = existing_pdf.name
                    issued_permit.save(update_fields=["mao_certificate_number", "mao_certificate_pdf"])
                return "MAO Certificate PDF already generated."

            if issued_permit and not issued_permit.mao_certificate_number:
                issued_permit.mao_certificate_number = application.mao_certificate_number
                issued_permit.save(update_fields=["mao_certificate_number"])

            # 1. Fetch municipal configuration or defaults
            # Signatory config — resolved per application/document type
            from apps.permits.services.signatory import resolve_signatory
            oic_name, oic_title = resolve_signatory(
                application, ApplicationSignatory.DocumentType.MAO_CERTIFICATE
            )

            # 2. Extract barangay origin(s)
            origins = list(application.origins.all())
            barangay_names = []
            for o in origins:
                b_name = (o.barangay.name or "").strip().upper() if o.barangay else ""
                if b_name and b_name not in barangay_names:
                    barangay_names.append(b_name)

            if not barangay_names:
                barangays_display = "BRGY. LUTUAN BATA"
            elif len(barangay_names) == 1:
                barangays_display = f"BRGY. {barangay_names[0]}"
            elif len(barangay_names) == 2:
                barangays_display = f"BRGY. {barangay_names[0]} AND BRGY. {barangay_names[1]}"
            else:
                barangays_display = f"BARANGAYS {', '.join(barangay_names[:-1])} AND {barangay_names[-1]}"

            # 3. Identify encoder / processed by staff
            processed_by = "OMA - SARIAYA"
            if issued_by_user_id:
                try:
                    from apps.api.models import User
                    staff_user = User.objects.get(pk=issued_by_user_id)
                    name = staff_user.get_full_name() or staff_user.username
                    if name:
                        processed_by = name.upper()
                except Exception:
                    pass
            elif issued_permit and issued_permit.issued_by:
                name = issued_permit.issued_by.get_full_name() or issued_permit.issued_by.username
                if name:
                    processed_by = name.upper()

            # 4. Dates
            issue_date = timezone.localtime(application.mao_cert_issued_at) if application.mao_cert_issued_at else timezone.localtime()
            day_ordinal = get_ordinal_day(issue_date.day)
            month_name = issue_date.strftime("%B")
            year_str = issue_date.strftime("%Y")
            date_signed_str = issue_date.strftime("%m-%d-%y")

            # 5. Canvas setup
            buffer = BytesIO()
            p = canvas.Canvas(buffer, pagesize=A4)
            width, height = A4

            PRIMARY_GREEN = PDF_GREEN
            TEXT_MAIN = PDF_TEXT_MAIN
            TEXT_MUTED = PDF_TEXT_MUTED

            # 6. Center Watermark
            watermark_logo = AGRI_LOGO if os.path.exists(AGRI_LOGO) else OFFICIAL_LOGO
            if os.path.exists(watermark_logo):
                p.saveState()
                p.setFillAlpha(0.08)
                wm_size = 13.0 * cm
                p.drawImage(
                    watermark_logo,
                    (width - wm_size) / 2,
                    (height - wm_size) / 2 - 1.0 * cm,
                    width=wm_size,
                    height=wm_size,
                    mask="auto",
                )
                p.restoreState()

            # 7. Letterhead Logos & Typography
            logo_size = 2.2 * cm
            header_top_y = height - 1.5 * cm

            if os.path.exists(OFFICIAL_LOGO):
                p.drawImage(
                    OFFICIAL_LOGO,
                    1.8 * cm,
                    header_top_y - 2.3 * cm,
                    width=logo_size,
                    height=logo_size,
                    mask="auto",
                )

            if os.path.exists(AGRI_LOGO):
                p.drawImage(
                    AGRI_LOGO,
                    width - 1.8 * cm - logo_size,
                    header_top_y - 2.3 * cm,
                    width=logo_size,
                    height=logo_size,
                    mask="auto",
                )

            p.setFillColor(TEXT_MUTED)
            p.setFont("Helvetica", 9)
            p.drawCentredString(width / 2, header_top_y - 0.5 * cm, "Republic of the Philippines")
            p.drawCentredString(width / 2, header_top_y - 0.95 * cm, "Region IV-A (CALABARZON)")
            p.drawCentredString(width / 2, header_top_y - 1.4 * cm, "Province of Quezon")
            p.setFont("Helvetica-Bold", 10.5)
            p.setFillColor(TEXT_MAIN)
            p.drawCentredString(width / 2, header_top_y - 1.9 * cm, "MUNICIPALITY OF SARIAYA")
            p.setFont("Helvetica-Bold", 11.5)
            p.setFillColor(PRIMARY_GREEN)
            p.drawCentredString(width / 2, header_top_y - 2.65 * cm, "OFFICE OF THE MUNICIPAL AGRICULTURIST")

            # Reference Number (left-aligned, subtle)
            ref_num = application.mao_certificate_number or "OMA-ANN-ASFCert-PENDING"
            p.setFillColor(colors.HexColor("#78716c"))
            p.setFont("Helvetica", 7.5)
            p.drawString(1.8 * cm, header_top_y - 3.4 * cm, ref_num)

            # 8. Document Title: CERTIFICATION
            p.setFillColor(TEXT_MAIN)
            p.setFont("Helvetica-Bold", 20)
            p.drawCentredString(width / 2, header_top_y - 4.6 * cm, "C E R T I F I C A T I O N")

            # 9. Body Paragraphs using ReportLab Flowable Paragraph for crisp justification & word-wrapping
            content_width = width - 4.4 * cm
            body_style = ParagraphStyle(
                'CertBody',
                fontName='Helvetica',
                fontSize=10.5,
                leading=17,
                textColor=TEXT_MAIN,
                alignment=4,  # Justified
                firstLineIndent=28,
            )

            current_y = header_top_y - 6.0 * cm

            # Paragraph 1
            p1_text = (
                f"This is to certify that <b>{html.escape(barangays_display)}, SARIAYA, QUEZON</b> "
                f"has no confirmed case of reportable swine diseases in the area, no reported case "
                f"of unusual swine mortalities, nor any suspected ASF case being investigated on "
                f"swine population within the farm."
            )
            para1 = Paragraph(p1_text, body_style)
            w1, h1 = para1.wrapOn(p, content_width, 10 * cm)
            current_y -= h1
            para1.drawOn(p, 2.2 * cm, current_y)
            current_y -= 0.9 * cm

            # Paragraph 2
            p2_text = (
                "This certification is issued as partial compliance to the requirements "
                "for the local transport of live pigs only from within the farm vicinity."
            )
            para2 = Paragraph(p2_text, body_style)
            w2, h2 = para2.wrapOn(p, content_width, 10 * cm)
            current_y -= h2
            para2.drawOn(p, 2.2 * cm, current_y)
            current_y -= 0.9 * cm

            # Paragraph 3
            p3_text = (
                f"Issued on this {day_ordinal} day of {month_name}, {year_str} at Sariaya, Quezon "
                f"for whatever legal purpose it may serve."
            )
            para3 = Paragraph(p3_text, body_style)
            w3, h3 = para3.wrapOn(p, content_width, 10 * cm)
            current_y -= h3
            para3.drawOn(p, 2.2 * cm, current_y)
            current_y -= 2.2 * cm

            # 10. Signatory Block (Right-aligned / Center-right)
            sig_x = width - 7.5 * cm
            p.setFillColor(TEXT_MAIN)
            p.setFont("Helvetica-Bold", 10)
            p.drawString(sig_x, current_y, "Signed:")
            current_y -= 1.8 * cm

            p.setFont("Helvetica-Bold", 10.5)
            p.drawString(sig_x, current_y, oic_name.upper())
            current_y -= 0.45 * cm
            p.setFont("Helvetica", 9.5)
            p.drawString(sig_x, current_y, oic_title)
            current_y -= 0.45 * cm
            p.drawString(sig_x, current_y, f"Date Signed: {date_signed_str}")

            # 11. Verification QR Code (Bottom-right)
            qr_token = getattr(issued_permit, "qr_token", None) or str(application.application_id)
            qr_url = f"{getattr(settings, 'FRONTEND_URL', 'http://localhost:5173')}/inspector/verify/{qr_token}"
            qr_img = qrcode.make(qr_url)
            qr_buffer = BytesIO()
            qr_img.save(qr_buffer, format="PNG")
            qr_buffer.seek(0)
            qr_reader = ImageReader(qr_buffer)
            qr_size = 2.4 * cm
            qr_x = width - 2.2 * cm - qr_size
            qr_y = 2.0 * cm
            p.drawImage(qr_reader, qr_x, qr_y, width=qr_size, height=qr_size)

            # 12. Encoder Block (Bottom-left)
            p.setFillColor(TEXT_MAIN)
            p.setFont("Helvetica-Bold", 7.5)
            p.drawString(2.2 * cm, 2.9 * cm, f"ENCODED BY: {processed_by}")
            p.setFont("Helvetica", 7.5)
            p.drawString(2.2 * cm, 2.5 * cm, "OMA -SARIAYA")

            # 13. Footer Address / Email (Bottom-center)
            p.setFillColor(TEXT_MUTED)
            p.setFont("Helvetica", 7)
            p.drawCentredString(width / 2, 1.5 * cm, "Municipal Hall, Mabini St., Poblacion 6, Sariaya, Quezon 4322")
            p.drawCentredString(width / 2, 1.15 * cm, "agriculture_sariaya@yahoo.com")

            p.showPage()
            p.save()

            buffer.seek(0)
            filename = f"MAO_Certificate_{application.application_id}.pdf"
            application.mao_certificate_pdf.save(filename, File(buffer), save=True)
            if issued_permit:
                buffer.seek(0)
                issued_permit.mao_certificate_number = application.mao_certificate_number
                issued_permit.mao_certificate_pdf.save(filename, File(buffer), save=True)

            logger.info(f"Successfully generated MAO Certificate PDF for application {permit_application_id}")
            return f"MAO Certificate PDF Generated: {filename}"

    except PermitApplication.DoesNotExist:
        logger.error(f"PermitApplication {permit_application_id} not found.")
    except Exception as e:
        _retry_pdf_task(
            generate_mao_certificate_pdf, "MAO Certificate", permit_application_id, current_attempt, e,
            extra_kwargs={"issued_by_user_id": issued_by_user_id, "force": force},
        )

