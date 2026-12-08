"""
Summary Report Exporters (PDF and CSV) for FarmPass.

All PDF exports render through the statistical/operational PDF engine in
`apps.documents.statistical_pdf`. All four report categories provide
Excel-compatible UTF-8 (with BOM) CSV exports derived from the same
authoritative database queries.
"""

import csv
from io import StringIO

from django.db.models import Count, Q, Sum
from django.utils import timezone

from apps.documents.report_analytics import (
    PAYMENT_METHOD_LABELS,
    _extract_checkpoint_name,
    _latest_hog_survey_by_barangay,
    build_inspector_audit_report,
    build_revenue_collection_report,
)
from apps.documents.statistical_pdf import render_statistical_report_pdf
from apps.inspector.models import InspectorLogs
from apps.payment.models import PaymentHistory
from apps.permits.models import IssuedPermit, TransportOrigin


def _utf8_csv_buffer():
    """Return a StringIO pre-seeded with UTF-8 BOM so Microsoft Excel renders PHP/Filipino chars cleanly."""
    buf = StringIO()
    buf.write("\ufeff")
    return buf


def generate_formal_government_report_pdf(report_data):
    """Render a reviewed statistical/operational report payload to PDF."""
    return render_statistical_report_pdf(report_data)


def generate_collection_report_pdf(start_date, end_date, requesting_user=None):
    """Generate the Revenue & Collection statistical PDF report directly."""
    report_data = build_revenue_collection_report(
        start_date=start_date,
        end_date=end_date,
        requesting_user=requesting_user,
    )
    return render_statistical_report_pdf(report_data)


def generate_inspector_report_pdf(start_date, end_date, requesting_user=None):
    """Generate the Field Inspection Audit statistical PDF report directly."""
    report_data = build_inspector_audit_report(
        start_date=start_date,
        end_date=end_date,
        requesting_user=requesting_user,
    )
    return render_statistical_report_pdf(report_data)


def generate_permit_issuance_csv(start_date, end_date):
    """Export all issued permits within the date range as an Excel-compatible CSV."""
    permits = (
        IssuedPermit.objects.filter(date_issued__range=[start_date, end_date])
        .select_related("application__farmer")
        .prefetch_related("application__origins__barangay")
        .order_by("-date_issued", "permit_number")
    )

    output = _utf8_csv_buffer()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Permit Number",
            "Application ID",
            "Farmer Name",
            "Origin Barangay(s)",
            "Destination",
            "Transit Scope",
            "Total Pigs",
            "Fattener",
            "Grower",
            "Starter",
            "Inahin",
            "Barako",
            "Bulaw",
            "Transport Date",
            "Date Issued",
            "Valid Until",
            "Permit Fee (PHP)",
            "Paid",
            "Checkpoint Verified",
            "Application Status",
        ]
    )

    for issued in permits:
        app = issued.application
        origins = list(app.origins.all())
        origin_names = ", ".join(o.barangay.name for o in origins)
        total_pigs = sum(o.number_of_pigs for o in origins)
        is_intra = "sariaya" in (app.destination or "").lower()

        writer.writerow(
            [
                issued.permit_number,
                app.application_id,
                app.farmer.get_full_name() or app.farmer.username,
                origin_names,
                app.destination,
                "Intra-Municipal" if is_intra else "Inter-Municipal",
                total_pigs,
                sum(o.fattener for o in origins),
                sum(o.grower for o in origins),
                sum(o.starter for o in origins),
                sum(o.inahin for o in origins),
                sum(o.barako for o in origins),
                sum(o.bulaw for o in origins),
                app.transport_date.strftime("%Y-%m-%d") if app.transport_date else "",
                issued.date_issued.strftime("%Y-%m-%d") if issued.date_issued else "",
                issued.valid_until.strftime("%Y-%m-%d") if issued.valid_until else "",
                f"{float(issued.permit_fee or 0):.2f}",
                "Yes" if issued.is_paid else "No",
                "Yes" if app.is_checked else "No",
                app.get_status_display(),
            ]
        )

    output.seek(0)
    return output


def generate_barangay_distribution_csv(start_date, end_date):
    """Export complete barangay movement rankings and HogSurvey comparisons as CSV."""
    survey_map = _latest_hog_survey_by_barangay()
    stats = list(
        TransportOrigin.objects.filter(
            application__issued_permit__date_issued__range=[start_date, end_date]
        )
        .values("barangay_id", "barangay__name")
        .annotate(
            permits=Count("application", distinct=True),
            total_pigs=Sum("number_of_pigs"),
            fattener=Sum("fattener"),
            grower=Sum("grower"),
            starter=Sum("starter"),
            inahin=Sum("inahin"),
            barako=Sum("barako"),
            bulaw=Sum("bulaw"),
        )
        .order_by("-total_pigs", "barangay__name")
    )
    grand_total = sum(s["total_pigs"] or 0 for s in stats)

    output = _utf8_csv_buffer()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Rank",
            "Barangay",
            "Distinct Issued Permits",
            "Total Swine Heads",
            "Volume Share (%)",
            "Cumulative Share (%)",
            "Fattener",
            "Grower",
            "Starter",
            "Inahin",
            "Barako",
            "Bulaw",
            "Latest HogSurvey Stock",
            "Latest Survey Date",
        ]
    )

    cum = 0
    for idx, s in enumerate(stats, start=1):
        pigs = s["total_pigs"] or 0
        cum += pigs
        share = round((pigs / grand_total) * 100, 2) if grand_total else 0.0
        cum_share = round((cum / grand_total) * 100, 2) if grand_total else 0.0
        survey = survey_map.get(s["barangay_id"])
        writer.writerow(
            [
                idx,
                s["barangay__name"],
                s["permits"] or 0,
                pigs,
                f"{share:.2f}",
                f"{cum_share:.2f}",
                s["fattener"] or 0,
                s["grower"] or 0,
                s["starter"] or 0,
                s["inahin"] or 0,
                s["barako"] or 0,
                s["bulaw"] or 0,
                survey["standing_pigs"] if survey else "No survey",
                survey["survey_date"].strftime("%Y-%m-%d") if survey and survey.get("survey_date") else "",
            ]
        )

    output.seek(0)
    return output


