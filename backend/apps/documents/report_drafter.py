"""
Report Drafting Facade for FarmPass.

Delegates all four official report categories to the statistical analytics engine
in `report_analytics.py`. Produces structured statistical/operational report
payloads (never administrative memorandums or accomplishment letters).
"""

from apps.documents.report_analytics import (
    build_barangay_distribution_report as draft_barangay_distribution_report,
    build_inspector_audit_report as draft_inspector_report,
    build_permit_issuance_report as draft_permit_issuance_report,
    build_revenue_collection_report as draft_revenue_report,
    build_statistical_report as get_report_draft,
)

__all__ = [
    "draft_permit_issuance_report",
    "draft_barangay_distribution_report",
    "draft_inspector_report",
    "draft_revenue_report",
    "get_report_draft",
]
