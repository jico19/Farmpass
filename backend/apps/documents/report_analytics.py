"""
Statistical & Operational Report Analytics Engine for FarmPass.

Single source of truth for all four official FarmPass reports:
1. Permit Issuance Summary (`permit_issuance`)
2. Barangay Volume Distribution (`barangay_distribution`)
3. Field Inspection Audit (`inspector_logs`)
4. Revenue & Collection Report (`revenue_collection`)

Every KPI, chart series, percentage, and data table is computed from the same
filtered database querysets so figures reconcile exactly. Missing or uncaptured
data is explicitly disclosed rather than fabricated.
"""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal
import re

from django.db.models import Count, Max, Q, Sum
from django.utils import timezone

from apps.inspector.models import InspectorLogs
from apps.maps.models import Barangay, HogSurvey
from apps.payment.models import PaymentHistory
from apps.permits.models import (
    IssuedPermit,
    MunicipalConfig,
    OPVValidation,
    PermitApplication,
    TransportOrigin,
)

INSTITUTION_NAME = "Office of the Municipal Agriculturist"
MUNICIPALITY_NAME = "Municipality of Sariaya, Province of Quezon"

DIGITAL_PAYMENT_METHODS = (
    PaymentHistory.Method.ONLINE,
    PaymentHistory.Method.QRPH,
    PaymentHistory.Method.GCASH,
    PaymentHistory.Method.CARD,
    PaymentHistory.Method.PAYMAYA,
)

PAYMENT_METHOD_LABELS = {
    PaymentHistory.Method.GCASH: "GCash (Xendit)",
    PaymentHistory.Method.PAYMAYA: "Maya / PayMaya (Xendit)",
    PaymentHistory.Method.CARD: "Debit / Credit Card (Xendit)",
    PaymentHistory.Method.QRPH: "QR Ph",
    PaymentHistory.Method.ONLINE: "Online Gateway",
}

SWINE_CLASS_META = (
    ("fattener", "Fattener"),
    ("grower", "Grower"),
    ("starter", "Starter"),
    ("inahin", "Sow (Inahin)"),
    ("barako", "Boar (Barako)"),
    ("bulaw", "Piglet (Bulaw)"),
)

CHECKPOINT_PATTERN = re.compile(r"scanned\s+at\s+([^.\n]+)", re.IGNORECASE)


def format_period_label(start_date, end_date):
    if start_date == end_date:
        return start_date.strftime("%B %d, %Y")
    return f"{start_date.strftime('%B %d, %Y')} to {end_date.strftime('%B %d, %Y')}"


def _pct(part, whole, decimals=1):
    if not whole:
        return 0.0
    return round((float(part) / float(whole)) * 100.0, decimals)


def _format_php(amount):
    return f"PHP {float(amount or 0):,.2f}"


def _format_dt(dt):
    if not dt:
        return "N/A"
    return timezone.localtime(dt).strftime("%Y-%m-%d %I:%M %p")


def _officer_name(requesting_user):
    if requesting_user:
        return requesting_user.get_full_name() or requesting_user.username
    return "FarmPass System"


def _bucket_granularity(start_date, end_date):
    days = (end_date - start_date).days + 1
    if days <= 31:
        return "daily"
    if days <= 120:
        return "weekly"
    return "monthly"


def _bucket_key_and_label(dt_date, granularity):
    if granularity == "daily":
        return dt_date.strftime("%Y-%m-%d"), dt_date.strftime("%b %d")
    if granularity == "weekly":
        week_start = dt_date - timedelta(days=dt_date.weekday())
        return week_start.strftime("%Y-%m-%d"), f"Wk {week_start.strftime('%b %d')}"
    return dt_date.strftime("%Y-%m"), dt_date.strftime("%b %Y")


def _generate_date_buckets(start_date, end_date, granularity):
    buckets = []
    seen = set()
    cur = start_date
    while cur <= end_date:
        key, label = _bucket_key_and_label(cur, granularity)
        if key not in seen:
            seen.add(key)
            buckets.append((key, label))
        if granularity == "daily":
            cur += timedelta(days=1)
        elif granularity == "weekly":
            cur += timedelta(days=7)
        else:
            if cur.month == 12:
                cur = cur.replace(year=cur.year + 1, month=1, day=1)
            else:
                cur = cur.replace(month=cur.month + 1, day=1)
    end_key, end_label = _bucket_key_and_label(end_date, granularity)
    if end_key not in seen:
        buckets.append((end_key, end_label))
    return buckets


def _extract_checkpoint_name(notes):
    if not notes:
        return "Unspecified / Mobile Field Scan"
    match = CHECKPOINT_PATTERN.search(notes)
    if match:
        cleaned = match.group(1).strip().rstrip(",;:")
        if cleaned:
            return cleaned
    return "Unspecified / Mobile Field Scan"


def _base_envelope(
    *,
    report_type,
    report_code,
    report_title,
    subtitle,
    start_date,
    end_date,
    requesting_user,
    data_scope,
    executive_summary,
    kpis,
    charts,
    tables,
    analysis,
    findings,
    recommendations,
    methodology,
):
    period_label = format_period_label(start_date, end_date)
    days = (end_date - start_date).days + 1
    now_local = timezone.localtime()
    return {
        "report_type": report_type,
        "report_code": report_code,
        "report_title": report_title,
        "subtitle": subtitle,
        "period_str": period_label,
        "start_date": str(start_date),
        "end_date": str(end_date),
        "period": {
            "start_date": str(start_date),
            "end_date": str(end_date),
            "label": period_label,
            "days": days,
        },
        "metadata": {
            "institution": INSTITUTION_NAME,
            "municipality": MUNICIPALITY_NAME,
            "generated_at": now_local.strftime("%B %d, %Y %I:%M %p"),
            "generated_iso": now_local.isoformat(),
            "generated_by": _officer_name(requesting_user),
            "data_scope": data_scope,
        },
        "executive_summary": executive_summary,
        "kpis": kpis,
        "charts": charts,
        "tables": tables,
        "analysis": analysis,
        "findings": findings,
        "recommendations": recommendations,
        "methodology": methodology,
    }


# ---------------------------------------------------------------------------
# 1. PERMIT ISSUANCE SUMMARY
# ---------------------------------------------------------------------------

