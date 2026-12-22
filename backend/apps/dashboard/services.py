import re
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Min, Q, Sum
from django.db.models.functions import Coalesce, ExtractHour, TruncDate, TruncMonth
from django.utils import timezone

from apps.api.cache_utils import (
    bump_cache_version,
    get_cache_version,
    get_or_set_cached_data,
    invalidate_cache_keys,
)
from apps.api.models import User
from apps.inspector import models as inspector
from apps.maps import models as maps_models
from apps.payment.models import PaymentHistory
from apps.permits import models as permits

CLEARED_PAYMENT_STATUSES = (
    PaymentHistory.Status.CONFIRMED,
    PaymentHistory.Status.SUCCESS,
)
DIGITAL_PAYMENT_METHODS = (
    PaymentHistory.Method.ONLINE,
    PaymentHistory.Method.QRPH,
    PaymentHistory.Method.GCASH,
    PaymentHistory.Method.CARD,
    PaymentHistory.Method.PAYMAYA,
)

# Philippine provinces / regional suffixes stripped when extracting the
# destination municipality from formatted permit destination strings.
_PROVINCE_SUFFIXES = frozenset({
    "quezon", "batangas", "laguna", "cavite", "rizal",
    "metro manila", "ncr", "national capital region",
    "pampanga", "bulacan", "tarlac", "pangasinan", "nueva ecija",
    "bataan", "zambales", "aurora",
    "camarines sur", "camarines norte", "albay", "sorsogon", "catanduanes", "masbate",
    "marinduque", "oriental mindoro", "occidental mindoro", "palawan", "romblon",
    "iloilo", "cebu", "negros occidental", "negros oriental", "leyte", "bohol",
    "benguet", "la union", "ilocos norte", "ilocos sur", "isabela", "cagayan",
    "davao del sur", "davao del norte", "misamis oriental", "zamboanga del sur",
})
_TITLE_LOWER_WORDS = frozenset({"of", "del", "de", "la", "las", "los", "y", "sa", "ng"})


def extract_destination_municipality(destination: str) -> str:
    """Extract and normalize the municipality/city name from a permit destination string.

    Handles both Region 4A structured destinations ("[Street, ]Barangay X, MUNICIPALITY (Capital), PROVINCE")
    and legacy/seeded facility strings ("Facility, [Barangay/District, ]Municipality[, Province]").
    """
    raw = (destination or "").strip()
    if not raw:
        return "Unspecified"

    parts = [p.strip() for p in raw.split(",") if p.strip()]
    if not parts:
        return "Unspecified"

    if len(parts) == 1:
        candidate = parts[0]
    else:
        last_clean = re.sub(r"\s*\([^)]*\)\s*", " ", parts[-1]).strip().lower()
        if last_clean in _PROVINCE_SUFFIXES:
            candidate = parts[-2]
        else:
            candidate = parts[-1]

    # Strip parenthetical markers like "(Capital)" and collapse whitespace
    candidate = re.sub(r"\s*\([^)]*\)\s*", " ", candidate)
    candidate = re.sub(r"\s+", " ", candidate).strip()
    if not candidate:
        return "Unspecified"

    # Normalize ALL-CAPS Region 4A entries (e.g. "LUCENA CITY", "CITY OF CALAMBA")
    if candidate.isupper() or candidate.islower():
        words = candidate.lower().split(" ")
        candidate = " ".join(
            w if (i > 0 and w in _TITLE_LOWER_WORDS) else w.capitalize()
            for i, w in enumerate(words)
        )

    return candidate


def compute_delta(current, prior):
    """Return structured period-over-period delta metadata."""
    if current is None or prior is None:
        return None
    cur_val = float(current)
    pri_val = float(prior)
    diff = round(cur_val - pri_val, 1)
    if pri_val == 0:
        pct = None if cur_val == 0 else 100.0
    else:
        pct = round(((cur_val - pri_val) / pri_val) * 100.0, 1)
    direction = "up" if diff > 0 else "down" if diff < 0 else "flat"
    return {
        "current": current,
        "prior": prior,
        "delta": diff,
        "delta_pct": pct,
        "direction": direction,
    }


def compute_pp_delta(current_pct, prior_pct):
    """Return percentage-point delta for rate metrics (e.g., pass rate)."""
    if current_pct is None or prior_pct is None:
        return None
    diff = round(float(current_pct) - float(prior_pct), 1)
    direction = "up" if diff > 0 else "down" if diff < 0 else "flat"
    return {
        "current": round(float(current_pct), 1),
        "prior": round(float(prior_pct), 1),
        "delta": diff,
        "delta_pct": diff,
        "unit": "pp",
        "direction": direction,
    }


def classify_rejection_remark(remark: str) -> str:
    """Canonical keyword classifier for free-text OPV rejection remarks."""
    r_lower = (remark or "").lower()
    if not r_lower.strip():
        return "Unspecified Reason"
    if any(k in r_lower for k in ("doc", "paper", "file", "license", "pass")):
        return "Missing or Invalid Documents"
    if any(k in r_lower for k in ("sign", "vet", "officer")):
        return "Missing Signatures"
    if any(k in r_lower for k in ("date", "expire", "time")):
        return "Expired or Wrong Dates"
    if any(k in r_lower for k in ("pig", "count", "number", "head", "weight")):
        return "Wrong Pig Count"
    if any(k in r_lower for k in ("origin", "dest", "location", "route", "barangay")):
        return "Route or Quarantine Issue"
    return "Other Document Issues"


def _oldest_age_hours(queryset, field="created_at"):
    oldest = queryset.aggregate(oldest=Min(field))["oldest"]
    if not oldest:
        return None
    hours = (timezone.now() - oldest).total_seconds() / 3600.0
    return round(max(hours, 0.0), 1)


def _avg_age_hours(queryset, field="created_at"):
    timestamps = list(queryset.values_list(field, flat=True)[:200])
    if not timestamps:
        return 0.0
    now = timezone.now()
    total = sum(max((now - ts).total_seconds() / 3600.0, 0.0) for ts in timestamps if ts)
    valid = sum(1 for ts in timestamps if ts)
    return round(total / valid, 1) if valid else 0.0


def _avg_turnaround_hours(validations_qs, limit=100):
    vals = (
        validations_qs.filter(
            status=permits.OPVValidation.Status.VALIDATED,
            validated_at__isnull=False,
        )
        .select_related("application")
        .order_by("-validated_at")[:limit]
    )
    total_hours = 0.0
    count = 0
    for val in vals:
        if val.validated_at and val.application and val.application.created_at:
            diff = val.validated_at - val.application.created_at
            total_hours += max(diff.total_seconds() / 3600.0, 0.0)
            count += 1
    return round(total_hours / count, 1) if count > 0 else None


def active_permit_applications_qs(queryset=None):
    """Canonical active/on-the-road permit filter shared across dashboards and filters."""
    qs = permits.PermitApplication.objects.all() if queryset is None else queryset
    today = timezone.localdate()
    return qs.filter(
        status=permits.PermitApplication.Status.RELEASED,
        is_checked=False,
        issued_permit__is_paid=True,
        issued_permit__valid_until__gte=today,
    )