def generate_inspector_logs_csv(start_date, end_date):
    """Export complete field inspection QR verification log for the date range as CSV."""
    logs = (
        InspectorLogs.objects.filter(scanned_at__date__range=[start_date, end_date])
        .select_related("inspector", "application__issued_permit", "application__farmer")
        .prefetch_related("application__origins__barangay")
        .order_by("-scanned_at")
    )

    output = _utf8_csv_buffer()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Scan Timestamp",
            "Permit Number",
            "Application ID",
            "Inspector Name",
            "Inspector Username",
            "Checkpoint Location",
            "Origin Barangay(s)",
            "Destination",
            "Swine Heads",
            "Latitude",
            "Longitude",
            "Inspection Notes",
        ]
    )

    for log in logs:
        app = log.application
        issued = getattr(app, "issued_permit", None)
        origins = list(app.origins.all())
        writer.writerow(
            [
                timezone.localtime(log.scanned_at).strftime("%Y-%m-%d %H:%M:%S"),
                issued.permit_number if issued else "",
                app.application_id,
                (log.inspector.get_full_name() or log.inspector.username) if log.inspector else "Former Inspector",
                log.inspector.username if log.inspector else "",
                _extract_checkpoint_name(log.notes),
                ", ".join(o.barangay.name for o in origins),
                app.destination,
                sum(o.number_of_pigs for o in origins),
                log.lat if log.lat else "",
                log.longi if log.longi else "",
                log.notes or "",
            ]
        )

    output.seek(0)
    return output


def generate_revenue_collection_csv(start_date, end_date):
    """Export complete payment, settlement, and OR collection ledger for the date range as CSV."""
    payments = (
        PaymentHistory.objects.filter(
            Q(
                status__in=[PaymentHistory.Status.SUCCESS, PaymentHistory.Status.CONFIRMED],
                confirmed_at__date__range=[start_date, end_date],
            )
            | Q(
                status__in=[PaymentHistory.Status.SUCCESS, PaymentHistory.Status.CONFIRMED],
                confirmed_at__isnull=True,
                created_at__date__range=[start_date, end_date],
            )
            | Q(
                status__in=[PaymentHistory.Status.PENDING, PaymentHistory.Status.FAILED],
                created_at__date__range=[start_date, end_date],
            )
        )
        .select_related("issued_permit__application__farmer", "confirmed_by")
        .order_by("-confirmed_at", "-created_at")
    )

    output = _utf8_csv_buffer()
    writer = csv.writer(output)
    writer.writerow(
        [
            "Permit Number",
            "OR Number",
            "Payment Status",
            "Payment Method",
            "Settlement Channel",
            "Gateway Payment ID",
            "Permit Fee (PHP)",
            "Amount Recorded (PHP)",
            "Discrepancy Flag",
            "Created At",
            "Confirmed At",
            "Confirmed By",
        ]
    )

    for p in payments:
        permit = p.issued_permit
        has_gateway = bool(p.gateway_payment_id or p.gateway_session_id)
        is_cleared = p.status in (PaymentHistory.Status.SUCCESS, PaymentHistory.Status.CONFIRMED)
        flags = []
        if is_cleared and abs(float(p.amount or 0) - float(permit.permit_fee or 0)) > 0.01:
            flags.append("AMOUNT_MISMATCH")
        if is_cleared and not (p.or_number and str(p.or_number).strip()):
            flags.append("MISSING_OR")
        if is_cleared and not permit.is_paid:
            flags.append("PERMIT_UNPAID_FLAG")

        writer.writerow(
            [
                permit.permit_number,
                p.or_number or "",
                p.status,
                PAYMENT_METHOD_LABELS.get(p.method, (p.method or "").upper()),
                "Xendit Gateway" if has_gateway else "Manual / OTC",
                p.gateway_payment_id or p.gateway_session_id or "",
                f"{float(permit.permit_fee or 0):.2f}",
                f"{float(p.amount or 0):.2f}",
                "; ".join(flags) if flags else "OK",
                timezone.localtime(p.created_at).strftime("%Y-%m-%d %H:%M:%S") if p.created_at else "",
                timezone.localtime(p.confirmed_at).strftime("%Y-%m-%d %H:%M:%S") if p.confirmed_at else "",
                (p.confirmed_by.get_full_name() or p.confirmed_by.username) if p.confirmed_by else "",
            ]
        )

    output.seek(0)
    return output
