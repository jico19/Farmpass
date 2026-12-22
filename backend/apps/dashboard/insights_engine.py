import json
import logging
import time
from datetime import timedelta

import requests
from django.conf import settings
from django.utils import timezone

from .models import CachedInsight
from .services import (
    _compute_agri_dashboard_data,
    _compute_barangay_dashboard_data,
    _compute_farmer_dashboard_data,
    _compute_inspector_dashboard_data,
    _compute_opv_dashboard_data,
)

logger = logging.getLogger(__name__)


def _fmt_delta(delta_obj, label="vs last 30d"):
    """Format a compute_delta dict into a concise parenthetical clause."""
    if not isinstance(delta_obj, dict):
        return ""
    pct = delta_obj.get("delta_pct")
    if pct is None:
        return ""
    unit = delta_obj.get("unit", "%")
    sign = "+" if pct > 0 else ""
    if unit == "pp":
        return f" ({sign}{pct} pp {label})"
    return f" ({sign}{pct}% {label})"


def _fmt_hours(hours):
    if hours is None:
        return "N/A"
    if hours >= 48:
        return f"{round(hours / 24.0, 1)}d"
    return f"{hours}h"


class RoleMetricExtractor:
    """
    Single-source metric extractor backed directly by dashboard services
    so descriptive takeaways match rendered KPIs and charts 1:1.
    """

    @classmethod
    def extract_agri_metrics(cls):
        data = _compute_agri_dashboard_data()
        kpis = data["kpis"]
        deltas = data["deltas"]
        return {
            "role": "Agri",
            "current_period_days": 30,
            "kpis": kpis,
            "deltas": deltas,
            "census": data["census"],
            "analysis_facts": data["analysis_facts"],
            "charts_summary": {
                "top_density": data["charts"]["density_trend"][:5],
                "status_distribution": data["charts"]["status_distribution"],
            },
            # Legacy-compatible keys for snapshot inspection
            "current_metrics": {
                "submissions": kpis["submissions_30d"],
                "permits_released": kpis["permits_released_30d"],
                "permits_rejected": data["analysis_facts"]["rejected_30d"],
                "swine_shipped": kpis["swine_shipped_30d"],
                "revenue_php": kpis["revenue_30d"],
            },
            "prior_metrics": {
                "submissions": (deltas["submissions"] or {}).get("prior", 0),
                "permits_released": (deltas["permits_released"] or {}).get("prior", 0),
                "swine_shipped": (deltas["swine_shipped"] or {}).get("prior", 0),
                "revenue_php": (deltas["revenue_php"] or {}).get("prior", 0),
            },
            "backlog_and_queue": {
                "pending_agri_review": kpis["pending_agri_review"],
                "awaiting_payment": kpis["awaiting_payment"],
                "forwarded_to_opv": kpis["currently_at_opv"],
            },
        }

    @classmethod
    def extract_farmer_metrics(cls, user):
        data = _compute_farmer_dashboard_data(user)
        kpis = data["kpis"]
        deltas = data["deltas"]
        return {
            "role": "Farmer",
            "current_period_days": 30,
            "kpis": kpis,
            "deltas": deltas,
            "analysis_facts": data["analysis_facts"],
            "current_metrics": {
                "applications_submitted": kpis["submissions_30d"],
                "applications_approved": data["analysis_facts"]["approved_30d"],
                "applications_rejected": kpis["rejected_30d"],
                "swine_transported": kpis["swine_shipped_30d"],
            },
            "prior_metrics": {
                "applications_submitted": (deltas["submissions"] or {}).get("prior", 0),
                "swine_transported": (deltas["swine_shipped"] or {}).get("prior", 0),
            },
            "status_summary": {
                "active_ready_to_use_permits": kpis["active_permits"],
                "pending_payments_required": kpis["pending_payments"],
            },
        }

    @classmethod
    def extract_barangay_metrics(cls, user):
        data = _compute_barangay_dashboard_data(user)
        kpis = data["kpis"]
        deltas = data["deltas"]
        barangay = data["barangay"]
        return {
            "role": "Barangay",
            "barangay_name": barangay["name"] if barangay else "Unassigned Barangay",
            "current_period_days": 30,
            "kpis": kpis,
            "deltas": deltas,
            "census": data["census"],
            "analysis_facts": data["analysis_facts"],
            "has_observations": data["census"]["has_observations"],
            "current_metrics": {
                "total_registered_pigs": kpis["total_pigs"],
                "permits_originating": kpis["permits_originating_30d"],
            },
            "prior_metrics": {
                "total_registered_pigs": data["analysis_facts"]["prior_total_pigs"],
                "permits_originating": (deltas["permits_originating"] or {}).get(
                    "prior", 0
                ),
            },
        }

    @classmethod
    def extract_opv_metrics(cls):
        data = _compute_opv_dashboard_data()
        kpis = data["kpis"]
        deltas = data["deltas"]
        return {
            "role": "OPV",
            "current_period_days": 30,
            "kpis": kpis,
            "deltas": deltas,
            "analysis_facts": data["analysis_facts"],
            "current_metrics": {
                "validations_processed": kpis["validations_processed_30d"],
                "passed_count": data["analysis_facts"]["passed_30d"],
                "rejected_count": data["analysis_facts"]["rejected_30d"],
                "pass_rate_pct": kpis["pass_rate"],
                "rejection_rate_pct": kpis["rejection_rate"],
                "avg_turnaround_hours": kpis["avg_turnaround_hours"],
            },
            "prior_metrics": {
                "validations_processed": (
                    deltas["validations_processed"] or {}
                ).get("prior", 0),
                "pass_rate_pct": (deltas["pass_rate"] or {}).get("prior", 0),
            },
            "pending_validation_queue": kpis["waiting_for_opv"],
        }

    @classmethod
    def extract_inspector_metrics(cls, user):
        data = _compute_inspector_dashboard_data(user)
        kpis = data["kpis"]
        deltas = data["deltas"]
        return {
            "role": "Inspector",
            "current_period_days": 14,
            "kpis": kpis,
            "deltas": deltas,
            "analysis_facts": data["analysis_facts"],
            "current_metrics": {
                "my_total_scans": kpis["scans_14d"],
                "scans_today": kpis["scans_today"],
                "active_permits_on_road": kpis["total_active_permits_in_system"],
            },
            "prior_metrics": {
                "my_total_scans": (deltas["scans_14d"] or {}).get("prior", 0),
            },
            "peak_transit_hours": data["analysis_facts"]["peak_hours"],
        }