def invalidate_dashboard_caches(
    *,
    farmer_id=None,
    inspector_id=None,
    include_agri=True,
    include_opv=True,
    include_all_inspectors=False,
    include_transport_volume=False,
    include_barangay=True,
):
    """Schedule dashboard cache invalidation after the current DB transaction commits."""
    keys = []
    if include_agri:
        keys.append("dashboard:agri_metrics")
    if include_opv:
        keys.append("dashboard:opv_metrics")
    if farmer_id is not None:
        keys.append(f"dashboard:farmer_metrics:{farmer_id}")
    if inspector_id is not None:
        keys.append(f"dashboard:inspector_metrics:{inspector_id}")
    if include_all_inspectors:
        inspector_ids = User.objects.filter(role="Inspector").values_list("id", flat=True)
        for uid in inspector_ids:
            key = f"dashboard:inspector_metrics:{uid}"
            if key not in keys:
                keys.append(key)
    if include_transport_volume:
        keys.append("maps:transport_volume")
    if keys or include_transport_volume or include_barangay:
        unique_keys = tuple(dict.fromkeys(keys))

        def _invalidate(
            k=unique_keys,
            bump_tv=include_transport_volume,
            bump_brgy=include_barangay,
        ):
            if k:
                invalidate_cache_keys(*k)
            if bump_tv:
                bump_cache_version("maps:transport_volume:version")
            if bump_brgy:
                bump_cache_version("dashboard:barangay_metrics:version")

        transaction.on_commit(_invalidate)


