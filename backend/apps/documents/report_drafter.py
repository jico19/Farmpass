"""
Report Drafting Engine for the Municipal Agriculture Office (MAO)
Synthesizes database metrics into authentic Philippine LGU Memorandum & Accomplishment Reports.
"""

from django.db.models import Count, Q, Sum
from django.utils import timezone
from apps.permits.models import IssuedPermit, OPVValidation, TransportOrigin
from apps.maps.models import Barangay
from apps.inspector.models import InspectorLogs
from apps.payment.models import PaymentHistory
from apps.permits.services.signatory import resolve_report_signatories


def _format_date_range(start_date, end_date):
    if start_date == end_date:
        return start_date.strftime("%B %d, %Y")
    return f"{start_date.strftime('%B %d, %Y')} to {end_date.strftime('%B %d, %Y')}"


def _officer_name(default, requesting_user):
    if requesting_user:
        return (requesting_user.get_full_name() or requesting_user.username).upper()
    return default


class ReportDraftBuilder:
    """Assembles the LGU memorandum envelope shared by every drafted report.

    Each drafter supplies the report-specific narrative, metrics, evidence
    table, and signatory title; the builder owns the transmittal, signatory,
    copy-furnished, and top-level framing keys so the remaining payload shape
    (consumed by document exporters) stays consistent across report types.
    """

    MEMO_FOR = "HON. MARCELO P. GAYETA, Municipal Mayor"

    def __init__(
        self,
        *,
        report_type,
        report_title,
        start_date,
        end_date,
        date_str,
        officer_name,
        memo_from_party,
        subject,
        legal_bases,
        executive_summary,
        biosecurity_findings,
        key_metrics,
        evidence_table_headers,
        evidence_table_rows,
        observations,
        recommendations,
        prepared_by_title,
        copy_furnished,
    ):
        signatories = resolve_report_signatories()
        self.payload = {
            "report_type": report_type,
            "report_title": report_title,
            "period_str": date_str,
            "start_date": str(start_date),
            "end_date": str(end_date),
            "transmittal": {
                "memo_for": self.MEMO_FOR,
                "memo_through": f"{signatories['approved_by_name']}, {signatories['approved_by_title']}",
                "memo_from": f"{officer_name}, {memo_from_party}",
                "subject": subject,
                "date": timezone.now().strftime("%B %d, %Y"),
                "legal_bases": legal_bases,
            },
            "executive_summary": executive_summary,
            "biosecurity_findings": biosecurity_findings,
            "key_metrics": key_metrics,
            "evidence_table_headers": evidence_table_headers,
            "evidence_table_rows": evidence_table_rows,
            "operational_observations": observations,
            "recommendations": recommendations,
            "signatories": {
                "prepared_by_name": officer_name,
                "prepared_by_title": prepared_by_title,
                **signatories,
            },
            "copy_furnished": copy_furnished,
        }

    def to_dict(self):
        return self.payload