def build_permit_issuance_report(start_date, end_date, requesting_user=None):
    """Statistical & operational report on livestock transport permit issuances."""
    permits_qs = (
        IssuedPermit.objects.filter(date_issued__range=[start_date, end_date])
        .select_related("application__farmer")
        .prefetch_related("application__origins__barangay")
        .order_by("date_issued", "permit_number")
    )
    permits = list(permits_qs)
    total_permits = len(permits)
    permit_app_ids = [p.application_id for p in permits]

    # All applications created within the reporting window (for pipeline status distribution)
    apps_in_period = PermitApplication.objects.filter(
        created_at__date__range=[start_date, end_date]
    )
    total_applications_created = apps_in_period.count()
    status_counts_raw = dict(
        apps_in_period.values_list("status").annotate(cnt=Count("id"))
    )

    # Issued-permit origin totals & swine class breakdown
    origins_qs = TransportOrigin.objects.filter(application_id__in=permit_app_ids)
    pig_agg = origins_qs.aggregate(
        total=Sum("number_of_pigs"),
        fattener=Sum("fattener"),
        grower=Sum("grower"),
        starter=Sum("starter"),
        inahin=Sum("inahin"),
        barako=Sum("barako"),
        bulaw=Sum("bulaw"),
    )
    total_pigs = pig_agg["total"] or 0
    avg_pigs_per_permit = round(total_pigs / total_permits, 1) if total_permits else None

    # Complete origin barangay breakdown (no top-5 truncation)
    origin_rows_raw = list(
        origins_qs.values("barangay__name")
        .annotate(
            permit_count=Count("application", distinct=True),
            pig_count=Sum("number_of_pigs"),
        )
        .order_by("-pig_count", "barangay__name")
    )
    active_origin_barangays = len(origin_rows_raw)

    # Destination / transit route breakdown
    dest_map = defaultdict(lambda: {"permits": 0, "pigs": 0, "scope": "Inter-Municipal"})
    intra_count = 0
    inter_count = 0
    checked_count = 0
    paid_count = 0
    issuance_hours = []

    granularity = _bucket_granularity(start_date, end_date)
    trend_buckets = _generate_date_buckets(start_date, end_date, granularity)
    trend_permits = {k: 0 for k, _ in trend_buckets}
    trend_pigs = {k: 0 for k, _ in trend_buckets}

    for p in permits:
        app = p.application
        pigs_in_permit = sum(o.number_of_pigs for o in app.origins.all())
        dest_name = (app.destination or "Unspecified").strip()
        is_intra = "sariaya" in dest_name.lower()
        if is_intra:
            intra_count += 1
        else:
            inter_count += 1

        dest_entry = dest_map[dest_name]
        dest_entry["permits"] += 1
        dest_entry["pigs"] += pigs_in_permit
        dest_entry["scope"] = "Intra-Municipal" if is_intra else "Inter-Municipal"

        if app.is_checked:
            checked_count += 1
        if p.is_paid:
            paid_count += 1

        if app.issued_at and app.created_at and app.issued_at >= app.created_at:
            issuance_hours.append((app.issued_at - app.created_at).total_seconds() / 3600.0)

        b_key, _ = _bucket_key_and_label(p.date_issued, granularity)
        if b_key in trend_permits:
            trend_permits[b_key] += 1
            trend_pigs[b_key] += pigs_in_permit

    # OPV veterinary validation turnaround
    opv_validations = OPVValidation.objects.filter(
        application_id__in=permit_app_ids,
        status=OPVValidation.Status.VALIDATED,
        validated_at__isnull=False,
    ).select_related("application")
    opv_hours = [
        (v.validated_at - v.application.created_at).total_seconds() / 3600.0
        for v in opv_validations
        if v.validated_at and v.application and v.application.created_at and v.validated_at >= v.application.created_at
    ]
    avg_opv_hours = round(sum(opv_hours) / len(opv_hours), 1) if opv_hours else None
    avg_issuance_hours = round(sum(issuance_hours) / len(issuance_hours), 1) if issuance_hours else None

    inter_pct = _pct(inter_count, total_permits)
    intra_pct = _pct(intra_count, total_permits)
    checked_pct = _pct(checked_count, total_permits)
    paid_pct = _pct(paid_count, total_permits)

    # Pipeline status counts
    approved_statuses = (
        PermitApplication.Status.PERMIT_ISSUED,
        PermitApplication.Status.PAYMENT_PENDING,
        PermitApplication.Status.RELEASED,
    )
    pending_statuses = (
        PermitApplication.Status.DRAFT,
        PermitApplication.Status.SUBMITTED,
        PermitApplication.Status.RESUBMISSION,
        PermitApplication.Status.OCR_VALIDATED,
        PermitApplication.Status.MANUAL,
        PermitApplication.Status.FORWARDED_TO_OPV,
        PermitApplication.Status.OPV_VALIDATED,
    )
    approved_apps = sum(status_counts_raw.get(s, 0) for s in approved_statuses)
    pending_apps = sum(status_counts_raw.get(s, 0) for s in pending_statuses)
    rejected_apps = status_counts_raw.get(PermitApplication.Status.OPV_REJECTED, 0)
    cancelled_apps = status_counts_raw.get(PermitApplication.Status.CANCELLED, 0)
    approval_rate = _pct(approved_apps, total_applications_created) if total_applications_created else None

    period_label = format_period_label(start_date, end_date)

    if total_permits > 0:
        top_origin = origin_rows_raw[0] if origin_rows_raw else None
        top_origin_clause = (
            f" {top_origin['barangay__name']} accounted for the largest origin share at "
            f"{top_origin['pig_count']:,} heads ({_pct(top_origin['pig_count'], total_pigs)}%)."
            if top_origin
            else ""
        )
        executive_summary = (
            f"Between {period_label}, FarmPass issued {total_permits:,} livestock transport permits authorizing "
            f"the movement of {total_pigs:,} swine heads across {active_origin_barangays} origin barangays "
            f"(average {avg_pigs_per_permit} heads per permit). Inter-municipal destinations represented "
            f"{inter_pct}% ({inter_count:,} permits) of total issuances, while intra-municipal shipments "
            f"represented {intra_pct}% ({intra_count:,} permits).{top_origin_clause} "
            f"Of {total_applications_created:,} applications filed during the period, {approved_apps:,} reached "
            f"permit issuance or release, {pending_apps:,} remain in review/draft stages, {rejected_apps:,} were "
            f"rejected by OPV, and {cancelled_apps:,} were cancelled."
        )
    else:
        executive_summary = (
            f"No livestock transport permits were issued during the reporting period ({period_label}). "
            f"A total of {total_applications_created:,} permit applications were created in the system during "
            f"this window ({pending_apps:,} pending/in-progress, {rejected_apps:,} OPV rejected, "
            f"{cancelled_apps:,} cancelled)."
        )

    kpis = [
        {
            "label": "Permits Issued",
            "value": f"{total_permits:,}",
            "sublabel": f"{paid_count:,} paid ({paid_pct}%)" if total_permits else "No issuances in period",
        },
        {
            "label": "Swine Transported",
            "value": f"{total_pigs:,}",
            "sublabel": f"Avg {avg_pigs_per_permit} heads/permit" if avg_pigs_per_permit is not None else "0 heads recorded",
        },
        {
            "label": "Active Origin Barangays",
            "value": f"{active_origin_barangays:,}",
            "sublabel": f"{inter_pct}% inter-municipal" if total_permits else "No active origins",
        },
        {
            "label": "Avg Processing Time",
            "value": f"{avg_issuance_hours} hrs" if avg_issuance_hours is not None else "N/A",
            "sublabel": (
                f"OPV validation avg: {avg_opv_hours} hrs"
                if avg_opv_hours is not None
                else "No validation timestamps"
            ),
        },
        {
            "label": "Applications Filed",
            "value": f"{total_applications_created:,}",
            "sublabel": (
                f"{approval_rate}% issued/released"
                if approval_rate is not None
                else "No filings in period"
            ),
        },
        {
            "label": "Checkpoint Verified",
            "value": f"{checked_pct}%" if total_permits else "N/A",
            "sublabel": f"{checked_count:,} of {total_permits:,} issued permits" if total_permits else "No issued permits",
        },
    ]

    # Charts
    trend_chart_data = [
        {"label": label, "value": trend_permits[key], "secondary": trend_pigs[key]}
        for key, label in trend_buckets
    ]
    pipeline_chart_data = [
        {"label": "Issued / Released", "value": approved_apps},
        {"label": "Pending / In-Review", "value": pending_apps},
        {"label": "OPV Rejected", "value": rejected_apps},
        {"label": "Cancelled", "value": cancelled_apps},
    ]

    charts = [
        {
            "id": "issuance_trend",
            "title": f"Permit Issuance Trend ({granularity.capitalize()})",
            "subtitle": f"Number of permits issued per {granularity[:-2] if granularity.endswith('ly') else granularity} bucket across {period_label}",
            "type": "bar",
            "series_label": "Permits Issued",
            "secondary_label": "Swine Heads",
            "data": trend_chart_data if total_permits > 0 else [],
            "empty_message": "No issued permits recorded during the selected reporting period.",
        },
        {
            "id": "application_status",
            "title": "Application Pipeline Status Distribution",
            "subtitle": f"Breakdown of all {total_applications_created:,} applications created in the reporting period",
            "type": "horizontal_bar",
            "series_label": "Applications",
            "data": pipeline_chart_data if total_applications_created > 0 else [],
            "empty_message": "No permit applications were created during the selected reporting period.",
        },
    ]

    # Table 1: Complete Origin Barangay Breakdown
    origin_table_rows = []
    cum_pigs = 0
    for idx, row in enumerate(origin_rows_raw, start=1):
        pigs = row["pig_count"] or 0
        cum_pigs += pigs
        origin_table_rows.append({
            "rank": idx,
            "barangay": row["barangay__name"] or "Unknown",
            "permits": f"{row['permit_count']:,}",
            "heads": f"{pigs:,}",
            "share": f"{_pct(pigs, total_pigs):.1f}%",
            "cumulative": f"{_pct(cum_pigs, total_pigs):.1f}%",
        })

    # Table 2: Destinations & Transit Routes (Top 15 + Other if > 15 so totals reconcile 100%)
    sorted_dests = sorted(dest_map.items(), key=lambda kv: (-kv[1]["pigs"], -kv[1]["permits"], kv[0]))
    dest_table_rows = []
    dest_display_limit = 15
    for dest_name, info in sorted_dests[:dest_display_limit]:
        dest_table_rows.append({
            "destination": dest_name,
            "scope": info["scope"],
            "permits": f"{info['permits']:,}",
            "heads": f"{info['pigs']:,}",
            "share": f"{_pct(info['pigs'], total_pigs):.1f}%",
        })
    if len(sorted_dests) > dest_display_limit:
        rem = sorted_dests[dest_display_limit:]
        rem_permits = sum(v["permits"] for _, v in rem)
        rem_pigs = sum(v["pigs"] for _, v in rem)
        dest_table_rows.append({
            "destination": f"All Other Destinations ({len(rem)} routes)",
            "scope": "Mixed",
            "permits": f"{rem_permits:,}",
            "heads": f"{rem_pigs:,}",
            "share": f"{_pct(rem_pigs, total_pigs):.1f}%",
        })

    # Table 3: Swine Classification Breakdown
    swine_rows = []
    for field, label in SWINE_CLASS_META:
        cnt = pig_agg[field] or 0
        swine_rows.append({
            "classification": label,
            "heads": f"{cnt:,}",
            "share": f"{_pct(cnt, total_pigs):.1f}%",
        })

    # Table 4: Detailed Application Status Breakdown
    status_rows = []
    for status_val, status_label in PermitApplication.Status.choices:
        cnt = status_counts_raw.get(status_val, 0)
        if cnt > 0:
            status_rows.append({
                "status": status_label,
                "count": f"{cnt:,}",
                "share": f"{_pct(cnt, total_applications_created):.1f}%",
            })

    tables = [
        {
            "id": "origin_barangays",
            "title": "Origin Barangay Breakdown (Complete)",
            "subtitle": f"All {active_origin_barangays} barangays with issued transport permits in {period_label}",
            "columns": [
                {"key": "rank", "label": "#", "align": "center", "width_pct": 7},
                {"key": "barangay", "label": "Origin Barangay", "align": "left", "width_pct": 33},
                {"key": "permits", "label": "Permits", "align": "right", "width_pct": 15},
                {"key": "heads", "label": "Swine Heads", "align": "right", "width_pct": 17},
                {"key": "share", "label": "Volume Share", "align": "right", "width_pct": 14},
                {"key": "cumulative", "label": "Cumulative", "align": "right", "width_pct": 14},
            ],
            "rows": origin_table_rows,
            "totals_row": (
                {
                    "rank": "",
                    "barangay": f"Total ({active_origin_barangays} Active Barangays)",
                    "permits": f"{total_permits:,}*",
                    "heads": f"{total_pigs:,}",
                    "share": "100.0%",
                    "cumulative": "100.0%",
                }
                if origin_table_rows
                else None
            ),
            "footnote": "*Permit total reflects distinct issued permits; multi-origin permits appear under each origin barangay.",
            "empty_message": "No origin barangay shipments recorded in this reporting period.",
        },
        {
            "id": "destinations",
            "title": "Shipment Destinations & Transit Routes",
            "subtitle": (
                f"Top {dest_display_limit} of {len(sorted_dests)} destinations by swine volume (with remainder aggregated)"
                if len(sorted_dests) > dest_display_limit
                else f"Complete breakdown of all {len(sorted_dests)} recorded destinations"
            ),
            "columns": [
                {"key": "destination", "label": "Destination / Consignee Location", "align": "left", "width_pct": 42},
                {"key": "scope", "label": "Transit Scope", "align": "center", "width_pct": 18},
                {"key": "permits", "label": "Permits", "align": "right", "width_pct": 12},
                {"key": "heads", "label": "Swine Heads", "align": "right", "width_pct": 14},
                {"key": "share", "label": "Volume Share", "align": "right", "width_pct": 14},
            ],
            "rows": dest_table_rows,
            "totals_row": (
                {
                    "destination": f"Total ({len(sorted_dests)} Destinations)",
                    "scope": f"{inter_pct}% External",
                    "permits": f"{total_permits:,}",
                    "heads": f"{total_pigs:,}",
                    "share": "100.0%",
                }
                if dest_table_rows
                else None
            ),
            "empty_message": "No shipment destinations recorded in this reporting period.",
        },
        {
            "id": "swine_classes",
            "title": "Swine Volume by Classification",
            "subtitle": "Declared headcount across all six regulatory swine categories",
            "columns": [
                {"key": "classification", "label": "Swine Category", "align": "left", "width_pct": 54},
                {"key": "heads", "label": "Declared Heads", "align": "right", "width_pct": 24},
                {"key": "share", "label": "Share of Total", "align": "right", "width_pct": 22},
            ],
            "rows": swine_rows if total_pigs > 0 else [],
            "totals_row": (
                {"classification": "Total Swine Transported", "heads": f"{total_pigs:,}", "share": "100.0%"}
                if total_pigs > 0
                else None
            ),
            "empty_message": "No swine headcount recorded in this reporting period.",
        },
        {
            "id": "application_statuses",
            "title": "Application Workflow Status Breakdown",
            "subtitle": f"Current workflow status of all {total_applications_created:,} applications created in {period_label}",
            "columns": [
                {"key": "status", "label": "Application Status", "align": "left", "width_pct": 54},
                {"key": "count", "label": "Applications", "align": "right", "width_pct": 24},
                {"key": "share", "label": "Share", "align": "right", "width_pct": 22},
            ],
            "rows": status_rows,
            "totals_row": (
                {
                    "status": "Total Applications Created",
                    "count": f"{total_applications_created:,}",
                    "share": "100.0%",
                }
                if status_rows
                else None
            ),
            "empty_message": "No applications created during this reporting period.",
        },
    ]

    # Statistical Analysis
    analysis = []
    if total_permits > 0:
        peak_bucket = max(trend_chart_data, key=lambda item: item["value"])
        analysis.append({
            "title": "Issuance Pace & Peak Activity",
            "body": (
                f"Peak issuance occurred in {peak_bucket['label']} with {peak_bucket['value']:,} permits "
                f"({peak_bucket['secondary']:,} swine heads). Across the {(end_date - start_date).days + 1}-day "
                f"window, the office averaged {round(total_permits / max((end_date - start_date).days + 1, 1), 2)} "
                f"permits per calendar day."
            ),
        })
        analysis.append({
            "title": "Route & Turnaround Profile",
            "body": (
                f"External (inter-municipal) shipments accounted for {inter_count:,} permits ({inter_pct}%), "
                f"compared with {intra_count:,} intra-municipal permits ({intra_pct}%). "
                + (
                    f"Average end-to-end processing from application creation to permit issuance was "
                    f"{avg_issuance_hours} hours (based on {len(issuance_hours):,} timestamped issuances)."
                    if avg_issuance_hours is not None
                    else "End-to-end issuance timestamps were not available for permits in this window."
                )
            ),
        })

    # Strictly data-driven findings & recommendations
    findings = []
    recommendations = []

    if total_permits > 0:
        findings.append(
            f"Issued {total_permits:,} transport permits covering {total_pigs:,} swine heads across "
            f"{active_origin_barangays} origin barangays (mean {avg_pigs_per_permit} heads per permit)."
        )
        if origin_rows_raw:
            top_o = origin_rows_raw[0]
            findings.append(
                f"Top origin barangay was {top_o['barangay__name']} with {top_o['pig_count']:,} heads "
                f"({_pct(top_o['pig_count'], total_pigs)}% of period volume across {top_o['permit_count']:,} permits)."
            )
        if sorted_dests:
            top_d_name, top_d = sorted_dests[0]
            findings.append(
                f"Primary destination was {top_d_name} ({top_d['scope']}), receiving {top_d['pigs']:,} heads "
                f"across {top_d['permits']:,} permits ({_pct(top_d['pigs'], total_pigs)}% of volume)."
            )
        unverified_permits = total_permits - checked_count
        if unverified_permits > 0:
            findings.append(
                f"{unverified_permits:,} of {total_permits:,} issued permits ({_pct(unverified_permits, total_permits)}%) "
                f"have no recorded checkpoint QR verification scan."
            )
            if _pct(unverified_permits, total_permits) >= 25.0:
                recommendations.append(
                    f"Review checkpoint coverage for the {unverified_permits:,} unverified issued permits "
                    f"({_pct(unverified_permits, total_permits)}%), prioritizing high-volume corridors serving "
                    f"{sorted_dests[0][0] if sorted_dests else 'primary destinations'}."
                )
        unpaid_permits = total_permits - paid_count
        if unpaid_permits > 0:
            findings.append(
                f"{unpaid_permits:,} issued permits ({_pct(unpaid_permits, total_permits)}%) remain marked unpaid."
            )
            recommendations.append(
                f"Follow up on {unpaid_permits:,} unpaid issued permits to reconcile payment status before expiry."
            )
    else:
        findings.append(f"Zero transport permits were issued during {period_label}.")

    if rejected_apps > 0:
        findings.append(
            f"OPV rejected {rejected_apps:,} of {total_applications_created:,} applications created in this period "
            f"({_pct(rejected_apps, total_applications_created)}%)."
        )
        if _pct(rejected_apps, total_applications_created) >= 10.0:
            recommendations.append(
                f"Audit the {rejected_apps:,} OPV-rejected applications to identify recurring document or veterinary "
                f"compliance deficiencies among applicants."
            )

    if avg_opv_hours is not None and avg_opv_hours > 24.0:
        recommendations.append(
            f"Average OPV validation turnaround reached {avg_opv_hours} hours; review OPV queue handoffs to keep "
            f"pre-transport clearance within 24 hours."
        )

    methodology = {
        "data_sources": [
            "IssuedPermit (filtered by date_issued within reporting period) for permit issuance, volume, route, and payment totals.",
            "TransportOrigin linked to issued permits for origin barangay and 6-category swine headcounts.",
            "PermitApplication (filtered by created_at within reporting period) for application pipeline status distribution.",
            "OPVValidation (validated_at) and PermitApplication (created_at, issued_at) for processing turnaround calculations.",
        ],
        "definitions": [
            "Inter-Municipal Shipment: Issued permit whose destination does not contain 'Sariaya'; all others are classified Intra-Municipal.",
            "Processing Time: Elapsed hours between application created_at and issued_at (or OPV validated_at), excluding records with missing timestamps.",
        ],
        "limitations": [
            "Consignee identity is represented by the destination field on PermitApplication; no separate consignee directory table exists.",
            "Multi-origin permits appear once per origin barangay in Table 1; the table total row reports distinct issued permits to avoid double-counting.",
        ],
    }

    return _base_envelope(
        report_type="permit_issuance",
        report_code="FP-STAT-PI",
        report_title="Permit Issuance Summary Report",
        subtitle="Statistical Analysis of Livestock Transport Permits, Swine Volumes, and Transit Routes",
        start_date=start_date,
        end_date=end_date,
        requesting_user=requesting_user,
        data_scope=f"Issued permits ({total_permits:,}) and applications filed ({total_applications_created:,}) in period",
        executive_summary=executive_summary,
        kpis=kpis,
        charts=charts,
        tables=tables,
        analysis=analysis,
        findings=findings,
        recommendations=recommendations,
        methodology=methodology,
    )