def _compute_agri_dashboard_data():
    now = timezone.now()
    cur_start = now - timedelta(days=30)
    pri_start = cur_start - timedelta(days=30)

    pending_agri_qs = permits.PermitApplication.objects.filter(
        status__in=[
            permits.PermitApplication.Status.SUBMITTED,
            permits.PermitApplication.Status.OCR_VALIDATED,
            permits.PermitApplication.Status.MANUAL,
        ]
    )
    pending_agri = pending_agri_qs.count()
    oldest_pending_agri_hours = _oldest_age_hours(pending_agri_qs)

    awaiting_payment_qs = permits.PermitApplication.objects.filter(
        status=permits.PermitApplication.Status.PAYMENT_PENDING
    )
    awaiting_payment = awaiting_payment_qs.count()

    at_opv_qs = permits.PermitApplication.objects.filter(
        status=permits.PermitApplication.Status.FORWARDED_TO_OPV
    )
    at_opv = at_opv_qs.count()
    opv_validated_qs = permits.PermitApplication.objects.filter(
        status=permits.PermitApplication.Status.OPV_VALIDATED
    )
    opv_validated = opv_validated_qs.count()

    # 30-day vs prior 30-day operational flow
    cur_apps = permits.PermitApplication.objects.filter(created_at__gte=cur_start)
    pri_apps = permits.PermitApplication.objects.filter(
        created_at__gte=pri_start, created_at__lt=cur_start
    )

    submissions_30d = cur_apps.count()
    pri_submissions = pri_apps.count()
    permits_released_30d = cur_apps.filter(
        status=permits.PermitApplication.Status.RELEASED
    ).count()
    pri_released = pri_apps.filter(
        status=permits.PermitApplication.Status.RELEASED
    ).count()
    rejected_30d = cur_apps.filter(
        status__in=[
            permits.PermitApplication.Status.OPV_REJECTED,
            permits.PermitApplication.Status.RESUBMISSION,
        ]
    ).count()
    swine_shipped_30d = (
        cur_apps.filter(status=permits.PermitApplication.Status.RELEASED).aggregate(
            total=Sum("origins__number_of_pigs")
        )["total"]
        or 0
    )
    pri_swine_shipped = (
        pri_apps.filter(status=permits.PermitApplication.Status.RELEASED).aggregate(
            total=Sum("origins__number_of_pigs")
        )["total"]
        or 0
    )

    cleared_payments = PaymentHistory.objects.filter(
        status__in=CLEARED_PAYMENT_STATUSES
    ).annotate(effective_at=Coalesce("confirmed_at", "created_at"))
    cur_pay_qs = cleared_payments.filter(effective_at__gte=cur_start)
    pri_pay_qs = cleared_payments.filter(
        effective_at__gte=pri_start, effective_at__lt=cur_start
    )
    revenue_30d = float(cur_pay_qs.aggregate(total=Sum("amount"))["total"] or 0)
    pri_revenue = float(pri_pay_qs.aggregate(total=Sum("amount"))["total"] or 0)
    total_tx_30d = cur_pay_qs.count()
    digital_pay_qs = cur_pay_qs.filter(method__in=DIGITAL_PAYMENT_METHODS)
    digital_tx_count = digital_pay_qs.count()
    digital_revenue_30d = float(
        digital_pay_qs.aggregate(total=Sum("amount"))["total"] or 0
    )
    otc_revenue_30d = round(max(revenue_30d - digital_revenue_30d, 0.0), 2)
    digital_payment_share_pct = (
        round((digital_tx_count / total_tx_30d) * 100.0, 1) if total_tx_30d > 0 else 0.0
    )

    from apps.maps.census import current_census

    census = current_census()
    total_pigs_registered = sum(row["total_pigs"] or 0 for row in census)
    observed_rows = [row for row in census if row["has_observations"]]
    sorted_census = sorted(
        observed_rows, key=lambda row: row["total_pigs"] or 0, reverse=True
    )
    density_data = [
        {"name": row["barangay"], "count": row["total_pigs"]}
        for row in sorted_census[:8]
    ]
    coverage = census[0]["coverage"] if census else {}
    unreported_barangays = max(
        (coverage.get("total_barangays", 0) - coverage.get("observed_barangays", 0)), 0
    )

    top_barangay = None
    if sorted_census and total_pigs_registered > 0:
        lead = sorted_census[0]
        top_barangay = {
            "name": lead["barangay"],
            "count": lead["total_pigs"] or 0,
            "share_pct": round(
                ((lead["total_pigs"] or 0) / total_pigs_registered) * 100.0, 1
            ),
        }

    # Highest 30d outflow barangay compared to census stock + Stock vs Outflow chart
    stock_by_brgy = {
        row["barangay"]: row["total_pigs"]
        for row in observed_rows
        if row["total_pigs"]
    }
    brgy_outflows_30d = list(
        permits.TransportOrigin.objects.filter(
            application__status=permits.PermitApplication.Status.RELEASED,
            application__created_at__gte=cur_start,
        )
        .values("barangay__name")
        .annotate(shipped=Sum("number_of_pigs"))
        .order_by("-shipped")
    )
    shipped_by_brgy = {
        row["barangay__name"]: row["shipped"] or 0
        for row in brgy_outflows_30d
        if row["barangay__name"]
    }
    top_outflow_barangay = None
    if brgy_outflows_30d:
        top_o = brgy_outflows_30d[0]
        b_name = top_o["barangay__name"]
        shipped = top_o["shipped"] or 0
        stock = stock_by_brgy.get(b_name)
        top_outflow_barangay = {
            "name": b_name,
            "shipped": shipped,
            "stock": stock,
            "outflow_pct": round((shipped / stock) * 100.0, 1) if stock else None,
        }

    # Combine top outflow barangays + top stock barangays (up to 8) for comparative Stock vs 30d Outflow chart
    candidate_names = list(
        dict.fromkeys(
            [r["barangay__name"] for r in brgy_outflows_30d[:6] if r["barangay__name"]]
            + [r["barangay"] for r in sorted_census[:8]]
        )
    )[:8]
    stock_vs_outflow = []
    for name in candidate_names:
        st_val = stock_by_brgy.get(name, 0)
        sh_val = shipped_by_brgy.get(name, 0)
        stock_vs_outflow.append(
            {
                "name": name,
                "stock": st_val,
                "shipped": sh_val,
                "outflow_pct": round((sh_val / st_val) * 100.0, 1) if st_val > 0 else None,
            }
        )
    stock_vs_outflow.sort(key=lambda r: (r["shipped"], r["stock"]), reverse=True)

    # Identify largest active bottleneck stage + stage_bottlenecks chart
    stage_defs = [
        ("Agri Intake", pending_agri_qs, pending_agri, oldest_pending_agri_hours, "created_at"),
        ("OPV Review", at_opv_qs, at_opv, _oldest_age_hours(at_opv_qs, "updated_at"), "updated_at"),
        ("MAO Confirm", opv_validated_qs, opv_validated, _oldest_age_hours(opv_validated_qs, "updated_at"), "updated_at"),
        ("Payment Pending", awaiting_payment_qs, awaiting_payment, _oldest_age_hours(awaiting_payment_qs, "updated_at"), "updated_at"),
    ]
    stage_bottlenecks = []
    for label, qs, cnt, oldest_h, ts_field in stage_defs:
        avg_h = _avg_age_hours(qs, ts_field) if cnt > 0 else 0.0
        stage_bottlenecks.append(
            {
                "stage": f"{label} ({avg_h}h avg)" if cnt > 0 else label,
                "raw_stage": label,
                "count": cnt,
                "avg_hours": avg_h,
                "oldest_hours": oldest_h,
            }
        )

    active_queues = [s for s in stage_bottlenecks if s["count"] > 0]
    bottleneck_stage = None
    if active_queues:
        top_stage = max(active_queues, key=lambda s: s["count"])
        bottleneck_stage = {
            "label": top_stage["raw_stage"],
            "count": top_stage["count"],
            "oldest_hours": top_stage["oldest_hours"],
            "avg_hours": top_stage["avg_hours"],
        }

    # Trade flow: Intra-Sariaya vs Inter-Municipal shipped heads by month
    trade_flow_qs = (
        permits.PermitApplication.objects.filter(
            status=permits.PermitApplication.Status.RELEASED
        )
        .annotate(date=TruncMonth("transport_date"))
        .values("date")
        .annotate(
            local=Coalesce(
                Sum("origins__number_of_pigs", filter=Q(destination__icontains="sariaya")),
                0,
            ),
            external=Coalesce(
                Sum("origins__number_of_pigs", filter=~Q(destination__icontains="sariaya")),
                0,
            ),
        )
        .order_by("date")
    )
    trade_flow = []
    for item in trade_flow_qs:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            trade_flow.append(
                {
                    "date": date_str,
                    "local": item["local"] or 0,
                    "external": item["external"] or 0,
                }
            )
    total_local_30d = (
        cur_apps.filter(
            status=permits.PermitApplication.Status.RELEASED,
            destination__icontains="sariaya",
        ).aggregate(total=Sum("origins__number_of_pigs"))["total"]
        or 0
    )
    total_external_30d = max(swine_shipped_30d - total_local_30d, 0)
    external_share_30d_pct = (
        round((total_external_30d / swine_shipped_30d) * 100.0, 1)
        if swine_shipped_30d > 0
        else 0.0
    )

    # Top Destination Municipalities (last 30d released permits, ranked by pigs shipped)
    dest_rows_30d = (
        cur_apps.filter(status=permits.PermitApplication.Status.RELEASED)
        .values("destination")
        .annotate(
            pigs=Coalesce(Sum("origins__number_of_pigs"), 0),
            permits=Count("id", distinct=True),
        )
    )
    muni_buckets = {}
    for row in dest_rows_30d:
        pigs_val = row["pigs"] or 0
        permits_val = row["permits"] or 0
        if pigs_val <= 0 and permits_val <= 0:
            continue
        muni_name = extract_destination_municipality(row["destination"])
        key = muni_name.lower()
        if key not in muni_buckets:
            is_local = key == "sariaya"
            muni_buckets[key] = {
                "name": muni_name,
                "count": 0,
                "permits": 0,
                "is_local": is_local,
                "fill": "#15803d" if is_local else "#0284c7",
            }
        muni_buckets[key]["count"] += pigs_val
        muni_buckets[key]["permits"] += permits_val

    ranked_munis = sorted(
        muni_buckets.values(),
        key=lambda r: (r["count"], r["permits"], r["name"]),
        reverse=True,
    )
    total_dest_pigs_30d = sum(r["count"] for r in ranked_munis)
    top_destination_municipalities = []
    for entry in ranked_munis[:8]:
        share = (
            round((entry["count"] / total_dest_pigs_30d) * 100.0, 1)
            if total_dest_pigs_30d > 0
            else 0.0
        )
        top_destination_municipalities.append(
            {
                **entry,
                "share_pct": share,
                "is_others": False,
            }
        )
    if len(ranked_munis) > 8:
        tail = ranked_munis[8:]
        others_pigs = sum(r["count"] for r in tail)
        others_permits = sum(r["permits"] for r in tail)
        others_share = (
            round((others_pigs / total_dest_pigs_30d) * 100.0, 1)
            if total_dest_pigs_30d > 0
            else 0.0
        )
        top_destination_municipalities.append(
            {
                "name": f"Others ({len(tail)})",
                "count": others_pigs,
                "permits": others_permits,
                "share_pct": others_share,
                "is_local": False,
                "is_others": True,
                "fill": "#a8a29e",
            }
        )

    top_destination_municipality = (
        {
            "name": ranked_munis[0]["name"],
            "pigs": ranked_munis[0]["count"],
            "permits": ranked_munis[0]["permits"],
            "share_pct": top_destination_municipalities[0]["share_pct"],
            "is_local": ranked_munis[0]["is_local"],
            "total_municipalities": len(ranked_munis),
        }
        if ranked_munis
        else None
    )

    # Revenue by channel (Digital vs OTC) by month
    rev_channel_qs = (
        cleared_payments.annotate(date=TruncMonth("effective_at"))
        .values("date")
        .annotate(
            digital=Coalesce(
                Sum("amount", filter=Q(method__in=DIGITAL_PAYMENT_METHODS)), 0
            ),
            otc=Coalesce(
                Sum("amount", filter=~Q(method__in=DIGITAL_PAYMENT_METHODS)), 0
            ),
        )
        .order_by("date")
    )
    revenue_by_channel = []
    for item in rev_channel_qs:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            revenue_by_channel.append(
                {
                    "date": date_str,
                    "digital": item["digital"] or 0,
                    "otc": item["otc"] or 0,
                }
            )

    transport_volume = (
        permits.PermitApplication.objects.filter(
            status=permits.PermitApplication.Status.RELEASED
        )
        .annotate(date=TruncMonth("transport_date"))
        .values("date")
        .annotate(count=Sum("origins__number_of_pigs"))
        .order_by("date")
    )
    transport_data = []
    for item in transport_volume:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            transport_data.append({"date": date_str, "count": item["count"] or 0})

    revenue_trend = (
        cleared_payments.annotate(date=TruncMonth("effective_at"))
        .values("date")
        .annotate(amount=Sum("amount"))
        .order_by("date")
    )
    revenue_data = []
    for item in revenue_trend:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            revenue_data.append({"date": date_str, "amount": item["amount"] or 0})

    status_dist = list(
        permits.PermitApplication.objects.values("status").annotate(count=Count("id"))
    )

    return {
        "census": {
            "date": census[0]["census_date"] if census else None,
            "coverage": coverage,
        },
        "kpis": {
            "pending_agri_review": pending_agri,
            "oldest_pending_agri_hours": oldest_pending_agri_hours,
            "awaiting_payment": awaiting_payment,
            "currently_at_opv": at_opv,
            "opv_validated": opv_validated,
            "total_pigs_registered": total_pigs_registered,
            "submissions_30d": submissions_30d,
            "permits_released_30d": permits_released_30d,
            "swine_shipped_30d": swine_shipped_30d,
            "revenue_30d": revenue_30d,
            "digital_payment_share_pct": digital_payment_share_pct,
        },
        "deltas": {
            "submissions": compute_delta(submissions_30d, pri_submissions),
            "permits_released": compute_delta(permits_released_30d, pri_released),
            "swine_shipped": compute_delta(swine_shipped_30d, pri_swine_shipped),
            "revenue_php": compute_delta(revenue_30d, pri_revenue),
        },
        "analysis_facts": {
            "top_barangay": top_barangay,
            "unreported_barangays": unreported_barangays,
            "digital_tx_count": digital_tx_count,
            "total_tx_30d": total_tx_30d,
            "digital_revenue_30d": digital_revenue_30d,
            "otc_revenue_30d": otc_revenue_30d,
            "bottleneck_stage": bottleneck_stage,
            "rejected_30d": rejected_30d,
            "top_outflow_barangay": top_outflow_barangay,
            "local_shipped_30d": total_local_30d,
            "external_shipped_30d": total_external_30d,
            "external_share_30d_pct": external_share_30d_pct,
            "top_destination_municipality": top_destination_municipality,
        },
        "charts": {
            "density_trend": density_data,
            "submission_trend": transport_data,
            "revenue_trend": revenue_data,
            "status_distribution": status_dist,
            "stock_vs_outflow": stock_vs_outflow,
            "stage_bottlenecks": stage_bottlenecks,
            "trade_flow": trade_flow,
            "top_destination_municipalities": top_destination_municipalities,
            "revenue_by_channel": revenue_by_channel,
        },
    }