def draft_permit_issuance_report(start_date, end_date, requesting_user=None):
    """
    Drafts an official LGU Memorandum Accomplishment Report for livestock permit issuance.
    """
    permits = IssuedPermit.objects.filter(date_issued__range=[start_date, end_date]).select_related("application__farmer")
    total_permits = permits.count()

    total_pigs = (
        TransportOrigin.objects.filter(application__issued_permit__in=permits)
        .aggregate(Sum("number_of_pigs"))["number_of_pigs__sum"]
        or 0
    )

    active_origins = (
        TransportOrigin.objects.filter(application__issued_permit__in=permits)
        .values("barangay")
        .distinct()
        .count()
    )

    top_origins = list(
        TransportOrigin.objects.filter(application__issued_permit__in=permits)
        .values("barangay__name")
        .annotate(
            permit_count=Count("application", distinct=True),
            pig_count=Sum("number_of_pigs"),
        )
        .order_by("-pig_count")[:5]
    )

    # Inter-municipal vs Intra-municipal classification
    # Origins within Sariaya; applications whose destination does NOT mention "Sariaya" are external shipments
    destinations = list(
        permits.values_list("application__destination", flat=True)
    )
    outside_sariaya_count = sum(
        1 for d in destinations if "sariaya" not in d.lower()
    )
    external_pct = round((outside_sariaya_count / total_permits * 100), 1) if total_permits > 0 else 0.0

    checked_count = permits.filter(application__is_checked=True).count()
    checked_pct = round((checked_count / total_permits * 100), 1) if total_permits > 0 else 0.0

    validations = (
        OPVValidation.objects.filter(
            application__issued_permit__in=permits,
            status=OPVValidation.Status.VALIDATED,
            validated_at__isnull=False,
        )
        .select_related("application")
    )
    turnaround_hours = [
        (v.validated_at - v.application.created_at).total_seconds() / 3600.0
        for v in validations
        if v.validated_at and v.application and v.application.created_at
    ]
    avg_turnaround_hours = (
        round(sum(turnaround_hours) / len(turnaround_hours), 1)
        if turnaround_hours
        else None
    )

    date_str = _format_date_range(start_date, end_date)
    officer_name = _officer_name("LIVESTOCK REGULATORY STAFF", requesting_user)

    top_brgy_narrative = ""
    if top_origins:
        top_name = top_origins[0]["barangay__name"]
        top_count = top_origins[0]["pig_count"]
        top_pct = round((top_count / total_pigs * 100), 1) if total_pigs > 0 else 0.0
        top_brgy_narrative = f"Barangay {top_name} registered the highest livestock transport volume with {top_count:,} heads ({top_pct}% of total shipments). "

    executive_summary = (
        f"For the period of {date_str}, the Office of the Municipal Agriculturist processed and granted a total "
        f"of {total_permits:,} Livestock Transport Permits, authorizing the regulated conveyance of {total_pigs:,} "
        f"head of swine across {active_origins} active origin barangays within the Municipality of Sariaya. "
        f"{top_brgy_narrative}"
        f"All issued permits recorded in FarmPass completed pre-transport veterinary validation prior to release."
    )

    biosecurity_findings = (
        f"Inter-municipal commercial shipments destined for outside jurisdictions comprised {external_pct}% of total "
        f"movements ({outside_sariaya_count:,} permits), while the remaining shipments represented intra-municipal "
        f"replenishment and local meat establishment supplies. "
        f"Of the {total_permits:,} permits issued during this window, {checked_count:,} ({checked_pct}%) have been "
        f"verified at roadside inspection checkpoints."
    )

    turnaround_observation = (
        f"Average veterinary validation turnaround for issued permits was {avg_turnaround_hours} hours from farmer submission."
        if avg_turnaround_hours is not None
        else "No veterinary validation timestamps were recorded for permits issued in this period."
    )
    observations = [
        f"Processed {total_permits:,} transport permits with an average volume of {round(total_pigs / total_permits, 1) if total_permits > 0 else 0} pigs per shipment.",
        f"Recorded shipments originating from {active_origins} barangays, with {outside_sariaya_count:,} inter-municipal permits ({external_pct}%).",
        f"Checkpoint inspectors verified {checked_count:,} of {total_permits:,} issued permits ({checked_pct}%).",
        turnaround_observation,
    ]

    recommendations = [
        "Sustain joint mobile checkpoint inspections along Maharlika Highway and boundary corridors during peak nighttime transit hours (10:00 PM to 4:00 AM).",
        "Coordinate with Barangay Janagdong 1, Castañas, and top source councils for updated quarterly hog inventory surveys.",
        "Continue coordination with the Office of the Provincial Veterinarian (OPV) for synchronized inter-provincial shipping clearances.",
    ]

    evidence_rows = []
    for o in top_origins:
        b_name = o["barangay__name"]
        p_cnt = o["permit_count"]
        h_cnt = o["pig_count"]
        share = f"{round((h_cnt / total_pigs * 100), 1)}%" if total_pigs > 0 else "0.0%"
        evidence_rows.append({
            "col1": b_name.upper(),
            "col2": f"{p_cnt:,} permits",
            "col3": f"{h_cnt:,} heads",
            "col4": share,
        })
    if not evidence_rows:
        evidence_rows.append({
            "col1": "NO SHIPMENTS RECORDED",
            "col2": "0 permits",
            "col3": "0 heads",
            "col4": "0.0%",
        })

    return ReportDraftBuilder(
        report_type="permit_issuance",
        report_title="LIVESTOCK PERMIT ISSUANCE ACCOMPLISHMENT REPORT",
        start_date=start_date,
        end_date=end_date,
        date_str=date_str,
        officer_name=officer_name,
        memo_from_party="Livestock Regulatory Section",
        subject=f"ACCOMPLISHMENT REPORT ON LIVESTOCK TRANSPORT PERMIT ISSUANCES ({date_str.upper()})",
        legal_bases=(
            "1. Department of Agriculture Administrative Order No. 06, Series of 2021 (National ASF Zoning and Movement Plan)\n"
            "2. Municipal Ordinance No. 2020-04 (Livestock Biosecurity and Transport Regulatory Measures)\n"
            "3. Republic Act No. 8485 as amended by RA 10631 (Animal Welfare Act of the Philippines)"
        ),
        executive_summary=executive_summary,
        biosecurity_findings=biosecurity_findings,
        key_metrics=[
            {"label": "TOTAL LIVESTOCK PERMITS ISSUED", "value": f"{total_permits:,} permits"},
            {"label": "TOTAL SWINE HEAD COUNT TRANSPORTED", "value": f"{total_pigs:,} heads"},
            {"label": "ACTIVE ORIGIN BARANGAYS", "value": f"{active_origins:,} barangays"},
            {"label": "INTER-MUNICIPAL SHIPMENT SHARE", "value": f"{external_pct}% ({outside_sariaya_count:,} permits)"},
        ],
        evidence_table_headers=["ORIGIN BARANGAY", "PERMITS ISSUED", "SWINE VOLUME", "VOLUME SHARE"],
        evidence_table_rows=evidence_rows,
        observations=observations,
        recommendations=recommendations,
        prepared_by_title="Livestock Regulatory Staff / Agri Officer",
        copy_furnished=[
            "Office of the Municipal Mayor",
            "Office of the Provincial Veterinarian (OPV - Quezon)",
            "Sangguniang Bayan Committee on Agriculture",
            "Records & Regulatory Archives",
        ],
    ).to_dict()