# ---------------------------------------------------------------------------
# 2. BARANGAY VOLUME DISTRIBUTION
# ---------------------------------------------------------------------------

def _latest_hog_survey_by_barangay():
    """Return {barangay_id: {'total_pigs': int, 'survey_date': date}} using each barangay's latest survey date."""
    latest_dates = (
        HogSurvey.objects.filter(survey_date__isnull=False)
        .values("barangay_id")
        .annotate(latest_date=Max("survey_date"))
    )
    date_lookup = {row["barangay_id"]: row["latest_date"] for row in latest_dates}
    if not date_lookup:
        return {}

    # Query matching latest-date rows in a single pass
    q_filter = Q()
    for b_id, s_date in date_lookup.items():
        q_filter |= Q(barangay_id=b_id, survey_date=s_date)

    sums = (
        HogSurvey.objects.filter(q_filter)
        .values("barangay_id", "survey_date")
        .annotate(standing_pigs=Sum("total_pigs"), farmer_count=Count("id"))
    )
    return {
        row["barangay_id"]: {
            "standing_pigs": row["standing_pigs"] or 0,
            "survey_date": row["survey_date"],
            "farmer_count": row["farmer_count"] or 0,
        }
        for row in sums
    }


def build_barangay_distribution_report(start_date, end_date, requesting_user=None):
    """Statistical report on livestock transport volume distribution across origin barangays."""
    total_barangays = Barangay.objects.count()
    survey_by_barangay = _latest_hog_survey_by_barangay()

    # Canonical movement dataset: TransportOrigin rows belonging to IssuedPermits in the period
    issued_permits_qs = IssuedPermit.objects.filter(date_issued__range=[start_date, end_date])
    distinct_permits_total = issued_permits_qs.count()

    issued_origins_qs = TransportOrigin.objects.filter(
        application__issued_permit__date_issued__range=[start_date, end_date]
    )

    barangay_stats = list(
        issued_origins_qs.values("barangay_id", "barangay__name")
        .annotate(
            total_pigs=Sum("number_of_pigs"),
            permit_count=Count("application", distinct=True),
            fattener=Sum("fattener"),
            grower=Sum("grower"),
            starter=Sum("starter"),
            inahin=Sum("inahin"),
            barako=Sum("barako"),
            bulaw=Sum("bulaw"),
        )
        .order_by("-total_pigs", "barangay__name")
    )

    # Also compute submitted application volume for context/comparison (distinct applications, no double-count)
    submitted_apps_total = PermitApplication.objects.filter(
        created_at__date__range=[start_date, end_date]
    ).count()

    total_pigs = sum(s["total_pigs"] or 0 for s in barangay_stats)
    active_barangays = len(barangay_stats)
    inactive_barangays = max(total_barangays - active_barangays, 0)

    top_3 = barangay_stats[:3]
    top_5 = barangay_stats[:5]
    top_3_pigs = sum(b["total_pigs"] or 0 for b in top_3)
    top_5_pigs = sum(b["total_pigs"] or 0 for b in top_5)
    top_3_pct = _pct(top_3_pigs, total_pigs)
    top_5_pct = _pct(top_5_pigs, total_pigs)

    # Herfindahl-Hirschman Index (HHI) on volume shares (0-10,000 scale) for objective concentration measurement
    hhi = (
        round(sum((_pct(s["total_pigs"] or 0, total_pigs, 4)) ** 2 for s in barangay_stats))
        if total_pigs > 0
        else None
    )

    total_surveyed_stock = sum(v["standing_pigs"] for v in survey_by_barangay.values())
    surveyed_barangays_count = len(survey_by_barangay)

    # Volume tier classification (High >= 10%, Moderate 3% - <10%, Low < 3%)
    tiers = {
        "High Volume (>= 10% share)": {"count": 0, "pigs": 0},
        "Moderate Volume (3.0% - 9.9%)": {"count": 0, "pigs": 0},
        "Low Volume (< 3.0% share)": {"count": 0, "pigs": 0},
        "Zero Movement Recorded": {"count": inactive_barangays, "pigs": 0},
    }

    ranking_rows = []
    cum_pigs = 0
    for idx, stat in enumerate(barangay_stats, start=1):
        b_id = stat["barangay_id"]
        b_name = stat["barangay__name"] or "Unknown"
        pigs = stat["total_pigs"] or 0
        permits = stat["permit_count"] or 0
        share_val = _pct(pigs, total_pigs)
        cum_pigs += pigs
        cum_share = _pct(cum_pigs, total_pigs)

        if share_val >= 10.0:
            tier_label = "High"
            tiers["High Volume (>= 10% share)"]["count"] += 1
            tiers["High Volume (>= 10% share)"]["pigs"] += pigs
        elif share_val >= 3.0:
            tier_label = "Moderate"
            tiers["Moderate Volume (3.0% - 9.9%)"]["count"] += 1
            tiers["Moderate Volume (3.0% - 9.9%)"]["pigs"] += pigs
        else:
            tier_label = "Low"
            tiers["Low Volume (< 3.0% share)"]["count"] += 1
            tiers["Low Volume (< 3.0% share)"]["pigs"] += pigs

        survey_info = survey_by_barangay.get(b_id)
        if survey_info:
            stock_str = f"{survey_info['standing_pigs']:,}"
            ratio_str = f"{_pct(pigs, survey_info['standing_pigs'])}%" if survey_info["standing_pigs"] > 0 else "N/A"
        else:
            stock_str = "No survey"
            ratio_str = "N/A"

        ranking_rows.append({
            "rank": idx,
            "barangay": b_name,
            "permits": f"{permits:,}",
            "heads": f"{pigs:,}",
            "share": f"{share_val:.1f}%",
            "cumulative": f"{cum_share:.1f}%",
            "tier": tier_label,
            "survey_stock": stock_str,
            "movement_ratio": ratio_str,
        })

    # Swine class totals across issued origins
    swine_totals = {
        field: sum(s[field] or 0 for s in barangay_stats)
        for field, _ in SWINE_CLASS_META
    }

    period_label = format_period_label(start_date, end_date)
    if total_pigs > 0:
        top_3_desc = ", ".join(
            f"{b['barangay__name']} ({b['total_pigs']:,} heads)" for b in top_3
        )
        executive_summary = (
            f"During {period_label}, a total of {total_pigs:,} swine heads were authorized for transport across "
            f"{distinct_permits_total:,} issued permits originating from {active_barangays} of {total_barangays} "
            f"registered barangays in Sariaya ({inactive_barangays} barangays recorded zero outbound permits). "
            f"The top 3 origin barangays — {top_3_desc} — accounted for {top_3_pct}% of total municipal movement volume "
            f"(top 5 share: {top_5_pct}%)."
        )
    else:
        executive_summary = (
            f"No issued livestock transport movements were recorded across Sariaya's {total_barangays} barangays "
            f"during {period_label}. Latest HogSurvey baselines cover {surveyed_barangays_count} barangays "
            f"with {total_surveyed_stock:,} standing swine heads."
        )

    kpis = [
        {
            "label": "Authorized Swine Volume",
            "value": f"{total_pigs:,}",
            "sublabel": f"Across {distinct_permits_total:,} distinct issued permits",
        },
        {
            "label": "Active Origin Barangays",
            "value": f"{active_barangays} / {total_barangays}",
            "sublabel": f"{inactive_barangays} barangays with zero movement",
        },
        {
            "label": "Top-3 Concentration",
            "value": f"{top_3_pct}%" if total_pigs else "N/A",
            "sublabel": f"Top-5 share: {top_5_pct}%" if total_pigs else "No movement data",
        },
        {
            "label": "Latest Surveyed Stock",
            "value": f"{total_surveyed_stock:,}" if surveyed_barangays_count else "N/A",
            "sublabel": (
                f"Across {surveyed_barangays_count} surveyed barangays"
                if surveyed_barangays_count
                else "No HogSurvey records"
            ),
        },
    ]

    top_10_chart_data = [
        {"label": b["barangay__name"], "value": b["total_pigs"] or 0, "secondary": b["permit_count"] or 0}
        for b in barangay_stats[:10]
    ]
    swine_chart_data = [
        {"label": label, "value": swine_totals[field]}
        for field, label in SWINE_CLASS_META
        if swine_totals[field] > 0
    ]

    charts = [
        {
            "id": "top_barangays",
            "title": (
                f"Top 10 Origin Barangays by Swine Volume (of {active_barangays} Active)"
                if active_barangays > 10
                else f"Origin Barangays by Swine Volume (All {active_barangays} Active)"
            ),
            "subtitle": "Complete ranking of all active barangays is provided in Table 1 below",
            "type": "horizontal_bar",
            "series_label": "Swine Heads",
            "data": top_10_chart_data,
            "empty_message": "No barangay livestock movements recorded in this reporting period.",
        },
        {
            "id": "swine_composition",
            "title": "Swine Volume by Category",
            "subtitle": "Headcount distribution across all six livestock classifications",
            "type": "bar",
            "series_label": "Swine Heads",
            "data": swine_chart_data,
            "empty_message": "No swine headcounts recorded in this reporting period.",
        },
    ]

    cluster_rows = []
    for tier_name, info in tiers.items():
        cluster_rows.append({
            "tier": tier_name,
            "barangays": f"{info['count']:,}",
            "brgy_share": f"{_pct(info['count'], total_barangays):.1f}%",
            "heads": f"{info['pigs']:,}",
            "vol_share": f"{_pct(info['pigs'], total_pigs):.1f}%" if total_pigs else "0.0%",
        })

    tables = [
        {
            "id": "barangay_rankings",
            "title": "Complete Barangay Livestock Movement Ranking",
            "subtitle": f"All {active_barangays} active origin barangays ranked by authorized swine volume ({inactive_barangays} barangays had 0 movements)",
            "columns": [
                {"key": "rank", "label": "Rank", "align": "center", "width_pct": 6},
                {"key": "barangay", "label": "Barangay", "align": "left", "width_pct": 21},
                {"key": "permits", "label": "Permits", "align": "right", "width_pct": 10},
                {"key": "heads", "label": "Swine Heads", "align": "right", "width_pct": 12},
                {"key": "share", "label": "% Share", "align": "right", "width_pct": 10},
                {"key": "cumulative", "label": "Cum. %", "align": "right", "width_pct": 9},
                {"key": "tier", "label": "Cluster", "align": "center", "width_pct": 10},
                {"key": "survey_stock", "label": "Survey Stock", "align": "right", "width_pct": 12},
                {"key": "movement_ratio", "label": "Move/Stock", "align": "right", "width_pct": 10},
            ],
            "rows": ranking_rows,
            "totals_row": (
                {
                    "rank": "",
                    "barangay": f"Total ({active_barangays} Active)",
                    "permits": f"{distinct_permits_total:,}*",
                    "heads": f"{total_pigs:,}",
                    "share": "100.0%",
                    "cumulative": "100.0%",
                    "tier": "—",
                    "survey_stock": f"{total_surveyed_stock:,}" if surveyed_barangays_count else "N/A",
                    "movement_ratio": (
                        f"{_pct(total_pigs, total_surveyed_stock)}%"
                        if total_surveyed_stock > 0
                        else "N/A"
                    ),
                }
                if ranking_rows
                else None
            ),
            "footnote": "*Distinct issued permits across Sariaya; multi-origin permits appear under each origin barangay.",
            "empty_message": "No barangay movements recorded during the selected reporting period.",
        },
        {
            "id": "cluster_concentration",
            "title": "Production Cluster & Volume Concentration Summary",
            "subtitle": f"Distribution of all {total_barangays} municipal barangays by volume concentration tier",
            "columns": [
                {"key": "tier", "label": "Volume Concentration Tier", "align": "left", "width_pct": 38},
                {"key": "barangays", "label": "Barangays", "align": "right", "width_pct": 14},
                {"key": "brgy_share", "label": "% of Barangays", "align": "right", "width_pct": 16},
                {"key": "heads", "label": "Swine Heads", "align": "right", "width_pct": 16},
                {"key": "vol_share", "label": "% of Volume", "align": "right", "width_pct": 16},
            ],
            "rows": cluster_rows,
            "totals_row": {
                "tier": "Municipal Total",
                "barangays": f"{total_barangays:,}",
                "brgy_share": "100.0%",
                "heads": f"{total_pigs:,}",
                "vol_share": "100.0%" if total_pigs else "0.0%",
            },
            "empty_message": "No barangay records available.",
        },
    ]

    analysis = []
    if total_pigs > 0:
        concentration_label = (
            "highly concentrated" if hhi and hhi >= 2500
            else "moderately concentrated" if hhi and hhi >= 1500
            else "broadly distributed"
        )
        analysis.append({
            "title": "Spatial Concentration & Production Clusters",
            "body": (
                f"Livestock transport volume is {concentration_label} across active barangays "
                f"(Herfindahl-Hirschman Index: {hhi:,} on a 0-10,000 scale). "
                f"High-volume clusters (>=10% share each) comprised {tiers['High Volume (>= 10% share)']['count']} "
                f"barangay(s) moving {tiers['High Volume (>= 10% share)']['pigs']:,} heads "
                f"({_pct(tiers['High Volume (>= 10% share)']['pigs'], total_pigs)}% of municipal volume)."
            ),
        })
        analysis.append({
            "title": "Movement vs. Surveyed Standing Inventory",
            "body": (
                f"Latest HogSurvey records cover {surveyed_barangays_count} of {total_barangays} barangays "
                f"with {total_surveyed_stock:,} standing heads. "
                f"In parallel, {submitted_apps_total:,} total permit applications were filed during the period."
            ),
        })

    findings = []
    recommendations = []
    if total_pigs > 0:
        findings.append(
            f"{active_barangays} of {total_barangays} barangays ({_pct(active_barangays, total_barangays)}%) "
            f"originated authorized swine shipments totaling {total_pigs:,} heads."
        )
        findings.append(
            f"Top 3 origin barangays accounted for {top_3_pct}% ({top_3_pigs:,} heads) of total movement volume."
        )
        unsurveyed_active = [
            s["barangay__name"] for s in barangay_stats if s["barangay_id"] not in survey_by_barangay
        ]
        if unsurveyed_active:
            findings.append(
                f"{len(unsurveyed_active)} active shipping barangay(s) have no HogSurvey baseline on file: "
                f"{', '.join(unsurveyed_active[:6])}{'...' if len(unsurveyed_active) > 6 else ''}."
            )
            recommendations.append(
                f"Prioritize HogSurvey data collection in the {len(unsurveyed_active)} active origin barangay(s) "
                f"currently lacking standing inventory baselines."
            )
        if top_3_pct >= 50.0 and top_3:
            high_names = ", ".join(b["barangay__name"] for b in top_3)
            recommendations.append(
                f"Focus routine biosecurity surveillance and veterinary pre-movement inspections on the top "
                f"volume cluster ({high_names}), which represents {top_3_pct}% of outbound swine traffic."
            )
    else:
        findings.append(f"No issued livestock movements were recorded across Sariaya barangays during {period_label}.")

    methodology = {
        "data_sources": [
            "TransportOrigin linked to IssuedPermit (date_issued within reporting period) for canonical authorized movement volume.",
            "Barangay master registry for total municipal barangay denominator.",
            "HogSurvey (latest survey_date per barangay, summed across all surveyed raisers on that date) for standing inventory comparison.",
        ],
        "definitions": [
            "Volume Concentration Tiers: High (>=10% of period volume), Moderate (3.0%-9.9%), Low (<3.0%), Zero Movement (0 heads).",
            "Herfindahl-Hirschman Index (HHI): Sum of squared percentage volume shares across active barangays (0-10,000; higher indicates greater geographic concentration).",
            "Move/Stock Ratio: Period authorized movement divided by latest surveyed standing inventory for that barangay.",
        ],
        "limitations": [
            "Statutory ASF color-zone classifications (Red/Pink/Yellow/Green) are not stored as a database attribute on Barangay; cluster analysis reflects observed transport volume concentration and HogSurvey baselines.",
            "Barangays without HogSurvey entries are explicitly marked 'No survey' rather than treated as zero inventory.",
        ],
    }

    return _base_envelope(
        report_type="barangay_distribution",
        report_code="FP-STAT-BD",
        report_title="Barangay Volume Distribution Report",
        subtitle="Spatial Livestock Movement Rankings, Production Clusters, and Inventory Comparison",
        start_date=start_date,
        end_date=end_date,
        requesting_user=requesting_user,
        data_scope=f"{total_barangays} registered barangays; {distinct_permits_total:,} issued permits in period",
        executive_summary=executive_summary,
        kpis=kpis,
        charts=charts,
        tables=tables,
        analysis=analysis,
        findings=findings,
        recommendations=recommendations,
        methodology=methodology,
    )