def get_agri_dashboard_data():
    return get_or_set_cached_data(
        "dashboard:agri_metrics",
        _compute_agri_dashboard_data,
        timeout=120,
    )


def _compute_farmer_dashboard_data(user):
    now = timezone.now()
    cur_start = now - timedelta(days=30)
    pri_start = cur_start - timedelta(days=30)

    my_apps = permits.PermitApplication.objects.filter(farmer=user)

    total_apps = my_apps.count()
    active_permits = active_permit_applications_qs(my_apps).count()
    needs_payment = my_apps.filter(
        status=permits.PermitApplication.Status.PAYMENT_PENDING
    ).count()

    cur_apps = my_apps.filter(created_at__gte=cur_start)
    pri_apps = my_apps.filter(created_at__gte=pri_start, created_at__lt=cur_start)

    submissions_30d = cur_apps.count()
    pri_submissions = pri_apps.count()
    approved_30d = cur_apps.filter(
        status__in=[
            permits.PermitApplication.Status.RELEASED,
            permits.PermitApplication.Status.PERMIT_ISSUED,
            permits.PermitApplication.Status.OPV_VALIDATED,
        ]
    ).count()
    rejected_30d = cur_apps.filter(
        status__in=[
            permits.PermitApplication.Status.OPV_REJECTED,
            permits.PermitApplication.Status.RESUBMISSION,
        ]
    ).count()
    decided_30d = approved_30d + rejected_30d
    first_pass_rate_30d = (
        round((approved_30d / decided_30d) * 100.0, 1) if decided_30d > 0 else None
    )

    cur_released_qs = cur_apps.filter(
        status=permits.PermitApplication.Status.RELEASED
    )
    swine_shipped_30d = (
        cur_released_qs.aggregate(total=Sum("origins__number_of_pigs"))["total"] or 0
    )
    pri_swine_shipped = (
        pri_apps.filter(status=permits.PermitApplication.Status.RELEASED).aggregate(
            total=Sum("origins__number_of_pigs")
        )["total"]
        or 0
    )
    cur_released_count = cur_released_qs.count()
    avg_pigs_per_shipment = (
        round(swine_shipped_30d / cur_released_count, 1)
        if cur_released_count > 0
        else None
    )

    total_fees_paid_30d = float(
        PaymentHistory.objects.filter(
            issued_permit__application__farmer=user,
            status__in=CLEARED_PAYMENT_STATUSES,
        )
        .annotate(effective_at=Coalesce("confirmed_at", "created_at"))
        .filter(effective_at__gte=cur_start)
        .aggregate(total=Sum("amount"))["total"]
        or 0
    )

    top_dest_row = (
        cur_released_qs.values("destination")
        .annotate(pigs=Sum("origins__number_of_pigs"))
        .order_by("-pigs")
        .first()
    )
    top_destination = (
        {"name": top_dest_row["destination"], "pigs": top_dest_row["pigs"] or 0}
        if top_dest_row and top_dest_row["destination"]
        else None
    )

    recent_rejection_remarks = list(
        permits.OPVValidation.objects.filter(
            application__farmer=user,
            status=permits.OPVValidation.Status.REJECTED,
        )
        .exclude(remarks="")
        .order_by("-validated_at")
        .values_list("remarks", flat=True)[:2]
    )

    transport_volume = (
        my_apps.filter(status=permits.PermitApplication.Status.RELEASED)
        .annotate(date=TruncMonth("transport_date"))
        .values("date")
        .annotate(total_pigs=Sum("origins__number_of_pigs"))
        .order_by("date")
    )
    transport_data = []
    for item in transport_volume:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            transport_data.append(
                {"date": date_str, "total_pigs": item["total_pigs"] or 0}
            )

    status_dist = list(my_apps.values("status").annotate(count=Count("id")))

    farmer_top_destinations = [
        {"name": row["destination"], "count": row["pigs"] or 0}
        for row in (
            my_apps.filter(status=permits.PermitApplication.Status.RELEASED)
            .values("destination")
            .annotate(pigs=Sum("origins__number_of_pigs"))
            .order_by("-pigs")[:6]
        )
        if row["destination"]
    ]
    opv_cleared_total = my_apps.filter(
        status__in=[
            permits.PermitApplication.Status.OPV_VALIDATED,
            permits.PermitApplication.Status.PAYMENT_PENDING,
            permits.PermitApplication.Status.PERMIT_ISSUED,
            permits.PermitApplication.Status.RELEASED,
        ]
    ).count()
    released_total = my_apps.filter(
        status=permits.PermitApplication.Status.RELEASED
    ).count()
    held_total = my_apps.filter(
        status__in=[
            permits.PermitApplication.Status.OPV_REJECTED,
            permits.PermitApplication.Status.RESUBMISSION,
        ]
    ).count()
    approval_funnel = [
        {"stage": "Submitted", "count": total_apps, "fill": "#44403c"},
        {"stage": "OPV Cleared", "count": opv_cleared_total, "fill": "#0284c7"},
        {"stage": "Released", "count": released_total, "fill": "#15803d"},
        {"stage": "Held / Returned", "count": held_total, "fill": "#b91c1c"},
    ]

    farmer_validations = permits.OPVValidation.objects.filter(
        application__farmer=user
    )
    avg_processing_hours = _avg_turnaround_hours(farmer_validations, limit=100)
    if avg_processing_hours is None:
        avg_processing_hours = _avg_turnaround_hours(
            permits.OPVValidation.objects.all(), limit=100
        )

    return {
        "kpis": {
            "total_applications": total_apps,
            "active_permits": active_permits,
            "pending_payments": needs_payment,
            "avg_processing_hours": avg_processing_hours,
            "submissions_30d": submissions_30d,
            "swine_shipped_30d": swine_shipped_30d,
            "first_pass_rate_30d": first_pass_rate_30d,
            "total_fees_paid_30d": total_fees_paid_30d,
            "rejected_30d": rejected_30d,
        },
        "deltas": {
            "submissions": compute_delta(submissions_30d, pri_submissions),
            "swine_shipped": compute_delta(swine_shipped_30d, pri_swine_shipped),
        },
        "analysis_facts": {
            "approved_30d": approved_30d,
            "rejected_30d": rejected_30d,
            "decided_30d": decided_30d,
            "top_destination": top_destination,
            "avg_pigs_per_shipment": avg_pigs_per_shipment,
            "recent_rejection_remarks": recent_rejection_remarks,
        },
        "charts": {
            "transport_volume": transport_data,
            "status_distribution": status_dist,
            "top_destinations": farmer_top_destinations,
            "approval_funnel": approval_funnel,
        },
        "recent_applications": list(
            my_apps.order_by("-updated_at")[:5].values(
                "id", "application_id", "status", "transport_date"
            )
        ),
    }


