from django.db.models import Case, CharField, Q, Value, When
from django.utils import timezone
from .models import AuditTrail


AUDIT_CATEGORY_LABELS = {
    "census": "Census & Geospatial",
    "overrides": "Reviews & Overrides",
    "admin": "User & System Admin",
    "rejections": "Rejections & Flags",
    "releases": "Permits & Releases",
    "submissions": "Submissions & Requests",
    "general": "General Event",
}


def get_audit_category_expr():
    """
    Single source of truth for categorizing AuditTrail rows.
    Specific domain tags and negative outcomes are matched before generic verbs
    so logs like '[HOG SURVEY ADDED] ... submitted successfully' or
    '[OCR DATA CORRECTION] ... issued for Application' are not hijacked.
    """
    return Case(
        When(
            Q(what_performed__icontains="[HOG SURVEY")
            | Q(what_performed__icontains="survey")
            | Q(what_performed__icontains="hog")
            | Q(what_performed__icontains="census")
            | Q(what_performed__icontains="barangay")
            | Q(what_performed__icontains="pig"),
            then=Value("census"),
        ),
        When(
            Q(what_performed__icontains="[OCR DATA CORRECTION]")
            | Q(what_performed__icontains="[DOCUMENT VERIFICATION]")
            | Q(what_performed__icontains="override")
            | Q(what_performed__icontains="manual")
            | Q(what_performed__icontains="ocr")
            | Q(what_performed__icontains="modified"),
            then=Value("overrides"),
        ),
        When(
            Q(what_performed__icontains="[MUNICIPAL CONFIG")
            | Q(what_performed__icontains="[SIGNATORY")
            | Q(what_performed__icontains="[DPA_DATA_PORTABILITY]")
            | Q(what_performed__icontains="licenses for kyc")
            | Q(what_performed__icontains="documents for farmer")
            | Q(what_performed__icontains="user")
            | Q(what_performed__icontains="account")
            | Q(what_performed__icontains="login")
            | Q(what_performed__icontains="password")
            | Q(what_performed__icontains="role"),
            then=Value("admin"),
        ),
        When(
            Q(what_performed__icontains="NOT_RELEASED")
            | Q(what_performed__icontains="EXPIRED")
            | Q(what_performed__icontains="[APPLICATION CANCELLED]")
            | Q(what_performed__icontains="returned for resubmission")
            | Q(what_performed__icontains="reject")
            | Q(what_performed__icontains="flag")
            | Q(what_performed__icontains="denied")
            | Q(what_performed__icontains="cancelled")
            | Q(what_performed__icontains="failed"),
            then=Value("rejections"),
        ),
        When(
            Q(what_performed__icontains="[PERMIT ISSUANCE]")
            | Q(what_performed__icontains="[MAO CERTIFICATE CONFIRMED]")
            | Q(what_performed__icontains="[PAYMENT")
            | Q(what_performed__icontains="OPV_VALIDATED")
            | Q(what_performed__icontains="Result: VERIFIED")
            | Q(what_performed__icontains="release")
            | Q(what_performed__icontains="approved")
            | Q(what_performed__icontains="issued")
            | Q(what_performed__icontains="confirmed"),
            then=Value("releases"),
        ),
        When(
            Q(what_performed__icontains="submit")
            | Q(what_performed__icontains="applied")
            | Q(what_performed__icontains="application")
            | Q(what_performed__icontains="requested"),
            then=Value("submissions"),
        ),
        default=Value("general"),
        output_field=CharField(),
    )


def get_client_ip(request):
    """Extracts client IP address supporting reverse proxies."""
    if not request:
        return None
    x_forwarded_for = request.META.get("HTTP_X_FORWARDED_FOR")
    if x_forwarded_for:
        return x_forwarded_for.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR")


def get_client_user_agent(request):
    """Extracts client user agent string."""
    if not request:
        return ""
    return request.META.get("HTTP_USER_AGENT", "")[:500]


def log_audit_event(request, action_type, what_performed, target_user=None, user=None):
    """
    Standardized audit trail logger satisfying NPC Circular 16-01 Section 25.
    Logs who, what, when, IP address, user agent, action type, and affected citizen.
    """
    actor = user or (request.user if request and request.user.is_authenticated else None)
    ip_addr = get_client_ip(request)
    u_agent = get_client_user_agent(request)

    return AuditTrail.objects.create(
        who_performed=actor,
        target_user=target_user,
        action_type=action_type,
        what_performed=what_performed,
        ip_address=ip_addr,
        user_agent=u_agent,
        when_performed=timezone.now(),
    )