def draft_barangay_distribution_report(start_date, end_date, requesting_user=None):
    """
    Drafts an official LGU Spatial Volume Distribution & Biosecurity Zoning Report.
    """
    date_str = _format_date_range(start_date, end_date)
    officer_name = _officer_name("LIVESTOCK REGULATORY STAFF", requesting_user)

    origin_stats = list(
        TransportOrigin.objects.filter(
            application__created_at__date__range=[start_date, end_date]
        )
        .values("barangay__name")
        .annotate(
            total_pigs=Sum("number_of_pigs"),
            total_applications=Count("application", distinct=True),
        )
        .order_by("-total_pigs")
    )

    total_pigs = sum(s["total_pigs"] or 0 for s in origin_stats)
    total_apps = sum(s["total_applications"] or 0 for s in origin_stats)
    total_active_brgys = len(origin_stats)
    total_barangays = Barangay.objects.count()

    top_3 = origin_stats[:3]
    top_3_str = ", ".join(f"{b['barangay__name']} ({b['total_pigs']:,} heads)" for b in top_3) if top_3 else "None"

    top_3_pct = round((sum(b["total_pigs"] or 0 for b in top_3) / total_pigs * 100), 1) if total_pigs > 0 else 0.0

    executive_summary = (
        f"This report details the geographical livestock movement distribution across the {total_barangays} barangays of Sariaya "
        f"for the period of {date_str}. A cumulative total of {total_pigs:,} heads were logged across "
        f"{total_apps:,} permit applications originating from {total_active_brgys} active farming barangays. "
        f"Leading source communities during this cycle include: {top_3_str}."
    )

    biosecurity_findings = (
        f"Spatial tracking reveals that {top_3_pct}% of all recorded livestock volume was concentrated within the "
        f"top 3 producer barangays. High-volume origin hubs should be prioritized for routine disinfection, "
        f"hog survey updates, and veterinary health screening prior to transit clearance."
    )

    observations = [
        f"Recorded livestock transport activity across {total_active_brgys} out of {total_barangays} barangays in Sariaya.",
        f"Top 3 origin barangays accounted for {top_3_pct}% of total declared swine volume ({total_pigs:,} heads).",
        f"Logged {total_apps:,} origin-linked permit applications during the reporting period.",
    ]

    recommendations = [
        "Direct veterinary field personnel to conduct routine biosecurity audits in high-density source barangays.",
        "Strengthen coordination with Barangay Agricultural Officers to capture new backyard raisers into the Hog Survey.",
        "Schedule bi-monthly disinfections of public livestock staging grounds.",
    ]

    evidence_rows = []
    for stat in origin_stats:
        b_name = stat["barangay__name"] or "Unknown"
        t_pigs = stat["total_pigs"] or 0
        t_apps = stat["total_applications"] or 0
        share = f"{round((t_pigs / total_pigs * 100), 1)}%" if total_pigs > 0 else "0.0%"
        evidence_rows.append({
            "col1": b_name.upper(),
            "col2": f"{t_apps:,} applications",
            "col3": f"{t_pigs:,} heads",
            "col4": share,
        })
    if not evidence_rows:
        evidence_rows.append({
            "col1": "NO ACTIVITY RECORDED",
            "col2": "0 applications",
            "col3": "0 heads",
            "col4": "0.0%",
        })

    return ReportDraftBuilder(
        report_type="barangay_distribution",
        report_title="BARANGAY LIVESTOCK VOLUME DISTRIBUTION REPORT",
        start_date=start_date,
        end_date=end_date,
        date_str=date_str,
        officer_name=officer_name,
        memo_from_party="Spatial & Livestock Division",
        subject=f"SPATIAL LIVESTOCK VOLUME DISTRIBUTION AND ORIGIN AUDIT ({date_str.upper()})",
        legal_bases=(
            "1. Municipal Ordinance No. 2020-04 (Livestock Transport Regulatory Measures)\n"
            "2. DA Administrative Order No. 06, Series of 2021 (National ASF Zoning Guidelines)"
        ),
        executive_summary=executive_summary,
        biosecurity_findings=biosecurity_findings,
        key_metrics=[
            {"label": "TOTAL LIVESTOCK VOLUME", "value": f"{total_pigs:,} heads"},
            {"label": "TOTAL APPLICATIONS", "value": f"{total_apps:,} applications"},
            {"label": "ACTIVE PRODUCER BARANGAYS", "value": f"{total_active_brgys} of {total_barangays} barangays"},
            {"label": "TOP PRODUCER CONCENTRATION", "value": f"{round((sum(b['total_pigs'] or 0 for b in top_3) / total_pigs * 100), 1) if total_pigs > 0 else 0}%"},
        ],
        evidence_table_headers=["BARANGAY", "APPLICATIONS", "SWINE TRANSPORTED", "VOLUME SHARE"],
        evidence_table_rows=evidence_rows,
        observations=observations,
        recommendations=recommendations,
        prepared_by_title="Livestock Spatial Analyst / Agri Officer",
        copy_furnished=[
            "Office of the Municipal Mayor",
            "Office of the Provincial Veterinarian (OPV)",
            "Sangguniang Bayan Committee on Agriculture",
            "File Copy",
        ],
    ).to_dict()