def get_farmer_dashboard_data(user):
    user_id = getattr(user, "id", "anon")
    return get_or_set_cached_data(
        f"dashboard:farmer_metrics:{user_id}",
        lambda: _compute_farmer_dashboard_data(user),
        timeout=60,
    )


def _compute_opv_dashboard_data():
    now = timezone.now()
    thirty_days_ago = now - timedelta(days=30)
    sixty_days_ago = thirty_days_ago - timedelta(days=30)

    pending_qs = permits.PermitApplication.objects.filter(
        status=permits.PermitApplication.Status.FORWARDED_TO_OPV
    )
    pending_validation = pending_qs.count()
    oldest_waiting_opv_hours = _oldest_age_hours(pending_qs, field="updated_at")

    completed_today = permits.OPVValidation.objects.filter(
        validated_at__date=timezone.localdate(),
        status=permits.OPVValidation.Status.VALIDATED,
    ).count()

    # Current 30d vs prior 30d
    opv_processed_30 = permits.OPVValidation.objects.filter(
        validated_at__gte=thirty_days_ago
    )
    pri_processed_30 = permits.OPVValidation.objects.filter(
        validated_at__gte=sixty_days_ago, validated_at__lt=thirty_days_ago
    )

    total_validated_30 = opv_processed_30.count()
    total_rejected_30 = opv_processed_30.filter(
        status=permits.OPVValidation.Status.REJECTED
    ).count()
    passed_validations_30 = opv_processed_30.filter(
        status=permits.OPVValidation.Status.VALIDATED
    )
    total_passed_30 = passed_validations_30.count()

    pri_total_30 = pri_processed_30.count()
    pri_passed_qs = pri_processed_30.filter(
        status=permits.OPVValidation.Status.VALIDATED
    )
    pri_passed_30 = pri_passed_qs.count()

    rejection_rate = (
        round((total_rejected_30 / total_validated_30) * 100.0, 1)
        if total_validated_30 > 0
        else 0.0
    )
    pass_rate = (
        round((total_passed_30 / total_validated_30) * 100.0, 1)
        if total_validated_30 > 0
        else 0.0
    )
    pri_pass_rate = (
        round((pri_passed_30 / pri_total_30) * 100.0, 1) if pri_total_30 > 0 else None
    )

    total_volume = (
        passed_validations_30.aggregate(
            total=Sum("application__origins__number_of_pigs")
        )["total"]
        or 0
    )
    pri_volume = (
        pri_passed_qs.aggregate(total=Sum("application__origins__number_of_pigs"))[
            "total"
        ]
        or 0
    )

    avg_turnaround_hours = _avg_turnaround_hours(opv_processed_30, limit=50)
    pri_turnaround_hours = _avg_turnaround_hours(pri_processed_30, limit=50)

    two_weeks_ago = timezone.localdate() - timedelta(days=14)
    validation_history = (
        permits.OPVValidation.objects.filter(validated_at__date__gte=two_weeks_ago)
        .annotate(date=TruncDate("validated_at"))
        .values("date")
        .annotate(
            count=Count("id"),
            approved=Count(
                "id", filter=Q(status=permits.OPVValidation.Status.VALIDATED)
            ),
            rejected=Count(
                "id", filter=Q(status=permits.OPVValidation.Status.REJECTED)
            ),
        )
        .order_by("date")
    )
    validation_history_formatted = []
    validation_outcome_trend = []
    for item in validation_history:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m-%d")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            validation_history_formatted.append(
                {"date": date_str, "count": item["count"]}
            )
            validation_outcome_trend.append(
                {
                    "date": date_str,
                    "approved": item["approved"] or 0,
                    "rejected": item["rejected"] or 0,
                }
            )

    # SLA turnaround distribution buckets (30d validated permits)
    sla_counts = {"< 2h": 0, "2–6h": 0, "6–24h": 0, "> 24h": 0}
    for v in (
        passed_validations_30.filter(validated_at__isnull=False)
        .select_related("application")
        .order_by("-validated_at")[:200]
    ):
        if v.validated_at and v.application and v.application.created_at:
            hrs = max((v.validated_at - v.application.created_at).total_seconds() / 3600.0, 0.0)
            if hrs < 2:
                sla_counts["< 2h"] += 1
            elif hrs < 6:
                sla_counts["2–6h"] += 1
            elif hrs <= 24:
                sla_counts["6–24h"] += 1
            else:
                sla_counts["> 24h"] += 1
    turnaround_buckets = [
        {"bucket": "< 2h", "count": sla_counts["< 2h"], "fill": "#15803d"},
        {"bucket": "2–6h", "count": sla_counts["2–6h"], "fill": "#0284c7"},
        {"bucket": "6–24h", "count": sla_counts["6–24h"], "fill": "#d97706"},
        {"bucket": "> 24h", "count": sla_counts["> 24h"], "fill": "#b91c1c"},
    ]
    total_sla_samples = sum(sla_counts.values())
    within_24h_pct = (
        round(((total_sla_samples - sla_counts["> 24h"]) / total_sla_samples) * 100.0, 1)
        if total_sla_samples > 0
        else None
    )

    # Top Origin -> Destination corridors (30d validated swine heads)
    corridor_qs = (
        passed_validations_30.values(
            "application__origins__barangay__name",
            "application__destination",
        )
        .annotate(count=Sum("application__origins__number_of_pigs"))
        .order_by("-count")[:6]
    )
    top_corridors = [
        {
            "corridor": f"{row['application__origins__barangay__name']} → {row['application__destination']}",
            "count": row["count"] or 0,
        }
        for row in corridor_qs
        if row["application__origins__barangay__name"] and row["application__destination"]
    ]

    rejections = opv_processed_30.filter(
        status=permits.OPVValidation.Status.REJECTED
    ).values_list("remarks", flat=True)
    category_counts = {}
    for remark in rejections:
        cat = classify_rejection_remark(remark)
        category_counts[cat] = category_counts.get(cat, 0) + 1

    rejection_reasons_data = sorted(
        [{"reason": k, "count": v} for k, v in category_counts.items()],
        key=lambda x: x["count"],
        reverse=True,
    )[:5]

    top_barangays_qs = (
        passed_validations_30.values("application__origins__barangay__name")
        .annotate(count=Sum("application__origins__number_of_pigs"))
        .order_by("-count")[:5]
    )
    top_barangays = [
        {"name": item["application__origins__barangay__name"], "count": item["count"] or 0}
        for item in top_barangays_qs
        if item["application__origins__barangay__name"]
    ]

    top_destinations_qs = (
        passed_validations_30.values("application__destination")
        .annotate(count=Sum("application__origins__number_of_pigs"))
        .order_by("-count")[:5]
    )
    top_destinations = [
        {"name": item["application__destination"], "count": item["count"] or 0}
        for item in top_destinations_qs
        if item["application__destination"]
    ]

    top_rejection = None
    if rejection_reasons_data and total_rejected_30 > 0:
        lead_rej = rejection_reasons_data[0]
        top_rejection = {
            "reason": lead_rej["reason"],
            "count": lead_rej["count"],
            "share_pct": round((lead_rej["count"] / total_rejected_30) * 100.0, 1),
        }

    top_origin = None
    if top_barangays and total_volume > 0:
        lead_o = top_barangays[0]
        top_origin = {
            "name": lead_o["name"],
            "count": lead_o["count"],
            "share_pct": round((lead_o["count"] / total_volume) * 100.0, 1),
        }

    top_destination = None
    if top_destinations and total_volume > 0:
        lead_d = top_destinations[0]
        top_destination = {
            "name": lead_d["name"],
            "count": lead_d["count"],
            "share_pct": round((lead_d["count"] / total_volume) * 100.0, 1),
        }

    return {
        "kpis": {
            "waiting_for_opv": pending_validation,
            "oldest_waiting_opv_hours": oldest_waiting_opv_hours,
            "validated_today": completed_today,
            "validations_processed_30d": total_validated_30,
            "rejection_rate": rejection_rate,
            "pass_rate": pass_rate,
            "total_volume": total_volume,
            "avg_turnaround_hours": avg_turnaround_hours,
        },
        "deltas": {
            "validations_processed": compute_delta(total_validated_30, pri_total_30),
            "pass_rate": compute_pp_delta(pass_rate, pri_pass_rate)
            if total_validated_30 > 0
            else None,
            "total_volume": compute_delta(total_volume, pri_volume),
            "avg_turnaround_hours": compute_delta(
                avg_turnaround_hours, pri_turnaround_hours
            ),
        },
        "analysis_facts": {
            "passed_30d": total_passed_30,
            "rejected_30d": total_rejected_30,
            "top_rejection": top_rejection,
            "top_origin": top_origin,
            "top_destination": top_destination,
            "within_24h_sla_pct": within_24h_pct,
            "over_24h_count": sla_counts["> 24h"],
            "top_corridor": top_corridors[0] if top_corridors else None,
        },
        "charts": {
            "validation_history": validation_history_formatted,
            "validation_outcome_trend": validation_outcome_trend,
            "turnaround_buckets": turnaround_buckets,
            "rejection_reasons": rejection_reasons_data,
            "top_barangays": top_barangays,
            "top_destinations": top_destinations,
            "top_corridors": top_corridors,
        },
    }