# ---------------------------------------------------------------------------
# 3. FIELD INSPECTION AUDIT
# ---------------------------------------------------------------------------

def build_inspector_audit_report(start_date, end_date, requesting_user=None):
    """Operational audit report on checkpoint inspections, QR verifications, and transit compliance."""
    logs_qs = (
        InspectorLogs.objects.filter(scanned_at__date__range=[start_date, end_date])
        .select_related("inspector", "application__issued_permit", "application__farmer")
        .prefetch_related("application__origins__barangay")
        .order_by("-scanned_at")
    )
    logs = list(logs_qs)
    total_scans = len(logs)

    issued_in_period_qs = (
        IssuedPermit.objects.filter(date_issued__range=[start_date, end_date])
        .select_related("application__farmer")
        .prefetch_related("application__origins__barangay")
        .order_by("-date_issued")
    )
    issued_in_period = list(issued_in_period_qs)
    total_issued_in_period = len(issued_in_period)

    verified_issued_in_period = [p for p in issued_in_period if p.application.is_checked]
    unverified_issued_in_period = [p for p in issued_in_period if not p.application.is_checked]
    coverage_rate = _pct(len(verified_issued_in_period), total_issued_in_period) if total_issued_in_period else None

    today = timezone.localdate()
    expired_unverified = [
        p for p in unverified_issued_in_period if p.valid_until and p.valid_until < today
    ]

    unique_scanned_app_ids = set()
    active_inspector_ids = set()
    total_pigs_verified = 0
    gps_tagged_scans = 0
    night_scans = 0  # 18:00 - 05:59 local time

    checkpoint_map = defaultdict(lambda: {"scans": 0, "apps": set(), "pigs": 0, "gps": 0})
    officer_map = defaultdict(lambda: {"name": "", "username": "", "scans": 0, "apps": set(), "days": set()})

    granularity = _bucket_granularity(start_date, end_date)
    trend_buckets = _generate_date_buckets(start_date, end_date, granularity)
    trend_scans = {k: 0 for k, _ in trend_buckets}

    scan_log_rows = []
    for log in logs:
        app = log.application
        issued = getattr(app, "issued_permit", None)
        permit_num = issued.permit_number if issued else app.application_id
        pigs = sum(o.number_of_pigs for o in app.origins.all())

        if app.id not in unique_scanned_app_ids:
            unique_scanned_app_ids.add(app.id)
            total_pigs_verified += pigs

        has_gps = bool(log.lat and log.longi)
        if has_gps:
            gps_tagged_scans += 1

        local_dt = timezone.localtime(log.scanned_at)
        if local_dt.hour >= 18 or local_dt.hour < 6:
            night_scans += 1

        b_key, _ = _bucket_key_and_label(local_dt.date(), granularity)
        if b_key in trend_scans:
            trend_scans[b_key] += 1

        cp_name = _extract_checkpoint_name(log.notes)
        cp = checkpoint_map[cp_name]
        cp["scans"] += 1
        if app.id not in cp["apps"]:
            cp["apps"].add(app.id)
            cp["pigs"] += pigs
        if has_gps:
            cp["gps"] += 1

        insp = log.inspector
        insp_key = insp.id if insp else 0
        if insp:
            active_inspector_ids.add(insp.id)
        off = officer_map[insp_key]
        off["name"] = (insp.get_full_name() or insp.username) if insp else "Former / Unassigned Inspector"
        off["username"] = insp.username if insp else "N/A"
        off["scans"] += 1
        off["apps"].add(app.id)
        off["days"].add(local_dt.date())

        scan_log_rows.append({
            "timestamp": local_dt.strftime("%Y-%m-%d %I:%M %p"),
            "permit_number": permit_num,
            "inspector": off["name"],
            "checkpoint": cp_name,
            "heads": f"{pigs:,}",
            "gps": f"{log.lat:.4f}, {log.longi:.4f}" if has_gps else "Not recorded",
        })

    unique_permits_verified = len(unique_scanned_app_ids)
    active_inspectors = len(active_inspector_ids)
    gps_pct = _pct(gps_tagged_scans, total_scans) if total_scans else None
    night_pct = _pct(night_scans, total_scans) if total_scans else None

    period_label = format_period_label(start_date, end_date)
    if total_scans > 0:
        executive_summary = (
            f"During {period_label}, field inspectors recorded {total_scans:,} mobile QR checkpoint verifications "
            f"covering {unique_permits_verified:,} unique permits and {total_pigs_verified:,} declared swine heads "
            f"across {active_inspectors} active enforcement officer(s). "
            + (
                f"Among {total_issued_in_period:,} permits issued during this window, {len(verified_issued_in_period):,} "
                f"({coverage_rate}%) were verified at checkpoints, leaving {len(unverified_issued_in_period):,} "
                f"unverified ({len(expired_unverified):,} already past permit validity)."
                if total_issued_in_period
                else "No new permits were issued within this period for coverage-rate comparison."
            )
        )
    else:
        executive_summary = (
            f"No field checkpoint QR verifications were logged during {period_label}. "
            f"A total of {total_issued_in_period:,} permits were issued during this period "
            f"({len(unverified_issued_in_period):,} unverified; {len(expired_unverified):,} expired without verification)."
        )

    kpis = [
        {
            "label": "Total QR Inspections",
            "value": f"{total_scans:,}",
            "sublabel": f"{unique_permits_verified:,} unique permits verified",
        },
        {
            "label": "Verification Coverage",
            "value": f"{coverage_rate}%" if coverage_rate is not None else "N/A",
            "sublabel": (
                f"{len(verified_issued_in_period):,} of {total_issued_in_period:,} issued permits"
                if total_issued_in_period
                else "No permits issued in period"
            ),
        },
        {
            "label": "Unverified Permits",
            "value": f"{len(unverified_issued_in_period):,}",
            "sublabel": f"{len(expired_unverified):,} expired without scan",
        },
        {
            "label": "Active Field Inspectors",
            "value": f"{active_inspectors:,}",
            "sublabel": f"{total_pigs_verified:,} swine heads inspected",
        },
        {
            "label": "GPS-Tagged Scans",
            "value": f"{gps_pct}%" if gps_pct is not None else "N/A",
            "sublabel": f"{gps_tagged_scans:,} of {total_scans:,} scans" if total_scans else "No scans logged",
        },
        {
            "label": "Failed QR Attempts",
            "value": "Not Tracked",
            "sublabel": "System logs verified scans only",
        },
    ]

    trend_chart_data = [
        {"label": label, "value": trend_scans[key]}
        for key, label in trend_buckets
    ]
    sorted_checkpoints = sorted(checkpoint_map.items(), key=lambda kv: (-kv[1]["scans"], kv[0]))
    checkpoint_chart_data = [
        {"label": name, "value": info["scans"]}
        for name, info in sorted_checkpoints[:10]
    ]

    charts = [
        {
            "id": "inspection_trend",
            "title": f"Checkpoint Verification Trend ({granularity.capitalize()})",
            "subtitle": f"QR verification scans logged over {period_label}",
            "type": "bar",
            "series_label": "Verifications",
            "data": trend_chart_data if total_scans > 0 else [],
            "empty_message": "No inspection scans were logged during the selected reporting period.",
        },
        {
            "id": "checkpoint_activity",
            "title": "Inspection Activity by Checkpoint",
            "subtitle": "Distribution of logged scans across identified checkpoint locations",
            "type": "horizontal_bar",
            "series_label": "Scans Logged",
            "data": checkpoint_chart_data,
            "empty_message": "No checkpoint scan locations recorded in this period.",
        },
    ]

    # Table 1: Checkpoint Breakdown
    checkpoint_rows = [
        {
            "checkpoint": name,
            "scans": f"{info['scans']:,}",
            "permits": f"{len(info['apps']):,}",
            "heads": f"{info['pigs']:,}",
            "share": f"{_pct(info['scans'], total_scans):.1f}%",
            "gps": f"{_pct(info['gps'], info['scans']):.1f}%",
        }
        for name, info in sorted_checkpoints
    ]

    # Table 2: Complete Inspector Breakdown (no top-5 truncation)
    sorted_officers = sorted(officer_map.values(), key=lambda o: (-o["scans"], o["name"]))
    officer_rows = [
        {
            "officer": o["name"],
            "username": o["username"],
            "scans": f"{o['scans']:,}",
            "permits": f"{len(o['apps']):,}",
            "active_days": f"{len(o['days']):,}",
            "share": f"{_pct(o['scans'], total_scans):.1f}%",
        }
        for o in sorted_officers
    ]

    # Table 3: Unverified Issued Permits (Compliance Exceptions)
    unverified_rows = []
    unverified_limit = 50
    for p in unverified_issued_in_period[:unverified_limit]:
        app = p.application
        origins = ", ".join(o.barangay.name for o in app.origins.all()) or "N/A"
        pigs = sum(o.number_of_pigs for o in app.origins.all())
        is_exp = bool(p.valid_until and p.valid_until < today)
        unverified_rows.append({
            "permit_number": p.permit_number,
            "date_issued": p.date_issued.strftime("%Y-%m-%d"),
            "valid_until": p.valid_until.strftime("%Y-%m-%d") if p.valid_until else "N/A",
            "origin": origins,
            "destination": app.destination,
            "heads": f"{pigs:,}",
            "status": "Expired Unverified" if is_exp else "Active Unverified",
        })

    # Table 4: Recent QR Verification Timestamp Register (up to 50 in PDF, complete in CSV)
    scan_display_limit = 50
    scan_display_rows = scan_log_rows[:scan_display_limit]

    tables = [
        {
            "id": "checkpoints",
            "title": "Inspection Activity by Checkpoint",
            "subtitle": f"Complete breakdown of all {len(checkpoint_rows)} checkpoint location groups in {period_label}",
            "columns": [
                {"key": "checkpoint", "label": "Checkpoint / Location", "align": "left", "width_pct": 38},
                {"key": "scans", "label": "Scans", "align": "right", "width_pct": 12},
                {"key": "permits", "label": "Permits", "align": "right", "width_pct": 12},
                {"key": "heads", "label": "Swine Heads", "align": "right", "width_pct": 14},
                {"key": "share", "label": "Scan Share", "align": "right", "width_pct": 12},
                {"key": "gps", "label": "GPS Tagged", "align": "right", "width_pct": 12},
            ],
            "rows": checkpoint_rows,
            "totals_row": (
                {
                    "checkpoint": "Total Checkpoint Activity",
                    "scans": f"{total_scans:,}",
                    "permits": f"{unique_permits_verified:,}",
                    "heads": f"{total_pigs_verified:,}",
                    "share": "100.0%",
                    "gps": f"{gps_pct:.1f}%" if gps_pct is not None else "N/A",
                }
                if checkpoint_rows
                else None
            ),
            "empty_message": "No checkpoint verification records logged in this period.",
        },
        {
            "id": "inspectors",
            "title": "Enforcement Officer Activity Breakdown (Complete)",
            "subtitle": f"All {len(officer_rows)} active field inspectors during {period_label}",
            "columns": [
                {"key": "officer", "label": "Inspector Name", "align": "left", "width_pct": 32},
                {"key": "username", "label": "Username", "align": "left", "width_pct": 20},
                {"key": "scans", "label": "Scans", "align": "right", "width_pct": 12},
                {"key": "permits", "label": "Unique Permits", "align": "right", "width_pct": 14},
                {"key": "active_days", "label": "Active Days", "align": "right", "width_pct": 11},
                {"key": "share", "label": "Share", "align": "right", "width_pct": 11},
            ],
            "rows": officer_rows,
            "totals_row": (
                {
                    "officer": f"Total ({active_inspectors} Officers)",
                    "username": "—",
                    "scans": f"{total_scans:,}",
                    "permits": f"{unique_permits_verified:,}",
                    "active_days": "—",
                    "share": "100.0%",
                }
                if officer_rows
                else None
            ),
            "empty_message": "No inspector activity recorded in this period.",
        },
        {
            "id": "unverified_exceptions",
            "title": "Compliance Exceptions — Unverified Issued Permits",
            "subtitle": (
                f"Showing {len(unverified_rows)} of {len(unverified_issued_in_period):,} unverified permits "
                f"(export CSV for complete register)"
                if len(unverified_issued_in_period) > unverified_limit
                else f"Complete list of all {len(unverified_issued_in_period):,} issued permits with no checkpoint scan"
            ),
            "columns": [
                {"key": "permit_number", "label": "Permit #", "align": "left", "width_pct": 15},
                {"key": "date_issued", "label": "Issued", "align": "center", "width_pct": 12},
                {"key": "valid_until", "label": "Valid Until", "align": "center", "width_pct": 12},
                {"key": "origin", "label": "Origin", "align": "left", "width_pct": 17},
                {"key": "destination", "label": "Destination", "align": "left", "width_pct": 20},
                {"key": "heads", "label": "Heads", "align": "right", "width_pct": 9},
                {"key": "status", "label": "Exception Status", "align": "center", "width_pct": 15},
            ],
            "rows": unverified_rows,
            "totals_row": None,
            "empty_message": "All permits issued during this period were verified at checkpoints.",
        },
        {
            "id": "verification_timestamps",
            "title": "QR Verification Timestamp Register",
            "subtitle": (
                f"Most recent {scan_display_limit} of {total_scans:,} scan logs (export CSV for complete log)"
                if total_scans > scan_display_limit
                else f"Complete register of all {total_scans:,} QR verification timestamps"
            ),
            "columns": [
                {"key": "timestamp", "label": "Scan Timestamp", "align": "left", "width_pct": 21},
                {"key": "permit_number", "label": "Permit #", "align": "left", "width_pct": 15},
                {"key": "inspector", "label": "Inspector", "align": "left", "width_pct": 18},
                {"key": "checkpoint", "label": "Checkpoint", "align": "left", "width_pct": 21},
                {"key": "heads", "label": "Heads", "align": "right", "width_pct": 8},
                {"key": "gps", "label": "GPS Coordinates", "align": "right", "width_pct": 17},
            ],
            "rows": scan_display_rows,
            "totals_row": None,
            "empty_message": "No QR verification timestamps logged in this period.",
        },
    ]

    analysis = []
    if total_scans > 0:
        analysis.append({
            "title": "Shift & Coverage Profile",
            "body": (
                f"Nighttime checkpoint verifications (6:00 PM - 5:59 AM) accounted for {night_scans:,} of "
                f"{total_scans:,} scans ({night_pct}%), while daytime scans accounted for "
                f"{total_scans - night_scans:,} ({round(100.0 - night_pct, 1)}%). "
                f"GPS coordinates were captured on {gps_tagged_scans:,} scans ({gps_pct}%)."
            ),
        })

    findings = []
    recommendations = []
    if total_scans > 0:
        findings.append(
            f"Logged {total_scans:,} checkpoint QR verifications across {active_inspectors} active inspector(s), "
            f"auditing {unique_permits_verified:,} unique permits ({total_pigs_verified:,} swine heads)."
        )
        if sorted_checkpoints:
            top_cp_name, top_cp = sorted_checkpoints[0]
            findings.append(
                f"Highest scan volume occurred at '{top_cp_name}' with {top_cp['scans']:,} verifications "
                f"({_pct(top_cp['scans'], total_scans)}% of all scans)."
            )
    else:
        findings.append(f"Zero field checkpoint verifications were logged during {period_label}.")

    if expired_unverified:
        findings.append(
            f"{len(expired_unverified):,} permit(s) issued in this period expired without any recorded checkpoint verification."
        )
        recommendations.append(
            f"Investigate the {len(expired_unverified):,} expired-unverified permits to determine whether shipments "
            f"bypassed checkpoints, were cancelled off-system, or experienced scanner outages."
        )

    if total_scans > 0 and gps_pct is not None and gps_pct < 80.0:
        findings.append(
            f"Only {gps_pct}% of logged scans included valid GPS coordinates ({total_scans - gps_tagged_scans:,} missing GPS)."
        )
        recommendations.append(
            "Verify mobile device location permissions for field inspectors to improve GPS geotag completeness."
        )

    methodology = {
        "data_sources": [
            "InspectorLogs (filtered by scanned_at within reporting period) for QR verification counts, timestamps, officers, and GPS coordinates.",
            "IssuedPermit (filtered by date_issued within reporting period) and PermitApplication.is_checked for verification coverage and unverified permit exceptions.",
        ],
        "definitions": [
            "Verification Coverage Rate: Percentage of permits issued in the reporting period whose PermitApplication.is_checked flag is True.",
            "Checkpoint Location: Extracted from structured 'Scanned at <Checkpoint>' text in InspectorLogs.notes; entries without a location label are grouped under 'Unspecified / Mobile Field Scan'.",
            "Expired Unverified: Permit issued in the reporting period with is_checked=False and valid_until earlier than the report generation date.",
        ],
        "limitations": [
            "Failed, expired, or invalid QR scan attempts are not persisted in the FarmPass database (InspectorLogs stores successful verifications only). Failed verification counts are reported as 'Not Tracked' rather than zero.",
            "InspectorLogs has a one-to-one relationship with PermitApplication, so each permit records at most one checkpoint verification log.",
        ],
    }

    return _base_envelope(
        report_type="inspector_logs",
        report_code="FP-STAT-FI",
        report_title="Field Inspection Audit Report",
        subtitle="Checkpoint Enforcement Activity, QR Verification Coverage, and Compliance Exceptions",
        start_date=start_date,
        end_date=end_date,
        requesting_user=requesting_user,
        data_scope=f"{total_scans:,} scan logs and {total_issued_in_period:,} issued permits in period",
        executive_summary=executive_summary,
        kpis=kpis,
        charts=charts,
        tables=tables,
        analysis=analysis,
        findings=findings,
        recommendations=recommendations,
        methodology=methodology,
    )