def draft_inspector_report(start_date, end_date, requesting_user=None):
    """
    Drafts an official Field Inspection and Checkpoint Enforcement Audit Report.
    """
    date_str = _format_date_range(start_date, end_date)
    officer_name = _officer_name("FIELD SERVICE OFFICER", requesting_user)

    logs = InspectorLogs.objects.filter(scanned_at__date__range=[start_date, end_date])
    total_verifications = logs.count()
    active_inspectors = logs.values("inspector").distinct().count()
    total_permits_checked = logs.values("application").distinct().count()

    inspector_counts = list(
        logs.values(
            "inspector__username",
            "inspector__first_name",
            "inspector__last_name",
        )
        .annotate(count=Count("id"))
        .order_by("-count")
    )

    total_pigs_verified = (
        TransportOrigin.objects.filter(
            application_id__in=logs.values("application_id").distinct()
        ).aggregate(Sum("number_of_pigs"))["number_of_pigs__sum"]
        or 0
    )

    executive_summary = (
        f"This enforcement audit synthesizes field verification activities conducted across municipal livestock "
        f"checkpoints for the period of {date_str}. A total of {total_verifications:,} physical scanner inspections "
        f"were logged by {active_inspectors} active checkpoint enforcement officers, validating {total_permits_checked:,} "
        f"unique digital transport permits covering {total_pigs_verified:,} declared swine heads."
    )

    biosecurity_findings = (
        f"Inspection logs record {total_verifications:,} digital QR verifications along municipal transport corridors "
        f"during the reporting window. Each logged scan ties checkpoint verification timestamps to the underlying "
        f"permit manifest for traceability."
    )

    avg_scans_per_officer = round(total_verifications / active_inspectors, 1) if active_inspectors > 0 else 0.0
    observations = [
        f"Logged {total_verifications:,} digital checkpoint verifications across {total_permits_checked:,} unique permits.",
        f"Mobilized {active_inspectors} field enforcement inspectors (average {avg_scans_per_officer} scans per active officer).",
        f"Verified transport manifests covering a combined {total_pigs_verified:,} declared swine heads.",
    ]

    recommendations = [
        "Deploy auxiliary battery banks and dedicated SIM backups to ensure continuous checkpoint scanner connectivity.",
        "Conduct refresher training on rapid mobile QR verification and document cross-checking for field inspectors.",
        "Coordinate with the Philippine National Police (PNP) for joint evening boundary visibility checkpoints.",
    ]

    evidence_rows = []
    for c in inspector_counts:
        first = c.get("inspector__first_name") or ""
        last = c.get("inspector__last_name") or ""
        username = c.get("inspector__username") or "FORMER INSPECTOR"
        full = f"{first} {last}".strip() or username
        share = f"{round((c['count'] / total_verifications * 100), 1)}%" if total_verifications > 0 else "0.0%"
        evidence_rows.append({
            "col1": full.upper(),
            "col2": username.upper(),
            "col3": f"{c['count']:,} verifications",
            "col4": share,
        })
    if not evidence_rows:
        evidence_rows.append({
            "col1": "NO ENFORCEMENT ACTIVITY",
            "col2": "N/A",
            "col3": "0 verifications",
            "col4": "0.0%",
        })

    return ReportDraftBuilder(
        report_type="inspector_logs",
        report_title="CHECKPOINT INSPECTION & ENFORCEMENT AUDIT REPORT",
        start_date=start_date,
        end_date=end_date,
        date_str=date_str,
        officer_name=officer_name,
        memo_from_party="Checkpoint Enforcement Division",
        subject=f"AUDIT REPORT ON CHECKPOINT ENFORCEMENT & LIVESTOCK VERIFICATIONS ({date_str.upper()})",
        legal_bases=(
            "1. Republic Act No. 8485 (Animal Welfare Act)\n"
            "2. Municipal Ordinance No. 2020-04 (Mandatory Livestock Transport Checkpoint Verifications)"
        ),
        executive_summary=executive_summary,
        biosecurity_findings=biosecurity_findings,
        key_metrics=[
            {"label": "TOTAL CHECKPOINT SCANS", "value": f"{total_verifications:,} scans"},
            {"label": "ACTIVE ENFORCEMENT OFFICERS", "value": f"{active_inspectors} officers"},
            {"label": "UNIQUE PERMITS AUDITED", "value": f"{total_permits_checked:,} permits"},
            {"label": "SWINE HEADS VERIFIED", "value": f"{total_pigs_verified:,} heads"},
        ],
        evidence_table_headers=["OFFICER NAME", "USERNAME", "SCANS LOGGED", "ACTIVITY SHARE"],
        evidence_table_rows=evidence_rows,
        observations=observations,
        recommendations=recommendations,
        prepared_by_title="Livestock Enforcement Officer",
        copy_furnished=[
            "Office of the Municipal Mayor",
            "Chief of Police, Sariaya Municipal Police Station",
            "Office of the Provincial Veterinarian (OPV)",
            "Archives",
        ],
    ).to_dict()