def get_opv_dashboard_data():
    return get_or_set_cached_data(
        "dashboard:opv_metrics",
        _compute_opv_dashboard_data,
        timeout=120,
    )


def _compute_inspector_dashboard_data(user):
    now = timezone.now()
    cur_start = now - timedelta(days=14)
    pri_start = cur_start - timedelta(days=14)

    my_logs = inspector.InspectorLogs.objects.filter(inspector=user)
    cur_logs = my_logs.filter(scanned_at__gte=cur_start)
    pri_logs = my_logs.filter(scanned_at__gte=pri_start, scanned_at__lt=cur_start)

    total_scans = my_logs.count()
    scans_14d = cur_logs.count()
    pri_scans_14d = pri_logs.count()
    scans_today = my_logs.filter(scanned_at__date=timezone.localdate()).count()

    unique_permits_scanned_14d = (
        cur_logs.values("application_id").distinct().count()
    )
    swine_heads_inspected_14d = (
        permits.TransportOrigin.objects.filter(
            application_id__in=cur_logs.values("application_id").distinct()
        ).aggregate(total=Sum("number_of_pigs"))["total"]
        or 0
    )
    pri_swine_heads_14d = (
        permits.TransportOrigin.objects.filter(
            application_id__in=pri_logs.values("application_id").distinct()
        ).aggregate(total=Sum("number_of_pigs"))["total"]
        or 0
    )

    released_14d_qs = permits.PermitApplication.objects.filter(
        status=permits.PermitApplication.Status.RELEASED,
        updated_at__gte=cur_start,
    )
    released_permits_14d = released_14d_qs.count()
    checked_released_14d = released_14d_qs.filter(is_checked=True).count()
    checkpoint_coverage_pct = (
        round((checked_released_14d / released_permits_14d) * 100.0, 1)
        if released_permits_14d > 0
        else None
    )

    # System-wide active permits (What's on the road?)
    currently_active_permits = active_permit_applications_qs().count()

    two_weeks_ago = timezone.localdate() - timedelta(days=14)
    activity_trend = (
        my_logs.filter(scanned_at__date__gte=two_weeks_ago)
        .annotate(date=TruncDate("scanned_at"))
        .values("date")
        .annotate(count=Count("id"))
        .order_by("date")
    )
    activity_trend_formatted = []
    for item in activity_trend:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m-%d")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            activity_trend_formatted.append({"date": date_str, "count": item["count"]})

    peak_activity = (
        my_logs.annotate(hour=ExtractHour("scanned_at"))
        .values("hour")
        .annotate(count=Count("id"))
        .order_by("hour")
    )
    hour_map = {item["hour"]: item["count"] for item in peak_activity}
    full_peak_activity = [
        {"hour": f"{h:02d}:00", "count": hour_map.get(h, 0)} for h in range(24)
    ]

    top_hours = sorted(
        [(h, c) for h, c in hour_map.items() if c > 0],
        key=lambda pair: pair[1],
        reverse=True,
    )[:3]
    peak_hours = [f"{h:02d}:00" for h, _ in top_hours]
    peak_hour_share_pct = (
        round((sum(c for _, c in top_hours) / total_scans) * 100.0, 1)
        if total_scans > 0 and top_hours
        else 0.0
    )

    top_dest_row = (
        cur_logs.values("application__destination")
        .annotate(scans=Count("id"))
        .order_by("-scans")
        .first()
    )
    top_destination = (
        {
            "name": top_dest_row["application__destination"],
            "scans": top_dest_row["scans"],
        }
        if top_dest_row and top_dest_row["application__destination"]
        else None
    )
    avg_pigs_per_scan = (
        round(swine_heads_inspected_14d / unique_permits_scanned_14d, 1)
        if unique_permits_scanned_14d > 0
        else None
    )

    # Daily checkpoint coverage (14d): verified vs unverified released permits
    daily_cov_qs = (
        permits.PermitApplication.objects.filter(
            status=permits.PermitApplication.Status.RELEASED,
            updated_at__date__gte=two_weeks_ago,
        )
        .annotate(date=TruncDate("updated_at"))
        .values("date")
        .annotate(
            verified=Count("id", filter=Q(is_checked=True)),
            unverified=Count("id", filter=Q(is_checked=False)),
        )
        .order_by("date")
    )
    daily_coverage = []
    for item in daily_cov_qs:
        if item["date"]:
            date_str = (
                item["date"].strftime("%Y-%m-%d")
                if hasattr(item["date"], "strftime")
                else str(item["date"])
            )
            daily_coverage.append(
                {
                    "date": date_str,
                    "verified": item["verified"] or 0,
                    "unverified": item["unverified"] or 0,
                }
            )

    # Top inspected Origin -> Destination corridors (14d)
    insp_corridors_qs = (
        permits.TransportOrigin.objects.filter(
            application_id__in=cur_logs.values("application_id").distinct()
        )
        .values("barangay__name", "application__destination")
        .annotate(count=Sum("number_of_pigs"))
        .order_by("-count")[:6]
    )
    insp_top_corridors = [
        {
            "corridor": f"{row['barangay__name']} → {row['application__destination']}",
            "count": row["count"] or 0,
        }
        for row in insp_corridors_qs
        if row["barangay__name"] and row["application__destination"]
    ]

    recent_logs = (
        my_logs.select_related("application")
        .annotate(total_pigs=Coalesce(Sum("application__origins__number_of_pigs"), 0))
        .order_by("-scanned_at")[:5]
    )
    recent_activity = [
        {
            "application_id": log.application.application_id,
            "scanned_at": timezone.localtime(log.scanned_at).strftime(
                "%Y-%m-%d %I:%M %p"
            )
            if log.scanned_at
            else "",
            "destination": log.application.destination,
            "total_pigs": log.total_pigs,
        }
        for log in recent_logs
    ]

    return {
        "kpis": {
            "my_total_scans": total_scans,
            "scans_14d": scans_14d,
            "scans_today": scans_today,
            "swine_heads_inspected_14d": swine_heads_inspected_14d,
            "checkpoint_coverage_pct": checkpoint_coverage_pct,
            "unique_permits_scanned_14d": unique_permits_scanned_14d,
            "total_active_permits_in_system": currently_active_permits,
        },
        "deltas": {
            "scans_14d": compute_delta(scans_14d, pri_scans_14d),
            "swine_heads_inspected_14d": compute_delta(
                swine_heads_inspected_14d, pri_swine_heads_14d
            ),
        },
        "analysis_facts": {
            "peak_hours": peak_hours,
            "peak_hour_share_pct": peak_hour_share_pct,
            "top_destination": top_destination,
            "avg_pigs_per_scan": avg_pigs_per_scan,
            "released_permits_14d": released_permits_14d,
            "checked_released_14d": checked_released_14d,
            "top_corridor": insp_top_corridors[0] if insp_top_corridors else None,
        },
        "charts": {
            "activity_trend": activity_trend_formatted,
            "daily_coverage": daily_coverage,
            "peak_activity": full_peak_activity,
            "top_corridors": insp_top_corridors,
        },
        "recent_activity": recent_activity,
    }