class DeterministicTakeawayBuilder:
    """
    Produces strictly data-grounded, role-specific descriptive takeaways
    directly from computed database metrics. Zero generic filler.
    """

    @classmethod
    def build(cls, role: str, metrics: dict) -> dict:
        if role == "Agri":
            return cls._build_agri(metrics)
        if role == "Farmer":
            return cls._build_farmer(metrics)
        if role == "Barangay":
            return cls._build_barangay(metrics)
        if role == "OPV":
            return cls._build_opv(metrics)
        if role == "Inspector":
            return cls._build_inspector(metrics)
        return {
            "summary": "No role-specific metrics available.",
            "chart_insights": {},
            "trends": [{"text": "No activity recorded.", "severity": "neutral"}],
            "actions": ["Log permit activity to show dashboard metrics."],
        }

    @classmethod
    def _build_agri(cls, metrics: dict) -> dict:
        kpis = metrics.get("kpis") or {}
        deltas = metrics.get("deltas") or {}
        facts = metrics.get("analysis_facts") or {}
        census = metrics.get("census") or {}
        cur = metrics.get("current_metrics") or {}
        backlog = metrics.get("backlog_and_queue") or {}

        sub_30 = kpis.get("submissions_30d", cur.get("submissions", 0))
        rel_30 = kpis.get("permits_released_30d", cur.get("permits_released", 0))
        shipped_30 = kpis.get("swine_shipped_30d", cur.get("swine_shipped", 0))
        rev_30 = kpis.get("revenue_30d", cur.get("revenue_php", 0))
        pending_agri = kpis.get(
            "pending_agri_review", backlog.get("pending_agri_review", 0)
        )
        oldest_agri = kpis.get("oldest_pending_agri_hours")
        at_opv = kpis.get("currently_at_opv", backlog.get("forwarded_to_opv", 0))
        awaiting_pay = kpis.get(
            "awaiting_payment", backlog.get("awaiting_payment", 0)
        )
        total_pigs = kpis.get("total_pigs_registered", 0)
        digital_share = kpis.get("digital_payment_share_pct", 0.0)
        digital_tx = facts.get("digital_tx_count", 0)
        total_tx = facts.get("total_tx_30d", 0)
        otc_rev = facts.get("otc_revenue_30d", 0.0)
        top_b = facts.get("top_barangay")
        unreported = facts.get("unreported_barangays", 0)
        coverage = census.get("coverage") or {}
        obs_b = coverage.get("observed_barangays", 0)
        tot_b = coverage.get("total_barangays", 0)
        bottleneck = facts.get("bottleneck_stage")
        top_outflow = facts.get("top_outflow_barangay")

        # 1. Density chart takeaway
        if top_b and total_pigs > 0:
            density_title = f"{top_b['name']} Leads ({top_b['share_pct']}% of Herd)"
            density_insight = (
                f"{top_b['name']} accounts for {top_b['count']:,} of {total_pigs:,} registered pigs "
                f"across {obs_b}/{tot_b} reporting barangays."
            )
            density_action = (
                f"Follow up on {unreported} unreported barangays before comparing municipal totals."
                if unreported > 0
                else f"All {tot_b} barangays reported for the current census quarter."
            )
        else:
            density_title = "No Hog Survey Data Yet"
            density_insight = (
                f"0 registered pigs recorded across {obs_b}/{tot_b} barangays for the latest completed quarter."
            )
            density_action = "Upload or enter barangay hog survey records to show pig density."

        # 2. Status / pipeline bottleneck takeaway
        if bottleneck:
            age_str = (
                f" (oldest waiting {_fmt_hours(bottleneck['oldest_hours'])})"
                if bottleneck.get("oldest_hours") is not None
                else ""
            )
            status_title = f"Slowest Stage: {bottleneck['label']} ({bottleneck['count']})"
            status_insight = (
                f"{bottleneck['label']} holds the largest active queue with {bottleneck['count']} "
                f"application(s){age_str}. Breakdown: {pending_agri} at Agri, {at_opv} at OPV, "
                f"{awaiting_pay} awaiting payment."
            )
            status_action = (
                f"Review the {pending_agri} Agri item(s) first so they can move to OPV."
                if pending_agri > 0
                else f"Monitor {at_opv} OPV-queued and {awaiting_pay} payment-pending applications."
            )
        else:
            status_title = "No Pending Applications"
            status_insight = (
                f"0 applications waiting in Agri review, OPV review, or payment. "
                f"{rel_30} permit(s) released from {sub_30} submission(s) in the last 30 days."
            )
            status_action = "All review queues are clear."

        # 3. Trade Flow (Local vs Inter-Municipal) takeaway
        ship_delta_str = _fmt_delta(deltas.get("swine_shipped"))
        local_30 = facts.get("local_shipped_30d", 0)
        ext_30 = facts.get("external_shipped_30d", 0)
        ext_pct = facts.get("external_share_30d_pct", 0.0)
        if shipped_30 > 0:
            sub_title = f"{ext_pct}% Outside Sariaya ({shipped_30:,} Heads)"
            sub_insight = (
                f"{ext_30:,} heads moved outside Sariaya vs. {local_30:,} inside Sariaya "
                f"across {rel_30} released permit(s){ship_delta_str}."
            )
            if top_outflow and (top_outflow.get("outflow_pct") or 0) >= 50:
                sub_action = (
                    f"Check {top_outflow['name']}'s {top_outflow['outflow_pct']}% 30-day stock decrease "
                    f"against its latest hog survey."
                )
            else:
                sub_action = (
                    f"Monitor {top_outflow['name']} ({top_outflow['shipped']:,} heads) as the highest 30-day source."
                    if top_outflow
                    else "Continue monitoring local vs. outside Sariaya shipments."
                )
        else:
            pri_ship = (deltas.get("swine_shipped") or {}).get("prior", 0)
            sub_title = "0 Heads Shipped in 30 Days"
            sub_insight = f"No released swine shipments in the last 30 days (last 30d: {pri_ship:,} heads)."
            sub_action = (
                f"Release pending cleared applications ({awaiting_pay} awaiting payment) so permits can be used."
                if awaiting_pay > 0
                else "No released shipments to check for this 30-day window."
            )

        # 4. Top Destination Municipalities takeaway (30d released permits)
        top_muni = facts.get("top_destination_municipality")
        if top_muni and shipped_30 > 0:
            muni_total = top_muni.get("total_municipalities", 1)
            scope_note = "within Sariaya" if top_muni.get("is_local") else "outside Sariaya"
            dest_title = f"{top_muni['name']} Leads ({top_muni['share_pct']}% Share)"
            dest_insight = (
                f"{top_muni['name']} received {top_muni['pigs']:,} of {shipped_30:,} shipped pigs "
                f"across {top_muni['permits']} permit(s) ({scope_note}), out of {muni_total} "
                f"destination municipalit{'y' if muni_total == 1 else 'ies'} in the last 30 days."
            )
            if top_muni["share_pct"] >= 40 and not top_muni.get("is_local"):
                dest_action = (
                    f"Prioritize biosecurity checks on routes bound for {top_muni['name']}, "
                    f"which receives {top_muni['share_pct']}% of 30-day volume."
                )
            else:
                dest_action = (
                    f"Track outward shipments across all {muni_total} active destination "
                    f"municipalit{'y' if muni_total == 1 else 'ies'} ({ext_pct}% outside Sariaya)."
                )
        else:
            dest_title = "No Destination Shipments (30d)"
            dest_insight = "No released permits with destination municipalities in the last 30 days."
            dest_action = (
                f"Complete payment on {awaiting_pay} pending permit(s) to record released destinations."
                if awaiting_pay > 0
                else "Destination municipality rankings will appear once permits are released."
            )

        # 5. Revenue trend takeaway
        rev_delta_str = _fmt_delta(deltas.get("revenue_php"))
        if rev_30 > 0:
            rev_title = f"PHP {rev_30:,.2f} Collected (30d)"
            rev_insight = (
                f"PHP {rev_30:,.2f} cleared across {total_tx} transaction(s){rev_delta_str}. "
                f"Online payments make up {digital_share}% ({digital_tx}/{total_tx}); "
                f"cash/other payments total PHP {otc_rev:,.2f}."
            )
            rev_action = (
                f"Check PHP {otc_rev:,.2f} in non-digital payments with the Municipal Treasurer."
                if otc_rev > 0
                else f"100% of 30-day collections ({total_tx} tx) paid online."
            )
        else:
            pri_rev = (deltas.get("revenue_php") or {}).get("prior", 0)
            rev_title = "PHP 0.00 Collected (30d)"
            rev_insight = f"No cleared permit payments in the last 30 days (last 30d: PHP {pri_rev:,.2f})."
            rev_action = (
                f"Follow up on {awaiting_pay} permit(s) waiting for payment."
                if awaiting_pay > 0
                else "No pending permit fees to collect."
            )

        trends = [
            {
                "text": f"30-day revenue: PHP {rev_30:,.2f}{rev_delta_str} ({digital_share}% digital).",
                "severity": "positive" if (deltas.get("revenue_php") or {}).get("direction") == "up" else "neutral",
            },
            {
                "text": f"Agri review queue: {pending_agri} pending"
                + (f" (oldest {_fmt_hours(oldest_agri)})" if oldest_agri is not None else "")
                + ".",
                "severity": "warning" if pending_agri > 5 or (oldest_agri or 0) >= 24 else "positive",
            },
        ]
        actions = [status_action, density_action]
        summary = (
            f"Last 30 days: {sub_30} submissions, {rel_30} permits released ({shipped_30:,} heads), "
            f"and PHP {rev_30:,.2f} collected."
        )
        return {
            "summary": summary,
            "trends": trends,
            "actions": actions,
            "chart_insights": {
                "density_trend": {
                    "category": "PIG SURVEY SHARE",
                    "title": density_title,
                    "insight": density_insight,
                    "action": density_action,
                },
                "status_distribution": {
                    "category": "REVIEW QUEUE",
                    "title": status_title,
                    "insight": status_insight,
                    "action": status_action,
                },
                "submission_trend": {
                    "category": "LOCAL VS OUTSIDE",
                    "title": sub_title,
                    "insight": sub_insight,
                    "action": sub_action,
                },
                "top_destination_municipalities": {
                    "category": "TOP DESTINATIONS",
                    "title": dest_title,
                    "insight": dest_insight,
                    "action": dest_action,
                },
                "revenue_trend": {
                    "category": "PAYMENT METHODS",
                    "title": rev_title,
                    "insight": rev_insight,
                    "action": rev_action,
                },
            },
        }

    @classmethod
    def _build_opv(cls, metrics: dict) -> dict:
        kpis = metrics.get("kpis") or {}
        deltas = metrics.get("deltas") or {}
        facts = metrics.get("analysis_facts") or {}
        cur = metrics.get("current_metrics") or {}

        processed = kpis.get(
            "validations_processed_30d", cur.get("validations_processed", 0)
        )
        pass_rate = kpis.get("pass_rate", cur.get("pass_rate_pct", 0.0))
        rej_rate = kpis.get("rejection_rate", cur.get("rejection_rate_pct", 0.0))
        waiting = kpis.get("waiting_for_opv", metrics.get("pending_validation_queue", 0))
        oldest_wait = kpis.get("oldest_waiting_opv_hours")
        turnaround = kpis.get("avg_turnaround_hours", cur.get("avg_turnaround_hours"))
        volume = kpis.get("total_volume", 0)
        rejected = facts.get("rejected_30d", cur.get("rejected_count", 0))
        top_rej = facts.get("top_rejection")
        top_origin = facts.get("top_origin")
        top_dest = facts.get("top_destination")

        val_delta = _fmt_delta(deltas.get("validations_processed"))
        pass_delta = _fmt_delta(deltas.get("pass_rate"))

        # 1. Validation history
        if processed > 0:
            turn_clause = (
                f" Average review time: {_fmt_hours(turnaround)}."
                if turnaround is not None
                else ""
            )
            vh_title = f"{processed} Reviews Completed (30d)"
            vh_insight = (
                f"Processed {processed} application(s){val_delta} at a {pass_rate}% pass rate{pass_delta}.{turn_clause}"
            )
            vh_action = (
                f"Review {waiting} waiting application(s) (oldest waiting {_fmt_hours(oldest_wait)})."
                if waiting > 0
                else "No applications waiting for review."
            )
        else:
            vh_title = "0 Reviews Completed (30d)"
            vh_insight = f"No OPV reviews logged in the last 30 days; {waiting} item(s) currently waiting."
            vh_action = (
                f"Process the {waiting} queued application(s) awaiting OPV review."
                if waiting > 0
                else "No pending OPV applications to process."
            )

        # 2. Rejection reasons
        if top_rej and rejected > 0:
            rr_title = f"Top Hold: {top_rej['reason']} ({top_rej['share_pct']}%)"
            rr_insight = (
                f"{rejected} rejection(s) in 30 days ({rej_rate}% rejection rate). "
                f"'{top_rej['reason']}' caused {top_rej['count']} of {rejected} holds."
            )
            rr_action = (
                f"Check '{top_rej['reason']}' during Agri review to cut repeat work."
            )
        else:
            rr_title = "0 Rejections Recorded (30d)"
            rr_insight = f"All {processed} reviewed application(s) passed without rejection in the last 30 days."
            rr_action = "No repeat rejection issues this period."

        # 3. Top origin barangays
        if top_origin and volume > 0:
            ob_title = f"Top Origin: {top_origin['name']} ({top_origin['share_pct']}%)"
            ob_insight = (
                f"{top_origin['name']} originated {top_origin['count']:,} of {volume:,} validated swine heads "
                f"over the last 30 days."
            )
            ob_action = f"Double-check health certificates for shipments from {top_origin['name']}."
        else:
            ob_title = "No Validated Origins (30d)"
            ob_insight = "No validated swine headcount recorded by origin barangay in the last 30 days."
            ob_action = "Approve pending OPV applications to show origin pig counts."

        # 4. Top destination markets
        if top_dest and volume > 0:
            dm_title = f"Top Market: {top_dest['name']} ({top_dest['share_pct']}%)"
            dm_insight = (
                f"{top_dest['name']} received {top_dest['count']:,} of {volume:,} validated swine heads "
                f"in the last 30 days."
            )
            dm_action = f"Check that buyer accreditation is active for {top_dest['name']}."
        else:
            dm_title = "No Validated Destinations (30d)"
            dm_insight = "No validated shipment destinations recorded in the last 30 days."
            dm_action = "Destination rankings will appear once OPV reviews are approved."

        # 5. SLA Turnaround buckets takeaway
        sla_pct = facts.get("within_24h_sla_pct")
        over_24h = facts.get("over_24h_count", 0)
        if sla_pct is not None:
            sla_title = f"{sla_pct}% Reviewed Within 24h"
            sla_insight = (
                f"{sla_pct}% of reviewed permits cleared within 24 hours; "
                f"{over_24h} took over 24 hours (average {_fmt_hours(turnaround)})."
            )
            sla_action = (
                f"Check the {over_24h} review(s) over 24 hours to reduce delays."
                if over_24h > 0
                else "All reviews in the last 30 days finished within 24 hours."
            )
        else:
            sla_title = "No Reviews Yet (30d)"
            sla_insight = "No completed reviews in the last 30 days to measure review speed."
            sla_action = "Review queued OPV applications to show review speed."

        # 6. Top Origin -> Destination corridor takeaway
        top_corr = facts.get("top_corridor")
        if top_corr and volume > 0:
            corr_share = round((top_corr["count"] / volume) * 100.0, 1)
            corr_title = f"Top Route: {top_corr['corridor']}"
            corr_insight = (
                f"{top_corr['corridor']} carried {top_corr['count']:,} heads ({corr_share}% of "
                f"validated 30-day volume)."
            )
            corr_action = f"Focus vet spot-checks along {top_corr['corridor']}."
        else:
            corr_title = "No Active Routes (30d)"
            corr_insight = "No validated origin-to-destination routes recorded in the last 30 days."
            corr_action = "Route rankings appear once OPV reviews are approved."

        trends = [
            {
                "text": f"30-day pass rate: {pass_rate}% across {processed} validations ({rej_rate}% rejected).",
                "severity": "positive" if pass_rate >= 80 else "warning",
            },
            {
                "text": f"Waiting queue: {waiting} application(s)"
                + (f" (oldest {_fmt_hours(oldest_wait)})" if oldest_wait is not None else "")
                + ".",
                "severity": "warning" if waiting > 10 or (oldest_wait or 0) >= 24 else "positive",
            },
        ]
        actions = [vh_action, rr_action]
        summary = (
            f"OPV processed {processed} validation(s) in 30 days ({pass_rate}% pass rate, "
            f"{volume:,} heads validated, {waiting} currently waiting)."
        )
        return {
            "summary": summary,
            "trends": trends,
            "actions": actions,
            "chart_insights": {
                "validation_history": {
                    "category": "REVIEWS & QUEUE",
                    "title": vh_title,
                    "insight": vh_insight,
                    "action": vh_action,
                },
                "rejection_reasons": {
                    "category": "REJECTION REASONS",
                    "title": rr_title,
                    "insight": rr_insight,
                    "action": rr_action,
                },
                "top_barangays": {
                    "category": "TOP ORIGINS",
                    "title": ob_title,
                    "insight": ob_insight,
                    "action": ob_action,
                },
                "top_destinations": {
                    "category": "TOP DESTINATIONS",
                    "title": dm_title,
                    "insight": dm_insight,
                    "action": dm_action,
                },
                "turnaround_buckets": {
                    "category": "REVIEW SPEED",
                    "title": sla_title,
                    "insight": sla_insight,
                    "action": sla_action,
                },
                "top_corridors": {
                    "category": "TOP ROUTES",
                    "title": corr_title,
                    "insight": corr_insight,
                    "action": corr_action,
                },
            },
        }

    @classmethod
    def _build_farmer(cls, metrics: dict) -> dict:
        kpis = metrics.get("kpis") or {}
        deltas = metrics.get("deltas") or {}
        facts = metrics.get("analysis_facts") or {}
        cur = metrics.get("current_metrics") or {}
        status_sum = metrics.get("status_summary") or {}

        shipped_30 = kpis.get("swine_shipped_30d", cur.get("swine_transported", 0))
        sub_30 = kpis.get("submissions_30d", cur.get("applications_submitted", 0))
        active = kpis.get(
            "active_permits", status_sum.get("active_ready_to_use_permits", 0)
        )
        pending_pay = kpis.get(
            "pending_payments", status_sum.get("pending_payments_required", 0)
        )
        first_pass = kpis.get("first_pass_rate_30d")
        avg_hours = kpis.get("avg_processing_hours")
        fees_30 = kpis.get("total_fees_paid_30d", 0.0)
        approved_30 = facts.get("approved_30d", cur.get("applications_approved", 0))
        rejected_30 = kpis.get("rejected_30d", cur.get("applications_rejected", 0))
        decided_30 = facts.get("decided_30d", approved_30 + rejected_30)
        top_dest = facts.get("top_destination")
        avg_pigs = facts.get("avg_pigs_per_shipment")
        remarks = facts.get("recent_rejection_remarks") or []

        ship_delta = _fmt_delta(deltas.get("swine_shipped"))

        # 1. Transport volume takeaway
        if shipped_30 > 0:
            dest_clause = (
                f" Top destination: {top_dest['name']} ({top_dest['pigs']:,} heads)."
                if top_dest
                else ""
            )
            avg_clause = f" Average trip: {avg_pigs} heads/permit." if avg_pigs else ""
            vol_title = f"{shipped_30:,} Heads Shipped (30d)"
            vol_insight = (
                f"Shipped {shipped_30:,} pigs in the last 30 days{ship_delta}.{avg_clause}{dest_clause}"
            )
            vol_action = (
                f"Download your {active} active QR permit(s) before dispatch."
                if active > 0
                else f"Paid PHP {fees_30:,.2f} in permit fees over the last 30 days."
            )
        else:
            pri_ship = (deltas.get("swine_shipped") or {}).get("prior", 0)
            vol_title = "0 Heads Shipped (30d)"
            vol_insight = (
                f"No released shipments in the last 30 days (last 30d: {pri_ship:,} heads)."
            )
            vol_action = (
                f"Pay {pending_pay} pending fee(s) to release your queued permit(s)."
                if pending_pay > 0
                else "No pending shipments in queue."
            )

        # 2. Status / clearance takeaway
        turn_clause = (
            f" Average approval time: {_fmt_hours(avg_hours)}."
            if avg_hours is not None
            else ""
        )
        if rejected_30 > 0:
            note = f" Latest remark: \"{remarks[0][:80]}\"." if remarks else ""
            st_title = f"{rejected_30} Hold(s) in Last 30 Days"
            st_insight = (
                f"{approved_30} of {decided_30} decided application(s) approved on the first try "
                f"({first_pass}%).{turn_clause}{note}"
            )
            st_action = "Fix the flagged requirement in your rejected application and resubmit."
        elif decided_30 > 0:
            st_title = f"{first_pass}% Approved First Try (30d)"
            st_insight = (
                f"{approved_30} of {decided_30} decided application(s) cleared with 0 rejections.{turn_clause}"
            )
            st_action = (
                f"Pay {pending_pay} pending fee(s) to release your QR code."
                if pending_pay > 0
                else f"{active} approved permit(s) are ready for transport."
            )
        else:
            st_title = f"{sub_30} Submission(s) in 30 Days"
            st_insight = (
                f"No completed approval decisions in the last 30 days.{turn_clause}"
            )
            st_action = (
                f"Pay {pending_pay} pending fee(s) to release your permit."
                if pending_pay > 0
                else "Submit a permit request when your next batch is ready."
            )

        # 3. Top destinations takeaway for Farmer
        if top_dest:
            td_title = f"Top Market: {top_dest['name']} ({top_dest['pigs']:,} Heads)"
            td_insight = (
                f"{top_dest['name']} received {top_dest['pigs']:,} of your shipped pigs in the last 30 days."
            )
            td_action = f"Check delivery hours with {top_dest['name']} before your next application."
        else:
            td_title = "No Destinations Yet (30d)"
            td_insight = "No released permits to rank destinations in the last 30 days."
            td_action = "Destination rankings update automatically once permits are released."

        trends = []
        if active > 0:
            trends.append(
                {
                    "text": f"{active} active permit(s) ready for transport.",
                    "severity": "positive",
                }
            )
        if pending_pay > 0:
            trends.append(
                {
                    "text": f"{pending_pay} application(s) awaiting payment.",
                    "severity": "warning",
                }
            )
        if rejected_30 > 0:
            trends.append(
                {
                    "text": f"{rejected_30} application(s) rejected/returned in the last 30 days.",
                    "severity": "critical",
                }
            )
        if not trends:
            trends.append(
                {
                    "text": f"{shipped_30:,} heads shipped across {sub_30} submission(s) in 30 days.",
                    "severity": "neutral",
                }
            )

        actions = [st_action]
        if pending_pay > 0 and vol_action != st_action:
            actions.append(vol_action)

        summary = (
            f"Last 30 days: {shipped_30:,} pigs shipped, {active} active permit(s), "
            f"and {pending_pay} pending payment(s)."
        )
        return {
            "summary": summary,
            "trends": trends,
            "actions": actions,
            "chart_insights": {
                "transport_volume": {
                    "category": "SHIPPING VOLUME",
                    "title": vol_title,
                    "insight": vol_insight,
                    "action": vol_action,
                },
                "status_distribution": {
                    "category": "APPLICATION STATUS",
                    "title": st_title,
                    "insight": st_insight,
                    "action": st_action,
                },
                "top_destinations": {
                    "category": "TOP DESTINATIONS",
                    "title": td_title,
                    "insight": td_insight,
                    "action": td_action,
                },
            },
        }

    @classmethod
    def _build_barangay(cls, metrics: dict) -> dict:
        b_name = metrics.get("barangay_name", "Barangay")
        kpis = metrics.get("kpis") or {}
        deltas = metrics.get("deltas") or {}
        facts = metrics.get("analysis_facts") or {}
        census = metrics.get("census") or {}
        cur = metrics.get("current_metrics") or {}

        has_obs = metrics.get("has_observations", census.get("has_observations", True))
        total_pigs = kpis.get("total_pigs", cur.get("total_registered_pigs"))
        breeder_share = kpis.get("breeder_share_pct")
        breeder_count = facts.get("breeder_count", 0)
        grow_out = facts.get("grow_out_count", 0)
        dom_stage = facts.get("dominant_stage")
        permits_30 = kpis.get(
            "permits_originating_30d", cur.get("permits_originating", 0)
        )
        shipped_30 = kpis.get("pigs_shipped_30d", 0)
        outflow_pct = kpis.get("outflow_to_stock_pct")
        raiser_count = census.get("raiser_count", 0)
        qoq_delta = deltas.get("total_pigs_qoq")
        qoq_str = _fmt_delta(qoq_delta, label="vs last quarter")

        if has_obs is False or total_pigs is None:
            return {
                "summary": f"No hog survey records for {b_name} in the latest quarter.",
                "trends": [
                    {
                        "text": f"0 hog survey records for {b_name} in the latest quarter.",
                        "severity": "warning",
                    }
                ],
                "actions": [f"Enter hog survey entries for {b_name} to record current quarter stock."],
                "chart_insights": {
                    "density_trend": {
                        "category": "MISSING SURVEY",
                        "title": f"No Quarter Data for {b_name}",
                        "insight": f"{b_name} has no recorded hog survey entries in the latest completed quarter ({permits_30} originating permits in last 30 days).",
                        "action": "Submit current-quarter raiser counts so stock and shipped pigs can be tracked.",
                    },
                    "survey_velocity": {
                        "category": "PIGS SHIPPED",
                        "title": f"{permits_30} Originating Permit(s) (30d)",
                        "insight": f"{shipped_30:,} pigs shipped out over {permits_30} permit(s) in the last 30 days, with no baseline quarter stock to compare against.",
                        "action": "Record a baseline hog survey before comparing herd growth or drops.",
                    },
                },
            }

        # 1. Stage breakdown takeaway
        if dom_stage and total_pigs > 0:
            st_title = f"{dom_stage['type']} Leads ({dom_stage['share_pct']}%)"
            st_insight = (
                f"{b_name} holds {total_pigs:,} pigs across {raiser_count} raiser(s){qoq_str}. "
                f"Breeding stock (Inahin + Barako): {breeder_count:,} ({breeder_share}%); "
                f"grow-out stock: {grow_out:,}."
            )
            st_action = (
                f"Breeding share is below 10% ({breeder_share}%); watch local piglet supply."
                if (breeder_share or 0) < 10
                else f"Breeding herd stands at {breeder_share}% ({breeder_count:,} heads) supporting local stock."
            )
        else:
            st_title = f"{total_pigs:,} Pigs Registered"
            st_insight = f"{b_name} recorded {total_pigs:,} pigs across {raiser_count} raiser(s){qoq_str}."
            st_action = "Check raiser counts in the next quarterly hog survey."

        # 2. Quarterly trend & outflow takeaway
        perm_delta = _fmt_delta(deltas.get("permits_originating"))
        outflow_clause = (
            f" ({outflow_pct}% of registered stock)." if outflow_pct is not None else "."
        )
        vel_title = f"{shipped_30:,} Heads Shipped Out (30d)"
        vel_insight = (
            f"{permits_30} originating permit(s){perm_delta} moved {shipped_30:,} heads from "
            f"{b_name} in the last 30 days{outflow_clause}"
        )
        if outflow_pct is not None and outflow_pct >= 50:
            vel_action = (
                f"30-day outflow ({outflow_pct}%) is high relative to census stock; update surveys for active raisers."
            )
        else:
            vel_action = (
                f"Outflow remains within registered stock ({outflow_pct}% used in 30 days)."
                if outflow_pct is not None
                else "Keep quarterly surveys updated as shipments increase."
            )

        # 3. Top raisers concentration takeaway for Barangay
        top_raiser = facts.get("top_raiser")
        top_raiser_pct = facts.get("top_raiser_share_pct")
        if top_raiser and top_raiser_pct is not None:
            tr_title = f"Top Raiser: {top_raiser['name']} ({top_raiser_pct}%)"
            tr_insight = (
                f"{top_raiser['name']} holds {top_raiser['count']:,} of {total_pigs:,} registered pigs "
                f"({top_raiser_pct}% of {b_name}'s census herd)."
            )
            tr_action = (
                f"Single-farm concentration exceeds 40% ({top_raiser_pct}%); schedule a farm health check with {top_raiser['name']}."
                if top_raiser_pct >= 40
                else f"Herd ownership is distributed across {raiser_count} raiser(s) in {b_name}."
            )
        else:
            tr_title = "No Raiser List Yet"
            tr_insight = f"No individual raiser counts recorded for {b_name} in the latest quarter."
            tr_action = "Include farmer names in surveys to see top raisers."

        trends = [
            {
                "text": f"{b_name} census: {total_pigs:,} pigs{qoq_str} ({breeder_share}% breeders).",
                "severity": "positive" if (qoq_delta or {}).get("direction") == "up" else "neutral",
            },
            {
                "text": f"30-day originating flow: {permits_30} permit(s), {shipped_30:,} heads"
                + (f" ({outflow_pct}% of stock)" if outflow_pct is not None else "")
                + ".",
                "severity": "warning" if (outflow_pct or 0) >= 50 else "positive",
            },
        ]
        summary = (
            f"{b_name} has {total_pigs:,} registered pigs{qoq_str} and {permits_30} originating "
            f"permit(s) ({shipped_30:,} heads) in the last 30 days."
        )
        return {
            "summary": summary,
            "trends": trends,
            "actions": [st_action, vel_action],
            "chart_insights": {
                "density_trend": {
                    "category": "PIG TYPES",
                    "title": st_title,
                    "insight": st_insight,
                    "action": st_action,
                },
                "survey_velocity": {
                    "category": "PIGS VS SHIPPED",
                    "title": vel_title,
                    "insight": vel_insight,
                    "action": vel_action,
                },
                "top_raisers": {
                    "category": "TOP RAISERS",
                    "title": tr_title,
                    "insight": tr_insight,
                    "action": tr_action,
                },
            },
        }

    @classmethod
    def _build_inspector(cls, metrics: dict) -> dict:
        kpis = metrics.get("kpis") or {}
        deltas = metrics.get("deltas") or {}
        facts = metrics.get("analysis_facts") or {}
        cur = metrics.get("current_metrics") or {}

        scans_14d = kpis.get("scans_14d", cur.get("my_total_scans", 0))
        scans_today = kpis.get("scans_today", cur.get("scans_today", 0))
        heads_14d = kpis.get("swine_heads_inspected_14d", 0)
        coverage = kpis.get("checkpoint_coverage_pct")
        active_road = kpis.get(
            "total_active_permits_in_system", cur.get("active_permits_on_road", 0)
        )
        peaks = facts.get("peak_hours", metrics.get("peak_transit_hours", []))
        peak_share = facts.get("peak_hour_share_pct", 0.0)
        top_dest = facts.get("top_destination")
        avg_pigs = facts.get("avg_pigs_per_scan")
        rel_14d = facts.get("released_permits_14d", 0)
        chk_14d = facts.get("checked_released_14d", 0)

        scan_delta = _fmt_delta(deltas.get("scans_14d"), label="vs last 14d")

        # 1. Activity trend takeaway
        if scans_14d > 0:
            cov_clause = (
                f" Permits checked: {coverage}% ({chk_14d}/{rel_14d} released permits checked)."
                if coverage is not None
                else ""
            )
            avg_clause = f" Avg load: {avg_pigs} heads/permit." if avg_pigs else ""
            act_title = f"{scans_14d} Scans, {heads_14d:,} Heads (14d)"
            act_insight = (
                f"Logged {scans_14d} scan(s){scan_delta} covering {heads_14d:,} swine heads.{avg_clause}{cov_clause}"
            )
            act_action = (
                f"{active_road} active permit(s) are currently on the road awaiting checkpoint verification."
                if active_road > 0
                else f"Logged {scans_today} scan(s) today; no unchecked active permits on road."
            )
        else:
            pri_scans = (deltas.get("scans_14d") or {}).get("prior", 0)
            act_title = "0 Scans Logged (14d)"
            act_insight = (
                f"No checkpoint scans recorded in the last 14 days (last 14d: {pri_scans}). "
                f"{active_road} active permit(s) currently on the road."
            )
            act_action = (
                f"Verify the {active_road} active permit(s) currently in transit."
                if active_road > 0
                else "No active livestock permits currently on the road."
            )

        # 2. Peak activity takeaway
        if peaks:
            peak_str = ", ".join(peaks)
            dest_clause = (
                f" Most scanned destination: {top_dest['name']} ({top_dest['scans']} scans)."
                if top_dest
                else ""
            )
            pk_title = f"Peak Window: {peaks[0]} ({peak_share}% in Top 3h)"
            pk_insight = (
                f"Top checkpoint hours are {peak_str}, accounting for {peak_share}% of your scans.{dest_clause}"
            )
            pk_action = f"Focus checkpoint checks during {peak_str} when traffic peaks."
        else:
            pk_title = "No Scan Hours Yet"
            pk_insight = "No scans yet to show busiest checkpoint hours."
            pk_action = "Scan QR codes at checkpoints to find the busiest shipping hours."

        # 3. Top inspected corridor takeaway for Inspector
        insp_corr = facts.get("top_corridor")
        if insp_corr:
            ic_title = f"Busiest Route: {insp_corr['corridor']}"
            ic_insight = (
                f"{insp_corr['corridor']} accounted for {insp_corr['count']:,} inspected swine heads "
                f"over the last 14 days."
            )
            ic_action = f"Keep checking permits along {insp_corr['corridor']}."
        else:
            ic_title = "No Inspected Routes (14d)"
            ic_insight = "No scanned permit routes recorded in the last 14 days."
            ic_action = "Scan permits at checkpoints to track active routes."

        trends = [
            {
                "text": f"14-day scans: {scans_14d}{scan_delta} ({heads_14d:,} heads inspected).",
                "severity": "positive" if scans_14d > 0 else "neutral",
            },
            {
                "text": f"{active_road} active permit(s) currently on the road.",
                "severity": "warning" if active_road > 0 and scans_today == 0 else "neutral",
            },
        ]
        summary = (
            f"Last 14 days: {scans_14d} scans ({heads_14d:,} heads inspected), "
            f"{active_road} active permit(s) currently on the road."
        )
        return {
            "summary": summary,
            "trends": trends,
            "actions": [act_action, pk_action],
            "chart_insights": {
                "activity_trend": {
                    "category": "CHECKPOINT SCANS",
                    "title": act_title,
                    "insight": act_insight,
                    "action": act_action,
                },
                "peak_activity": {
                    "category": "BUSIEST HOURS",
                    "title": pk_title,
                    "insight": pk_insight,
                    "action": pk_action,
                },
                "top_corridors": {
                    "category": "TOP ROUTES",
                    "title": ic_title,
                    "insight": ic_insight,
                    "action": ic_action,
                },
            },
        }