def draft_revenue_report(start_date, end_date, requesting_user=None):
    """
    Drafts an official Municipal Regulatory Fee and Revenue Collection Report.
    """
    date_str = _format_date_range(start_date, end_date)
    officer_name = _officer_name("REVENUE & ADMINISTRATIVE OFFICER", requesting_user)

    # Query completed payments using canonical confirmed_at (falling back to created_at)
    payments = PaymentHistory.objects.filter(
        status__in=[PaymentHistory.Status.SUCCESS, PaymentHistory.Status.CONFIRMED]
    ).filter(
        Q(confirmed_at__date__range=[start_date, end_date])
        | Q(confirmed_at__isnull=True, created_at__date__range=[start_date, end_date])
    )

    total_revenue = payments.aggregate(Sum("amount"))["amount__sum"] or 0
    total_transactions = payments.count()

    digital_methods = [
        PaymentHistory.Method.ONLINE,
        PaymentHistory.Method.QRPH,
        PaymentHistory.Method.GCASH,
        PaymentHistory.Method.CARD,
        PaymentHistory.Method.PAYMAYA,
    ]
    digital_count = payments.filter(method__in=digital_methods).count()
    digital_share_pct = round((digital_count / total_transactions * 100), 1) if total_transactions > 0 else 0.0
    non_cleared_count = PaymentHistory.objects.filter(
        created_at__date__range=[start_date, end_date],
        status__in=[PaymentHistory.Status.PENDING, PaymentHistory.Status.FAILED],
    ).count()

    method_breakdown = list(
        payments.values("method")
        .annotate(total=Sum("amount"), count=Count("id"))
        .order_by("-total")
    )

    executive_summary = (
        f"This financial accomplishment report details regulatory fee collections for livestock transport permits "
        f"cleared during the period of {date_str}. A total of PHP {total_revenue:,.2f} was collected across "
        f"{total_transactions:,} cleared payment transactions, remitted to the Municipal Treasury "
        f"under the Livestock Biosecurity & Regulatory Trust Account."
    )

    biosecurity_findings = (
        f"Permit fee assessments recorded in FarmPass follow the schedule of rates under the Municipal Revenue Code. "
        f"Digital payment channels accounted for {digital_share_pct}% of cleared transactions ({digital_count:,} of "
        f"{total_transactions:,}), while {non_cleared_count:,} payment records created in this period remain pending or failed."
    )

    observations = [
        f"Collected total gross regulatory revenue of PHP {total_revenue:,.2f} across {total_transactions:,} cleared transactions.",
        f"Digital payment channels represented {digital_share_pct}% ({digital_count:,} transactions) of cleared volume.",
        f"Recorded {non_cleared_count:,} pending or failed payment attempts created during the reporting period.",
    ]

    recommendations = [
        "Continue promoting QR Ph and instant digital settlement for transport applicants to minimize queueing at municipal cashier counters.",
        "Submit monthly reconciliation summaries to the Municipal Treasurer's Office (MTO) and Commission on Audit (COA).",
    ]

    evidence_rows = []
    for m in method_breakdown:
        method_name = m.get("method") or "Cash / Direct"
        amt = m.get("total") or 0
        cnt = m.get("count") or 0
        share = f"{round((amt / total_revenue * 100), 1)}%" if total_revenue > 0 else "0.0%"
        evidence_rows.append({
            "col1": method_name.upper(),
            "col2": f"{cnt:,} transactions",
            "col3": f"PHP {amt:,.2f}",
            "col4": share,
        })
    if not evidence_rows:
        evidence_rows.append({
            "col1": "NO PAYMENTS RECORDED",
            "col2": "0 transactions",
            "col3": "PHP 0.00",
            "col4": "0.0%",
        })

    return ReportDraftBuilder(
        report_type="revenue_collection",
        report_title="REGULATORY FEES & REVENUE COLLECTION REPORT",
        start_date=start_date,
        end_date=end_date,
        date_str=date_str,
        officer_name=officer_name,
        memo_from_party="Revenue Collection Section",
        subject=f"ACCOMPLISHMENT REPORT ON LIVESTOCK REGULATORY REVENUE COLLECTIONS ({date_str.upper()})",
        legal_bases=(
            "1. Municipal Revenue Code of Sariaya (Schedule of Regulatory & Inspection Fees)\n"
            "2. Republic Act No. 7160 (Local Government Code of 1991)"
        ),
        executive_summary=executive_summary,
        biosecurity_findings=biosecurity_findings,
        key_metrics=[
            {"label": "TOTAL REVENUE COLLECTED", "value": f"PHP {total_revenue:,.2f}"},
            {"label": "TOTAL PAID TRANSACTIONS", "value": f"{total_transactions:,} transactions"},
            {"label": "AVERAGE REVENUE PER PERMIT", "value": f"PHP {round(total_revenue / total_transactions, 2) if total_transactions > 0 else 0:,.2f}"},
            {"label": "DIGITAL CHANNEL SHARE", "value": f"{digital_share_pct}%"},
        ],
        evidence_table_headers=["PAYMENT METHOD", "TRANSACTIONS", "COLLECTED AMOUNT", "REVENUE SHARE"],
        evidence_table_rows=evidence_rows,
        observations=observations,
        recommendations=recommendations,
        prepared_by_title="Revenue Collection Officer / Agri Staff",
        copy_furnished=[
            "Office of the Municipal Mayor",
            "Office of the Municipal Treasurer (MTO)",
            "Commission on Audit (COA - Resident Auditor)",
            "Archives",
        ],
    ).to_dict()


def get_report_draft(report_type, start_date, end_date, requesting_user=None):
    """
    Dispatcher function to fetch auto-drafted content based on report_type.
    """
    drafters = {
        "permit_issuance": draft_permit_issuance_report,
        "barangay_distribution": draft_barangay_distribution_report,
        "inspector_logs": draft_inspector_report,
        "revenue_collection": draft_revenue_report,
    }
    drafter = drafters.get(report_type)
    if not drafter:
        raise ValueError(f"Unknown report type: {report_type}")
    return drafter(start_date, end_date, requesting_user)