# ---------------------------------------------------------------------------
# 4. REVENUE & COLLECTION REPORT
# ---------------------------------------------------------------------------

def build_revenue_collection_report(start_date, end_date, requesting_user=None):
    """Financial & operational report on regulatory fee collections, Xendit settlements, and reconciliation."""
    # Canonical cleared payments: SUCCESS or CONFIRMED, filtered by confirmed_at (fallback to created_at)
    cleared_qs = (
        PaymentHistory.objects.filter(
            status__in=[PaymentHistory.Status.SUCCESS, PaymentHistory.Status.CONFIRMED]
        )
        .filter(
            Q(confirmed_at__date__range=[start_date, end_date])
            | Q(confirmed_at__isnull=True, created_at__date__range=[start_date, end_date])
        )
        .select_related("issued_permit__application__farmer", "confirmed_by")
        .order_by("-confirmed_at", "-created_at")
    )
    cleared_payments = list(cleared_qs)
    total_revenue = sum((p.amount or 0) for p in cleared_payments)
    total_cleared_txns = len(cleared_payments)
    avg_revenue = round(total_revenue / total_cleared_txns, 2) if total_cleared_txns else None

    # Non-cleared payments created in the reporting period
    non_cleared_qs = (
        PaymentHistory.objects.filter(
            created_at__date__range=[start_date, end_date],
            status__in=[PaymentHistory.Status.PENDING, PaymentHistory.Status.FAILED],
        )
        .select_related("issued_permit__application__farmer")
        .order_by("-created_at")
    )
    non_cleared = list(non_cleared_qs)
    pending_payments = [p for p in non_cleared if p.status == PaymentHistory.Status.PENDING]
    failed_payments = [p for p in non_cleared if p.status == PaymentHistory.Status.FAILED]
    pending_amount = sum((p.amount or 0) for p in pending_payments)
    failed_amount = sum((p.amount or 0) for p in failed_payments)

    # Unpaid issued permits in the reporting period
    unpaid_permits = list(
        IssuedPermit.objects.filter(date_issued__range=[start_date, end_date], is_paid=False)
        .select_related("application__farmer")
        .order_by("-date_issued")
    )
    unpaid_receivable = sum((float(p.permit_fee or 0)) for p in unpaid_permits)

    # MunicipalConfig fee schedule ratios for component allocation
    config = MunicipalConfig.objects.first()
    vhc_fee = float(config.vet_health_cert_fee) if config else 50.0
    tp_fee = float(config.transport_pass_fee) if config else 50.0
    ltp_fee = float(config.local_transport_permit_fee) if config else 50.0
    schedule_total = vhc_fee + tp_fee + ltp_fee

    # Break down cleared payments by method, settlement channel, trend, OR coverage, and discrepancies
    granularity = _bucket_granularity(start_date, end_date)
    trend_buckets = _generate_date_buckets(start_date, end_date, granularity)
    trend_amount = {k: 0.0 for k, _ in trend_buckets}
    trend_count = {k: 0 for k, _ in trend_buckets}

    method_map = defaultdict(lambda: {"count": 0, "amount": 0.0, "or_count": 0, "xendit_count": 0})
    xendit_settled_count = 0
    xendit_settled_amount = 0.0
    manual_confirmed_count = 0
    manual_confirmed_amount = 0.0
    digital_count = 0
    or_issued_count = 0

    discrepancies = []
    receipt_register_rows = []
    now = timezone.now()

    for p in cleared_payments:
        eff_dt = p.confirmed_at or p.created_at
        eff_local = timezone.localtime(eff_dt)
        b_key, _ = _bucket_key_and_label(eff_local.date(), granularity)
        if b_key in trend_amount:
            trend_amount[b_key] += float(p.amount or 0)
            trend_count[b_key] += 1

        if p.method in DIGITAL_PAYMENT_METHODS:
            digital_count += 1

        has_gateway = bool(p.gateway_payment_id or p.gateway_session_id)
        if has_gateway or p.status == PaymentHistory.Status.SUCCESS:
            xendit_settled_count += 1
            xendit_settled_amount += float(p.amount or 0)
        else:
            manual_confirmed_count += 1
            manual_confirmed_amount += float(p.amount or 0)

        has_or = bool(p.or_number and str(p.or_number).strip())
        if has_or:
            or_issued_count += 1

        m_entry = method_map[p.method or "UNKNOWN"]
        m_entry["count"] += 1
        m_entry["amount"] += float(p.amount or 0)
        if has_or:
            m_entry["or_count"] += 1
        if has_gateway:
            m_entry["xendit_count"] += 1

        # Reconciliation checks
        permit = p.issued_permit
        permit_fee_val = float(permit.permit_fee or 0)
        if abs(float(p.amount or 0) - permit_fee_val) > 0.01:
            discrepancies.append({
                "permit_number": permit.permit_number,
                "issue_type": "Amount Mismatch",
                "status": p.status,
                "expected": _format_php(permit_fee_val),
                "recorded": _format_php(p.amount),
                "notes": f"Paid amount differs from IssuedPermit.permit_fee ({_format_php(permit_fee_val)}).",
            })
        if not has_or:
            discrepancies.append({
                "permit_number": permit.permit_number,
                "issue_type": "Missing OR Number",
                "status": p.status,
                "expected": "OR # Required",
                "recorded": _format_php(p.amount),
                "notes": "Cleared payment has no Official Receipt number recorded.",
            })
        if not permit.is_paid:
            discrepancies.append({
                "permit_number": permit.permit_number,
                "issue_type": "Permit Flag Mismatch",
                "status": p.status,
                "expected": "is_paid=True",
                "recorded": _format_php(p.amount),
                "notes": "Cleared PaymentHistory exists but IssuedPermit.is_paid is False.",
            })

        receipt_register_rows.append({
            "confirmed_at": eff_local.strftime("%Y-%m-%d %I:%M %p"),
            "permit_number": permit.permit_number,
            "or_number": p.or_number or "—",
            "method": PAYMENT_METHOD_LABELS.get(p.method, (p.method or "Unknown").upper()),
            "channel": "Xendit" if has_gateway else "Manual / OTC",
            "status": p.status,
            "amount": _format_php(p.amount),
        })

    # Add overdue pending payments to discrepancies
    for p in pending_payments:
        deadline = p.expires_at or p.issued_permit.payment_deadline
        if deadline and deadline < now:
            discrepancies.append({
                "permit_number": p.issued_permit.permit_number,
                "issue_type": "Overdue Pending Payment",
                "status": p.status,
                "expected": _format_php(p.issued_permit.permit_fee),
                "recorded": _format_php(p.amount),
                "notes": f"Payment still PENDING past deadline ({_format_dt(deadline)}).",
            })

    digital_share_pct = _pct(digital_count, total_cleared_txns)
    or_coverage_pct = _pct(or_issued_count, total_cleared_txns) if total_cleared_txns else None

    period_label = format_period_label(start_date, end_date)
    if total_cleared_txns > 0:
        executive_summary = (
            f"For the period of {period_label}, FarmPass recorded {_format_php(total_revenue)} in cleared "
            f"regulatory fee collections across {total_cleared_txns:,} settled transactions "
            f"(average {_format_php(avg_revenue)} per permit). Digital payment channels accounted for "
            f"{digital_share_pct}% of cleared transactions ({digital_count:,} of {total_cleared_txns:,}), "
            f"with {or_issued_count:,} transactions ({or_coverage_pct}%) carrying Official Receipt (OR) numbers. "
            f"An additional {len(pending_payments):,} pending ({_format_php(pending_amount)}) and "
            f"{len(failed_payments):,} failed ({_format_php(failed_amount)}) payment records were logged in the period, "
            f"and {len(unpaid_permits):,} issued permits remain unpaid ({_format_php(unpaid_receivable)} receivable)."
        )
    else:
        executive_summary = (
            f"No cleared regulatory fee collections were recorded during {period_label}. "
            f"During the same window, {len(pending_payments):,} pending and {len(failed_payments):,} failed "
            f"payment attempts were created, and {len(unpaid_permits):,} issued permits remain unpaid "
            f"({_format_php(unpaid_receivable)} receivable)."
        )

    kpis = [
        {
            "label": "Total Revenue Collected",
            "value": _format_php(total_revenue),
            "sublabel": f"{total_cleared_txns:,} cleared transactions",
        },
        {
            "label": "Average Collection / Permit",
            "value": _format_php(avg_revenue) if avg_revenue is not None else "N/A",
            "sublabel": f"Standard schedule: {_format_php(schedule_total)}",
        },
        {
            "label": "Digital Channel Share",
            "value": f"{digital_share_pct}%" if total_cleared_txns else "0.0%",
            "sublabel": f"{digital_count:,} digital of {total_cleared_txns:,} cleared",
        },
        {
            "label": "OR Issuance Coverage",
            "value": f"{or_coverage_pct}%" if or_coverage_pct is not None else "N/A",
            "sublabel": f"{or_issued_count:,} with OR # recorded",
        },
        {
            "label": "Pending / Failed Txns",
            "value": f"{len(pending_payments):,} / {len(failed_payments):,}",
            "sublabel": f"Pending: {_format_php(pending_amount)}",
        },
        {
            "label": "Unpaid Issued Permits",
            "value": f"{len(unpaid_permits):,}",
            "sublabel": f"Receivable: {_format_php(unpaid_receivable)}",
        },
    ]

    trend_chart_data = [
        {"label": label, "value": round(trend_amount[key], 2), "secondary": trend_count[key]}
        for key, label in trend_buckets
    ]
    sorted_methods = sorted(method_map.items(), key=lambda kv: (-kv[1]["amount"], kv[0]))
    method_chart_data = [
        {"label": PAYMENT_METHOD_LABELS.get(m, m.upper()), "value": round(info["amount"], 2), "secondary": info["count"]}
        for m, info in sorted_methods
    ]

    charts = [
        {
            "id": "revenue_trend",
            "title": f"Revenue Collection Trend ({granularity.capitalize()})",
            "subtitle": f"Cleared regulatory fee collections in PHP across {period_label}",
            "type": "bar",
            "series_label": "Revenue (PHP)",
            "secondary_label": "Transactions",
            "data": trend_chart_data if total_revenue > 0 else [],
            "empty_message": "No cleared revenue collections recorded in the selected reporting period.",
        },
        {
            "id": "payment_methods",
            "title": "Revenue by Payment Method",
            "subtitle": "Distribution of cleared collections across payment channels",
            "type": "horizontal_bar",
            "series_label": "Collected (PHP)",
            "data": method_chart_data,
            "empty_message": "No cleared payment method records in this reporting period.",
        },
    ]

    # Table 1: Payment Method & Settlement Breakdown
    method_rows = [
        {
            "method": PAYMENT_METHOD_LABELS.get(m, m.upper()),
            "count": f"{info['count']:,}",
            "xendit": f"{info['xendit_count']:,}",
            "or_count": f"{info['or_count']:,}",
            "amount": _format_php(info["amount"]),
            "share": f"{_pct(info['amount'], total_revenue):.1f}%",
        }
        for m, info in sorted_methods
    ]

    # Table 2: Regulatory Fee Component Allocation (based on MunicipalConfig schedule)
    fee_rows = []
    if total_revenue > 0 and schedule_total > 0:
        vhc_alloc = round(total_revenue * (vhc_fee / schedule_total), 2)
        tp_alloc = round(total_revenue * (tp_fee / schedule_total), 2)
        ltp_alloc = round(total_revenue - vhc_alloc - tp_alloc, 2)  # exact reconciliation
        fee_rows = [
            {
                "component": "Veterinary Health Certificate (VHC) Fee",
                "unit_rate": _format_php(vhc_fee),
                "weight": f"{_pct(vhc_fee, schedule_total):.1f}%",
                "allocated": _format_php(vhc_alloc),
            },
            {
                "component": "Transportation Pass Fee",
                "unit_rate": _format_php(tp_fee),
                "weight": f"{_pct(tp_fee, schedule_total):.1f}%",
                "allocated": _format_php(tp_alloc),
            },
            {
                "component": "Local Transport Permit (LTP) Fee",
                "unit_rate": _format_php(ltp_fee),
                "weight": f"{_pct(ltp_fee, schedule_total):.1f}%",
                "allocated": _format_php(ltp_alloc),
            },
        ]

    # Table 3: Settlement & Payment Status Reconciliation
    success_list = [p for p in cleared_payments if p.status == PaymentHistory.Status.SUCCESS]
    confirmed_list = [p for p in cleared_payments if p.status == PaymentHistory.Status.CONFIRMED]
    reconciliation_rows = [
        {
            "category": "Cleared — Xendit / Gateway Success (SUCCESS)",
            "count": f"{len(success_list):,}",
            "amount": _format_php(sum(p.amount or 0 for p in success_list)),
            "remittance": "Cleared Revenue",
        },
        {
            "category": "Cleared — Staff Confirmed (CONFIRMED)",
            "count": f"{len(confirmed_list):,}",
            "amount": _format_php(sum(p.amount or 0 for p in confirmed_list)),
            "remittance": "Cleared Revenue",
        },
        {
            "category": "Pending Payment Records (Created in Period)",
            "count": f"{len(pending_payments):,}",
            "amount": _format_php(pending_amount),
            "remittance": "Unsettled",
        },
        {
            "category": "Failed / Expired Payment Records (Created in Period)",
            "count": f"{len(failed_payments):,}",
            "amount": _format_php(failed_amount),
            "remittance": "Non-Collected",
        },
        {
            "category": "Unpaid Issued Permits (Issued in Period)",
            "count": f"{len(unpaid_permits):,}",
            "amount": _format_php(unpaid_receivable),
            "remittance": "Outstanding Receivable",
        },
    ]

    receipt_display_limit = 50
    tables = [
        {
            "id": "payment_methods",
            "title": "Payment Method & Settlement Channel Breakdown",
            "subtitle": f"All cleared payment channels for {period_label}",
            "columns": [
                {"key": "method", "label": "Payment Method", "align": "left", "width_pct": 30},
                {"key": "count", "label": "Cleared Txns", "align": "right", "width_pct": 13},
                {"key": "xendit", "label": "Gateway Ref", "align": "right", "width_pct": 13},
                {"key": "or_count", "label": "OR Issued", "align": "right", "width_pct": 12},
                {"key": "amount", "label": "Collected Amount", "align": "right", "width_pct": 20},
                {"key": "share", "label": "% Share", "align": "right", "width_pct": 12},
            ],
            "rows": method_rows,
            "totals_row": (
                {
                    "method": "Total Cleared Collections",
                    "count": f"{total_cleared_txns:,}",
                    "xendit": f"{sum(v['xendit_count'] for v in method_map.values()):,}",
                    "or_count": f"{or_issued_count:,}",
                    "amount": _format_php(total_revenue),
                    "share": "100.0%",
                }
                if method_rows
                else None
            ),
            "empty_message": "No cleared payment transactions recorded during this reporting period.",
        },
        {
            "id": "fee_components",
            "title": "Regulatory Fee Schedule Allocation",
            "subtitle": "Proportional breakdown of cleared revenue based on active MunicipalConfig fee schedule",
            "columns": [
                {"key": "component", "label": "Regulatory Fee Component", "align": "left", "width_pct": 46},
                {"key": "unit_rate", "label": "Schedule Rate", "align": "right", "width_pct": 18},
                {"key": "weight", "label": "Schedule Share", "align": "right", "width_pct": 16},
                {"key": "allocated", "label": "Allocated Collection", "align": "right", "width_pct": 20},
            ],
            "rows": fee_rows,
            "totals_row": (
                {
                    "component": "Total Cleared Revenue",
                    "unit_rate": _format_php(schedule_total),
                    "weight": "100.0%",
                    "allocated": _format_php(total_revenue),
                }
                if fee_rows
                else None
            ),
            "empty_message": "No cleared revenue available for fee schedule allocation.",
        },
        {
            "id": "settlement_reconciliation",
            "title": "Settlement & Collection Status Reconciliation",
            "subtitle": "Comparison of cleared collections against pending, failed, and unpaid permit records",
            "columns": [
                {"key": "category", "label": "Transaction / Permit Status Category", "align": "left", "width_pct": 46},
                {"key": "count", "label": "Records", "align": "right", "width_pct": 14},
                {"key": "amount", "label": "Amount", "align": "right", "width_pct": 20},
                {"key": "remittance", "label": "Accounting Status", "align": "center", "width_pct": 20},
            ],
            "rows": reconciliation_rows,
            "totals_row": None,
            "empty_message": "No payment records found.",
        },
        {
            "id": "discrepancies",
            "title": "Collection Discrepancies & Reconciliation Exceptions",
            "subtitle": f"{len(discrepancies):,} exception(s) detected across cleared and overdue payment records",
            "columns": [
                {"key": "permit_number", "label": "Permit #", "align": "left", "width_pct": 15},
                {"key": "issue_type", "label": "Discrepancy Type", "align": "left", "width_pct": 21},
                {"key": "status", "label": "Status", "align": "center", "width_pct": 11},
                {"key": "expected", "label": "Expected", "align": "right", "width_pct": 13},
                {"key": "recorded", "label": "Recorded", "align": "right", "width_pct": 13},
                {"key": "notes", "label": "Detail", "align": "left", "width_pct": 27},
            ],
            "rows": discrepancies[:50],
            "totals_row": None,
            "empty_message": "No amount mismatches, missing OR numbers, or overdue pending discrepancies detected.",
        },
        {
            "id": "or_register",
            "title": "MTO Official Receipt & Cleared Settlement Register",
            "subtitle": (
                f"Most recent {receipt_display_limit} of {total_cleared_txns:,} cleared transactions "
                f"(export CSV for complete ledger)"
                if total_cleared_txns > receipt_display_limit
                else f"Complete ledger of all {total_cleared_txns:,} cleared transactions"
            ),
            "columns": [
                {"key": "confirmed_at", "label": "Confirmed Date", "align": "left", "width_pct": 20},
                {"key": "permit_number", "label": "Permit #", "align": "left", "width_pct": 15},
                {"key": "or_number", "label": "OR #", "align": "left", "width_pct": 12},
                {"key": "method", "label": "Method", "align": "left", "width_pct": 19},
                {"key": "channel", "label": "Settlement", "align": "center", "width_pct": 12},
                {"key": "status", "label": "Status", "align": "center", "width_pct": 10},
                {"key": "amount", "label": "Amount", "align": "right", "width_pct": 12},
            ],
            "rows": receipt_register_rows[:receipt_display_limit],
            "totals_row": (
                {
                    "confirmed_at": "",
                    "permit_number": f"Total ({total_cleared_txns:,} Txns)",
                    "or_number": f"{or_issued_count:,} ORs",
                    "method": "",
                    "channel": "",
                    "status": "",
                    "amount": _format_php(total_revenue),
                }
                if receipt_register_rows and total_cleared_txns <= receipt_display_limit
                else None
            ),
            "empty_message": "No cleared settlement records in this reporting period.",
        },
    ]

    analysis = []
    if total_cleared_txns > 0:
        analysis.append({
            "title": "Settlement Channel Composition",
            "body": (
                f"Xendit / gateway-settled transactions accounted for {xendit_settled_count:,} payments "
                f"({_format_php(xendit_settled_amount)}, {_pct(xendit_settled_amount, total_revenue)}%), "
                f"while staff-confirmed / manual settlements accounted for {manual_confirmed_count:,} payments "
                f"({_format_php(manual_confirmed_amount)}, {_pct(manual_confirmed_amount, total_revenue)}%)."
            ),
        })

    findings = []
    recommendations = []
    if total_cleared_txns > 0:
        findings.append(
            f"Total cleared collections reached {_format_php(total_revenue)} across {total_cleared_txns:,} "
            f"transactions ({digital_share_pct}% via digital channels)."
        )
        if sorted_methods:
            top_m_key, top_m = sorted_methods[0]
            findings.append(
                f"Leading payment channel was {PAYMENT_METHOD_LABELS.get(top_m_key, top_m_key.upper())} "
                f"with {_format_php(top_m['amount'])} ({_pct(top_m['amount'], total_revenue)}% of revenue)."
            )
    else:
        findings.append(f"No cleared revenue collections were recorded during {period_label}.")

    if discrepancies:
        findings.append(
            f"Automated reconciliation flagged {len(discrepancies):,} exception(s) requiring accounting review."
        )
        recommendations.append(
            f"Resolve the {len(discrepancies):,} flagged reconciliation exception(s) in Table 4 before "
            f"finalizing Municipal Treasurer's Office (MTO) remittance."
        )

    if unpaid_permits:
        findings.append(
            f"{len(unpaid_permits):,} issued permit(s) remain unpaid with {_format_php(unpaid_receivable)} "
            f"in uncollected fees."
        )
        recommendations.append(
            f"Review the {len(unpaid_permits):,} unpaid issued permits and expire or follow up on overdue balances."
        )

    methodology = {
        "data_sources": [
            "PaymentHistory (status in SUCCESS, CONFIRMED) filtered by confirmed_at date (falling back to created_at when confirmed_at is null) for cleared revenue.",
            "PaymentHistory (status in PENDING, FAILED) filtered by created_at for non-cleared payment activity.",
            "IssuedPermit (date_issued in period, is_paid=False) for unpaid receivables; MunicipalConfig for statutory fee schedule allocation.",
        ],
        "definitions": [
            "Cleared Revenue: Sum of PaymentHistory.amount for SUCCESS and CONFIRMED records settled within the reporting period.",
            "Digital Channel Share: Share of cleared transactions using ONLINE, QRPH, GCASH, CARD, or PAYMAYA methods.",
            "Discrepancy: Any cleared payment whose amount differs from IssuedPermit.permit_fee, lacks an OR number, has IssuedPermit.is_paid=False, or any PENDING payment past its deadline.",
        ],
        "limitations": [
            "FarmPass does not store external MTO bank deposit slip or remittance batch tables; MTO remittance readiness is audited via Official Receipt (or_number) issuance and staff confirmation timestamps.",
            "Fee component allocation (Table 2) proportionally distributes cleared revenue using the current MunicipalConfig schedule ratios.",
        ],
    }

    return _base_envelope(
        report_type="revenue_collection",
        report_code="FP-STAT-RC",
        report_title="Revenue & Collection Report",
        subtitle="Regulatory Fee Collections, Xendit Settlements, MTO Receipt Register, and Reconciliation Audit",
        start_date=start_date,
        end_date=end_date,
        requesting_user=requesting_user,
        data_scope=f"{total_cleared_txns:,} cleared, {len(non_cleared):,} non-cleared payments; {len(unpaid_permits):,} unpaid permits",
        executive_summary=executive_summary,
        kpis=kpis,
        charts=charts,
        tables=tables,
        analysis=analysis,
        findings=findings,
        recommendations=recommendations,
        methodology=methodology,
    )


REPORT_BUILDERS = {
    "permit_issuance": build_permit_issuance_report,
    "barangay_distribution": build_barangay_distribution_report,
    "inspector_logs": build_inspector_audit_report,
    "revenue_collection": build_revenue_collection_report,
}


def build_statistical_report(report_type, start_date, end_date, requesting_user=None):
    """Build the authoritative statistical report payload for the given report type."""
    builder = REPORT_BUILDERS.get(report_type)
    if not builder:
        raise ValueError(f"Unknown report type: {report_type}")
    return builder(start_date, end_date, requesting_user=requesting_user)