def get_inspector_dashboard_data(user):
    user_id = getattr(user, "id", "anon")
    return get_or_set_cached_data(
        f"dashboard:inspector_metrics:{user_id}",
        lambda: _compute_inspector_dashboard_data(user),
        timeout=120,
    )


def _compute_barangay_dashboard_data(user):
    barangay = getattr(user, "barangay", None)
    empty_breakdown = {
        "inahin": 0,
        "barako": 0,
        "starter": 0,
        "grower": 0,
        "fattener": 0,
        "bulaw": 0,
    }

    if not barangay:
        return {
            "barangay": None,
            "census": {
                "date": None,
                "survey_date": None,
                "has_observations": False,
                "raiser_count": 0,
                "density_level": "No data",
                "prior_date": None,
            },
            "kpis": {
                "total_pigs": None,
                "breeder_share_pct": None,
                "inahin": 0,
                "barako": 0,
                "permits_originating_30d": 0,
                "pigs_shipped_30d": 0,
                "outflow_to_stock_pct": None,
                "density_level": "No data",
            },
            "deltas": {
                "total_pigs_qoq": None,
                "permits_originating": None,
                "pigs_shipped": None,
            },
            "analysis_facts": {
                "breeder_count": 0,
                "grow_out_count": 0,
                "dominant_stage": None,
                "prior_total_pigs": None,
                "quarters_recorded": 0,
            },
            "charts": {
                "stage_breakdown": [
                    {"type": label, "count": 0, "fill": "#0284c7" if label in ("Inahin", "Barako") else "#15803d"}
                    for label in (
                        "Inahin",
                        "Barako",
                        "Starter",
                        "Grower",
                        "Fattener",
                        "Bulaw",
                    )
                ],
                "census_history": [],
                "stock_vs_outflow_history": [],
                "top_raisers": [],
            },
            "recent_surveys": [],
        }

    from apps.maps.census import census_history, current_census

    current_row = next(
        (row for row in current_census() if row["barangay"] == barangay.name), None
    )
    history = census_history(maps_models.HogSurvey.objects.all(), [barangay])
    observed_history = [row for row in history if row["has_observations"]]
    previous_row = observed_history[-2] if len(observed_history) > 1 else None

    breakdown = (
        current_row["breakdown"]
        if current_row and current_row.get("breakdown")
        else empty_breakdown
    )
    total_pigs = current_row["total_pigs"] if current_row else None
    prior_total_pigs = previous_row["total_pigs"] if previous_row else None
    has_observations = bool(current_row and current_row["has_observations"])

    inahin = breakdown.get("inahin", 0)
    barako = breakdown.get("barako", 0)
    breeder_count = inahin + barako
    grow_out_count = (
        breakdown.get("starter", 0)
        + breakdown.get("grower", 0)
        + breakdown.get("fattener", 0)
        + breakdown.get("bulaw", 0)
    )
    breeder_share_pct = (
        round((breeder_count / total_pigs) * 100.0, 1)
        if total_pigs and total_pigs > 0
        else None
    )

    # 30-day originating permit movements vs prior 30 days
    now = timezone.now()
    cur_start = now - timedelta(days=30)
    pri_start = cur_start - timedelta(days=30)

    cur_origins = permits.TransportOrigin.objects.filter(
        barangay=barangay,
        application__created_at__gte=cur_start,
    )
    pri_origins = permits.TransportOrigin.objects.filter(
        barangay=barangay,
        application__created_at__gte=pri_start,
        application__created_at__lt=cur_start,
    )
    permits_originating_30d = cur_origins.values("application_id").distinct().count()
    pri_permits_originating = pri_origins.values("application_id").distinct().count()

    pigs_shipped_30d = (
        cur_origins.filter(
            application__status=permits.PermitApplication.Status.RELEASED
        ).aggregate(total=Sum("number_of_pigs"))["total"]
        or 0
    )
    pri_pigs_shipped = (
        pri_origins.filter(
            application__status=permits.PermitApplication.Status.RELEASED
        ).aggregate(total=Sum("number_of_pigs"))["total"]
        or 0
    )
    outflow_to_stock_pct = (
        round((pigs_shipped_30d / total_pigs) * 100.0, 1)
        if total_pigs and total_pigs > 0
        else None
    )

    stage_breakdown = [
        {"type": "Inahin", "count": breakdown.get("inahin", 0), "fill": "#0284c7"},
        {"type": "Barako", "count": breakdown.get("barako", 0), "fill": "#0284c7"},
        {"type": "Starter", "count": breakdown.get("starter", 0), "fill": "#15803d"},
        {"type": "Grower", "count": breakdown.get("grower", 0), "fill": "#15803d"},
        {"type": "Fattener", "count": breakdown.get("fattener", 0), "fill": "#15803d"},
        {"type": "Bulaw", "count": breakdown.get("bulaw", 0), "fill": "#15803d"},
    ]
    dominant_stage = None
    if total_pigs and total_pigs > 0:
        top_stage = max(stage_breakdown, key=lambda s: s["count"])
        dominant_stage = {
            "type": top_stage["type"],
            "count": top_stage["count"],
            "share_pct": round((top_stage["count"] / total_pigs) * 100.0, 1),
        }

    history_chart = [
        {"date": row["census_date"], "count": row["total_pigs"]} for row in history
    ]

    # Quarterly Stock vs Quarterly Released Outflow
    outflow_by_quarter = {}
    for row in (
        permits.TransportOrigin.objects.filter(
            barangay=barangay,
            application__status=permits.PermitApplication.Status.RELEASED,
        )
        .values("application__transport_date__year", "application__transport_date__quarter")
        .annotate(outflow=Sum("number_of_pigs"))
    ):
        yr = row["application__transport_date__year"]
        qtr = row["application__transport_date__quarter"]
        if yr and qtr:
            outflow_by_quarter[(yr, qtr)] = row["outflow"] or 0

    stock_vs_outflow_history = [
        {
            "date": f"{row['year']} Q{row['quarter']}" if row.get("year") and row.get("quarter") else row["census_date"],
            "stock": row["total_pigs"] or 0,
            "outflow": outflow_by_quarter.get((row.get("year"), row.get("quarter")), 0),
        }
        for row in history
        if row.get("year") and row.get("quarter")
    ]

    # Top 5 surveyed raisers in latest completed quarter (deduplicated per raiser)
    from apps.maps.census import normalize as normalize_name

    top_raisers = []
    if current_row and current_row.get("year") and current_row.get("quarter"):
        q_obs = maps_models.HogSurvey.objects.filter(
            barangay=barangay,
            survey_date__isnull=False,
            survey_date__year=current_row["year"],
            survey_date__quarter=current_row["quarter"],
        ).order_by("survey_date", "pk")
        latest_raiser = {}
        for s in q_obs:
            ident = normalize_name(s.farmer_name) or ("unnamed", s.pk)
            prev = latest_raiser.get(ident)
            if prev is None or (s.survey_date, s.pk) > (prev.survey_date, prev.pk):
                latest_raiser[ident] = s
        raiser_totals = [
            {
                "name": (s.farmer_name or "").strip() or "Unnamed Raiser",
                "count": sum(getattr(s, f) for f in maps_models.HogSurvey.PIG_FIELDS),
            }
            for s in latest_raiser.values()
        ]
        top_raisers = sorted(raiser_totals, key=lambda r: r["count"], reverse=True)[:5]

    top_raiser_share_pct = (
        round((top_raisers[0]["count"] / total_pigs) * 100.0, 1)
        if top_raisers and total_pigs and total_pigs > 0
        else None
    )

    recent_surveys_qs = maps_models.HogSurvey.objects.filter(
        barangay=barangay
    ).order_by("-survey_date", "-id")[:10]
    recent_surveys = [
        {
            "id": s.id,
            "survey_date": s.survey_date.isoformat() if s.survey_date else None,
            "farmer_name": s.farmer_name or "",
            "inahin": s.inahin,
            "barako": s.barako,
            "starter": s.starter,
            "grower": s.grower,
            "fattener": s.fattener,
            "bulaw": s.bulaw,
            "total_pigs": s.total_pigs,
        }
        for s in recent_surveys_qs
    ]

    return {
        "barangay": {"id": barangay.id, "name": barangay.name},
        "census": {
            "date": current_row["census_date"] if current_row else None,
            "survey_date": current_row["survey_date"] if current_row else None,
            "has_observations": has_observations,
            "raiser_count": current_row["raiser_count"] if current_row else 0,
            "density_level": current_row["density_level"]
            if current_row
            else "No data",
            "prior_date": previous_row["census_date"] if previous_row else None,
        },
        "kpis": {
            "total_pigs": total_pigs,
            "breeder_share_pct": breeder_share_pct,
            "inahin": inahin,
            "barako": barako,
            "permits_originating_30d": permits_originating_30d,
            "pigs_shipped_30d": pigs_shipped_30d,
            "outflow_to_stock_pct": outflow_to_stock_pct,
            "density_level": current_row["density_level"]
            if current_row
            else "No data",
        },
        "deltas": {
            "total_pigs_qoq": compute_delta(total_pigs, prior_total_pigs),
            "permits_originating": compute_delta(
                permits_originating_30d, pri_permits_originating
            ),
            "pigs_shipped": compute_delta(pigs_shipped_30d, pri_pigs_shipped),
        },
        "analysis_facts": {
            "breeder_count": breeder_count,
            "grow_out_count": grow_out_count,
            "dominant_stage": dominant_stage,
            "prior_total_pigs": prior_total_pigs,
            "quarters_recorded": len(observed_history),
            "top_raiser": top_raisers[0] if top_raisers else None,
            "top_raiser_share_pct": top_raiser_share_pct,
        },
        "charts": {
            "stage_breakdown": stage_breakdown,
            "census_history": history_chart,
            "stock_vs_outflow_history": stock_vs_outflow_history,
            "top_raisers": top_raisers,
        },
        "recent_surveys": recent_surveys,
    }


def get_barangay_dashboard_data(user):
    barangay_id = getattr(user, "barangay_id", None) or "none"
    version = get_cache_version("dashboard:barangay_metrics:version")
    return get_or_set_cached_data(
        f"dashboard:barangay_metrics:v{version}:{barangay_id}",
        lambda: _compute_barangay_dashboard_data(user),
        timeout=120,
    )