# Backward-compatible alias for existing imports and tests
FallbackInsightsBuilder = DeterministicTakeawayBuilder


class GeminiInsightsClient:
    """
    Deterministic-first insights client.
    Always computes exact fact-backed takeaways first; when GEMINI_API_KEY is
    configured, optionally polishes phrasing while preserving every number and
    entity without inventing generic advice.
    """

    @classmethod
    def get_api_url(cls) -> str:
        model = getattr(settings, "GEMINI_MODEL", "gemini-2.5-flash")
        return f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    @classmethod
    def generate_insight(cls, role: str, metrics: dict) -> dict:
        deterministic = DeterministicTakeawayBuilder.build(role, metrics)
        api_key = getattr(settings, "GEMINI_API_KEY", None)
        if not api_key:
            logger.info(
                "Gemini API key not configured; returning deterministic data-grounded insights."
            )
            return deterministic

        base_charts = deterministic.get("chart_insights") or {}
        if not base_charts:
            return deterministic

        system_instruction = (
            f"You are editing factual dashboard takeaways for a {role} user in Sariaya, Quezon.\n"
            "STRICT RULES:\n"
            "1. Only tighten and clarify the wording of the provided draft_insights.\n"
            "2. Preserve EVERY exact number, percentage, currency figure, barangay name, and destination name.\n"
            "3. NEVER add generic operational advice, filler tips, or unverified claims not present in draft_insights.\n"
            "4. Use plain, everyday words. Never use buzzwords, filler phrases, or em dashes (—).\n"
            "5. Keep the exact same JSON keys under chart_insights, each with category, title, insight, and action.\n"
            "6. Return raw JSON only (no markdown fences) with keys: summary, chart_insights."
        )

        prompt = json.dumps(
            {
                "role": role,
                "draft_summary": deterministic["summary"],
                "draft_insights": base_charts,
            },
            indent=2,
        )

        payload = {
            "system_instruction": {"parts": [{"text": system_instruction}]},
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.1,
                "maxOutputTokens": 1500,
                "responseMimeType": "application/json",
            },
        }

        url = f"{cls.get_api_url()}?key={api_key}"

        for attempt in range(2):
            try:
                res = requests.post(url, json=payload, timeout=15)
                if res.status_code == 200:
                    data = res.json()
                    candidates = data.get("candidates", [])
                    if not candidates:
                        raise ValueError("No candidates returned from Gemini API.")

                    text_content = candidates[0]["content"]["parts"][0]["text"].strip()
                    if text_content.startswith("```json"):
                        text_content = text_content[7:]
                    elif text_content.startswith("```"):
                        text_content = text_content[3:]
                    if text_content.endswith("```"):
                        text_content = text_content[:-3]

                    parsed = json.loads(text_content.strip())
                    polished_charts = parsed.get("chart_insights")
                    if isinstance(polished_charts, dict):
                        merged_charts = {}
                        for key, fallback_card in base_charts.items():
                            cand = polished_charts.get(key)
                            if (
                                isinstance(cand, dict)
                                and all(
                                    isinstance(cand.get(f), str) and cand.get(f).strip()
                                    for f in ("category", "title", "insight", "action")
                                )
                            ):
                                merged_charts[key] = {
                                    "category": cand["category"].strip(),
                                    "title": cand["title"].strip(),
                                    "insight": cand["insight"].strip(),
                                    "action": cand["action"].strip(),
                                }
                            else:
                                merged_charts[key] = fallback_card
                        return {
                            "summary": (parsed.get("summary") or "").strip()
                            or deterministic["summary"],
                            "chart_insights": merged_charts,
                            "trends": deterministic["trends"],
                            "actions": deterministic["actions"],
                        }
                elif res.status_code in (429, 503) and attempt == 0:
                    logger.warning(
                        "Gemini API returned status %s, retrying...", res.status_code
                    )
                    time.sleep(1)
                    continue
                else:
                    logger.warning(
                        "Gemini API returned status %s: %s", res.status_code, res.text
                    )
                    break
            except Exception as e:
                logger.error("Gemini API error (attempt %d): %s", attempt + 1, e)
                if attempt == 0:
                    time.sleep(1)
                    continue

        return deterministic


