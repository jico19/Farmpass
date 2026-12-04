from django.core.cache import cache
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from . import models
from .utils import generate_otp, normalize_phone_number
from apps.sms.services import send_sms

REQUIRED_FARMER_DOCUMENTS = (
    models.FarmerDocument.DocumentType.HANDLERS_LICENSE,
    models.FarmerDocument.DocumentType.TRANSPORT_CARRIER_REG,
)

KYC_INCOMPLETE_REMARKS = "Standing credentials are missing, expired, or not verified by MAO."


def _farmer_document_issues(doc, require_mao_verification=True):
    if doc is None:
        return ["Missing document"]

    issues = []
    if not doc.file:
        issues.append("Missing file")
    if require_mao_verification and not doc.is_verified:
        issues.append("Not verified by MAO")
    if not doc.expiration_date:
        issues.append("No expiration date")
    elif doc.expiration_date < timezone.now().date():
        issues.append("Expired")
    return issues


def get_farmer_document_issues(user, require_mao_verification=True):
    docs_by_type = {doc.document_type: doc for doc in user.farmer_documents.all()}
    return {
        document_type: _farmer_document_issues(
            docs_by_type.get(document_type),
            require_mao_verification=require_mao_verification,
        )
        for document_type in REQUIRED_FARMER_DOCUMENTS
    }


def get_farmer_kyc_state(user):
    stored_status = user.verification_status

    if user.role != "Farmer":
        return {
            "stored_status": stored_status,
            "effective_status": stored_status,
            "is_fully_verified": False,
            "can_create_application": False,
            "mismatch": False,
            "issues": {},
        }

    issues = get_farmer_document_issues(user)
    complete = not any(issues.values())

    if stored_status == models.User.VerificationStatus.VERIFIED and complete:
        effective_status = stored_status
    elif stored_status in (
        models.User.VerificationStatus.PENDING_REVIEW,
        models.User.VerificationStatus.REJECTED,
    ):
        effective_status = stored_status
    else:
        effective_status = models.User.VerificationStatus.UNVERIFIED

    is_fully_verified = effective_status == models.User.VerificationStatus.VERIFIED
    return {
        "stored_status": stored_status,
        "effective_status": effective_status,
        "is_fully_verified": is_fully_verified,
        "can_create_application": is_fully_verified,
        "mismatch": stored_status == models.User.VerificationStatus.VERIFIED and not is_fully_verified,
        "issues": issues,
    }

def verify_otp(phone_no, otp_input):
    if not phone_no or not otp_input:
        raise ValidationError("Phone number and OTP are required.")

    phone_no = normalize_phone_number(phone_no)

    try:
        otp_input = int(otp_input)
    except (ValueError, TypeError):
        raise ValidationError("OTP must be a numeric value.")

    cached_otp = cache.get(f"otp_{phone_no}")

    if not cached_otp:
        raise ValidationError("OTP has expired or hasn't been requested.")

    attempts = cache.get(f"otp_attempts_{phone_no}", 0)
    if attempts >= 5:
        cache.delete(f"otp_{phone_no}")
        cache.delete(f"otp_attempts_{phone_no}")
        raise ValidationError("Too many failed attempts. This OTP has been invalidated; please request a new one.")

    if int(cached_otp) != otp_input:
        cache.set(f"otp_attempts_{phone_no}", attempts + 1, timeout=300)
        raise ValidationError("Invalid verification code.")

    cache.delete(f"otp_{phone_no}")
    cache.delete(f"otp_attempts_{phone_no}")
    return True

def send_otp(phone_no):
    if not phone_no:
        raise ValidationError("No phone number provided.")

    normalized_phone = normalize_phone_number(phone_no)

    if len(phone_no) >= 9:
        core_phone = phone_no[-9:]
        if models.User.objects.filter(phone_no__contains=core_phone).exists():
            raise ValidationError("This mobile number is already registered to another account.")

    otp = generate_otp(normalized_phone)

    success = send_sms(
        phone_number=normalized_phone,
        message=f"[FarmPass | Sariaya MAO] Your verification code is {otp}. Valid for 5 minutes. Do not share this code."
    )

    if not success:
        raise ValidationError("SMS provider error. Please try again later.", code="sms_error")

    from apps.sms.models import SMSLog
    SMSLog.objects.create(
        phone_number=normalized_phone,
        message_type=SMSLog.Type.OTP,
        status_captured="OTP_SENT"
    )

    return normalized_phone