def get_scope_key(user, role: str) -> str:
    """Generates a stable scope key for cache resolution."""
    normalized_role = role.lower()
    if normalized_role == "farmer":
        return f"farmer_{user.id}"
    if normalized_role == "barangay":
        return f"barangay_{user.barangay_id or 'none'}"
    if normalized_role == "agri":
        return "municipal_agri"
    if normalized_role == "opv":
        return "provincial_opv"
    if normalized_role == "inspector":
        return f"inspector_{user.id}"
    return f"user_{user.id}"


_REQUIRED_CHART_KEYS = {
    "Agri": (
        "density_trend",
        "status_distribution",
        "submission_trend",
        "top_destination_municipalities",
        "revenue_trend",
    ),
}


def get_or_generate_insight(user, role: str, force_refresh: bool = False) -> CachedInsight:
    """
    Main entry point: resolves cached insight or computes fresh metrics
    and generates deterministic-first (optionally Gemini-polished) insights.
    """
    role_map = {
        "admin": "Agri",
        "farmer": "Farmer",
        "barangay": "Barangay",
        "agri": "Agri",
        "opv": "OPV",
        "inspector": "Inspector",
    }
    normalized_role = role_map.get(role.lower(), "Farmer")
    scope_key = get_scope_key(user, normalized_role)

    if not force_refresh:
        cached = CachedInsight.objects.filter(
            role=normalized_role,
            scope_key=scope_key,
            expires_at__gt=timezone.now(),
        ).first()
        if cached:
            required_keys = _REQUIRED_CHART_KEYS.get(normalized_role, ())
            cached_charts = (cached.raw_metrics_snapshot or {}).get("chart_insights") or {}
            if all(k in cached_charts for k in required_keys):
                return cached

    if normalized_role == "Agri":
        metrics = RoleMetricExtractor.extract_agri_metrics()
    elif normalized_role == "Farmer":
        metrics = RoleMetricExtractor.extract_farmer_metrics(user)
    elif normalized_role == "Barangay":
        metrics = RoleMetricExtractor.extract_barangay_metrics(user)
    elif normalized_role == "OPV":
        metrics = RoleMetricExtractor.extract_opv_metrics()
    elif normalized_role == "Inspector":
        metrics = RoleMetricExtractor.extract_inspector_metrics(user)
    else:
        metrics = RoleMetricExtractor.extract_farmer_metrics(user)

    insight_data = GeminiInsightsClient.generate_insight(normalized_role, metrics)

    snapshot_data = dict(metrics)
    snapshot_data["chart_insights"] = insight_data.get("chart_insights", {})

    now_ts = timezone.now()
    expires_at = now_ts + timedelta(hours=3)
    existing = list(
        CachedInsight.objects.filter(role=normalized_role, scope_key=scope_key).order_by(
            "-generated_at", "-pk"
        )
    )
    if existing:
        cached_obj = existing[0]
        cached_obj.user = user
        cached_obj.summary = insight_data.get("summary", "")
        cached_obj.trends = insight_data.get("trends", [])
        cached_obj.actions = insight_data.get("actions", [])
        cached_obj.raw_metrics_snapshot = snapshot_data
        cached_obj.generated_at = now_ts
        cached_obj.expires_at = expires_at
        cached_obj.save()
        if len(existing) > 1:
            CachedInsight.objects.filter(
                pk__in=[row.pk for row in existing[1:]]
            ).delete()
    else:
        cached_obj = CachedInsight.objects.create(
            role=normalized_role,
            scope_key=scope_key,
            user=user,
            summary=insight_data.get("summary", ""),
            trends=insight_data.get("trends", []),
            actions=insight_data.get("actions", []),
            raw_metrics_snapshot=snapshot_data,
            expires_at=expires_at,
        )
    return cached_obj
