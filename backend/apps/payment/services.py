import base64
import io
import logging
import uuid

import qrcode
from django.conf import settings
from apps.permits import models as permits
from . import models, xendit
from rest_framework.exceptions import ValidationError, PermissionDenied
from apps.api.utils import parse_date_range_strings
from django.shortcuts import get_object_or_404
from django.db import transaction
from django.utils import timezone
from datetime import timedelta
from apps.permits.services.numbers import get_aic_number
from apps.documents.services import generate_permit_pdf, generate_aic_pdf, generate_mao_certificate_pdf, generate_collection_report_pdf
from apps.api.models import AuditTrail, Notification, User

logger = logging.getLogger(__name__)


def _notify_agri_online_payment(application, issued_permit):
    """Notify Agri/MAO staff in the Payments section when an online payment clears."""
    agri_users = User.objects.filter(role="Agri")
    notifs = [
        Notification(
            recipient=staff,
            type=Notification.Type.SUCCESS,
            section=Notification.Section.PAYMENTS,
            title="Online Payment Received",
            message=(
                f"Online payment of PHP {int(issued_permit.permit_fee)} confirmed for "
                f"Permit #{issued_permit.permit_number} (App #{application.application_id})."
            ),
        )
        for staff in agri_users
    ]
    if notifs:
        Notification.objects.bulk_create(notifs)

def _release_permit_and_queue_pdfs(application, *, queue_mao=True):
    """Advance application to RELEASED status; queue PDF tasks after commit."""
    from apps.permits.services import handle_application_status_change
    # Re-read under lock: legacy callbacks must preserve payment without releasing.
    with transaction.atomic():
        issued_permit = permits.IssuedPermit.objects.select_for_update().get(application_id=application.pk)
        application = permits.PermitApplication.objects.select_for_update().get(pk=application.pk)
        if application.status == application.Status.RELEASED:
            return False
        if not application.mao_confirmed_at or not application.mao_confirmed_by_id or not application.mao_confirmation_reference:
            return False
        if application.mao_certificate_pdf and not issued_permit.mao_certificate_pdf:
            issued_permit.mao_certificate_pdf = application.mao_certificate_pdf.name
            if not issued_permit.mao_certificate_number and application.mao_certificate_number:
                issued_permit.mao_certificate_number = application.mao_certificate_number
                issued_permit.save(update_fields=["mao_certificate_pdf", "mao_certificate_number"])
            else:
                issued_permit.save(update_fields=["mao_certificate_pdf"])
        handle_application_status_change(application, permits.PermitApplication.Status.RELEASED)
    p_app_pk = application.pk
    has_mao_pdf = bool(application.mao_certificate_pdf or issued_permit.mao_certificate_pdf)
    transaction.on_commit(lambda f=generate_permit_pdf, k=p_app_pk: f.enqueue(permit_application_id=k))
    transaction.on_commit(lambda f=generate_aic_pdf, k=p_app_pk: f.enqueue(permit_application_id=k))
    if queue_mao and not has_mao_pdf:
        transaction.on_commit(lambda f=generate_mao_certificate_pdf, k=p_app_pk: f.enqueue(permit_application_id=k))
    return True


def ensure_aic_number(issued_permit):
    """Assign a unique AIC number if none is set yet. Caller persists."""
    if not issued_permit.aic_number:
        issued_permit.aic_number = get_aic_number(issued_permit)
    return issued_permit.aic_number


def ensure_mao_cert_number(issued_permit):
    """Assign a unique MAO Cert number if none is set yet. Caller persists."""
    if not issued_permit.mao_certificate_number:
        app = permits.PermitApplication.objects.get(pk=issued_permit.application_id)
        if app.mao_confirmed_at and app.mao_confirmed_by_id:
            issued_permit.mao_certificate_number = app.mao_certificate_number
    return issued_permit.mao_certificate_number


def _error_text(detail):
    if isinstance(detail, (list, tuple)):
        return " ".join(str(item) for item in detail)
    return str(detail)


def create_checkout_session(application_pk: int):
    application = get_object_or_404(permits.PermitApplication, pk=application_pk)
    from apps.permits.services.mao import require_mao_confirmation
    require_mao_confirmation(application)
    issued_permit_instance = get_object_or_404(permits.IssuedPermit, application=application)
    fee_pesos = int(issued_permit_instance.permit_fee)

    if issued_permit_instance.is_paid:
        if application.status == permits.PermitApplication.Status.PAYMENT_PENDING:
            with transaction.atomic():
                ensure_aic_number(issued_permit_instance)
                ensure_mao_cert_number(issued_permit_instance)
                issued_permit_instance.save()
                _release_permit_and_queue_pdfs(application)
            raise ValidationError('This permit has already been paid and is now released. Please refresh the page.')
        raise ValidationError('Already paid.')

    if issued_permit_instance.payment_deadline and timezone.now() > issued_permit_instance.payment_deadline:
        raise ValidationError("Payment deadline has expired.")

    farmer = application.farmer

    previous = models.PaymentHistory.objects.filter(
        issued_permit=issued_permit_instance
    ).first()
    if previous and previous.gateway_session_id.startswith("ps-"):
        try:
            xendit.cancel_session(previous.gateway_session_id)
        except ValidationError as exc:
            logger.warning(
                "Could not cancel previous Xendit session %s: %s",
                previous.gateway_session_id, exc.detail,
            )

    payload = {
        "reference_id": f"fp-{application.pk}-{uuid.uuid4().hex[:12]}",
        "session_type": "PAY",
        "mode": "PAYMENT_LINK",
        "currency": "PHP",
        "amount": fee_pesos,
        "country": "PH",
        "locale": "en",
        "description": f"Livestock Transport Permit — {issued_permit_instance.permit_number}",
        "allowed_payment_channels": ["GCASH", "PAYMAYA", "CARDS", "QRPH"],
        "metadata": {
            "permit_id": str(issued_permit_instance.pk),
            "permit_number": issued_permit_instance.permit_number,
            "farmer_id": str(farmer.pk),
        },
    }
    if issued_permit_instance.payment_deadline:
        payload["expires_at"] = issued_permit_instance.payment_deadline.isoformat()
    if settings.FRONTEND_URL.startswith("https://"):
        payload["success_return_url"] = (
            f"{settings.FRONTEND_URL}/farmer/payment/success/{application.pk}"
        )
        payload["cancel_return_url"] = (
            f"{settings.FRONTEND_URL}/farmer/payment/cancel?application_id={application.pk}"
        )

    data = xendit.create_session(payload)

    models.PaymentHistory.objects.update_or_create(
        issued_permit=issued_permit_instance,
        defaults={
            'status': models.PaymentHistory.Status.PENDING,
            'method': 'ONLINE',
            'amount': fee_pesos,
            'gateway_session_id': data["payment_session_id"],
            'gateway_request_id': "",
            'expires_at': issued_permit_instance.payment_deadline,
        }
    )

    return {
        "checkout_url": data["payment_link_url"],
    }

def create_qrph_payment(application_pk: int):
    application = get_object_or_404(permits.PermitApplication, pk=application_pk)
    from apps.permits.services.mao import require_mao_confirmation
    require_mao_confirmation(application)
    issued_permit_instance = get_object_or_404(permits.IssuedPermit, application=application)
    fee_pesos = int(issued_permit_instance.permit_fee)

    if issued_permit_instance.is_paid:
        if application.status == permits.PermitApplication.Status.PAYMENT_PENDING:
            with transaction.atomic():
                ensure_aic_number(issued_permit_instance)
                ensure_mao_cert_number(issued_permit_instance)
                issued_permit_instance.save()
                _release_permit_and_queue_pdfs(application)
            raise ValidationError('This permit has already been paid and is now released. Please refresh the page.')
        raise ValidationError('Already paid.')

    if issued_permit_instance.payment_deadline and timezone.now() > issued_permit_instance.payment_deadline:
        raise ValidationError("Payment deadline has expired.")

    previous = models.PaymentHistory.objects.filter(
        issued_permit=issued_permit_instance
    ).first()
    if previous and previous.gateway_session_id.startswith("ps-"):
        try:
            xendit.cancel_session(previous.gateway_session_id)
        except ValidationError as exc:
            logger.warning(
                "Could not cancel previous Xendit session %s: %s",
                previous.gateway_session_id, exc.detail,
            )

    payload = {
        "reference_id": f"fp-{application.pk}-qrph-{uuid.uuid4().hex[:8]}",
        "type": "PAY",
        "country": "PH",
        "currency": "PHP",
        "request_amount": fee_pesos,
        "capture_method": "AUTOMATIC",
        "channel_code": "QRPH",
        "description": f"FarmPass QRPH Permit #{issued_permit_instance.permit_number}",
        "metadata": {
            "permit_id": str(issued_permit_instance.pk),
            "permit_number": issued_permit_instance.permit_number,
            "farmer_id": str(application.farmer_id),
        },
    }

    data = xendit.create_qrph_request(payload)
    qr_string = next(
        (
            action["value"]
            for action in data.get("actions", [])
            if action.get("descriptor") == "QR_STRING"
        ),
        None,
    )
    if not qr_string:
        raise ValidationError("Payment provider did not return a QR code. Please try again.")

    buffer = io.BytesIO()
    qr = qrcode.QRCode(border=2, box_size=8)
    qr.add_data(qr_string)
    qr.make(fit=True)
    qr.make_image(fill_color="black", back_color="white").save(buffer, format="PNG")
    qr_image_url = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()

    expiry_time = timezone.now() + timedelta(seconds=settings.QRPH_EXPIRY_SECONDS)
    payment_history, _ = models.PaymentHistory.objects.update_or_create(
        issued_permit=issued_permit_instance,
        defaults={
            'status': models.PaymentHistory.Status.PENDING,
            'method': models.PaymentHistory.Method.QRPH,
            'amount': fee_pesos,
            'gateway_request_id': data["payment_request_id"],
            'gateway_session_id': "",
            'expires_at': expiry_time
        }
    )

    return {
        "qr_image_url": qr_image_url,
        "expires_at": expiry_time.isoformat(),
        "amount": fee_pesos,
        "payment_history_id": payment_history.pk
    }

def verify_session(application_pk: int, user):
    """
    Calls Xendit to check the actual status of the checkout session or QRPh request.
    Releases the permit only on a confirmed paid status; gateway errors and unpaid
    sessions are recorded in AuditTrail and leave the payment pending.
    """
    # 1. Fetch the application and its related permit
    application = get_object_or_404(permits.PermitApplication, pk=application_pk)

    # Ownership check
    is_owner_or_staff = (user.role == 'Farmer' and application.farmer_id == user.id) or user.role in ('Agri', 'Admin')
    if not is_owner_or_staff:
        raise PermissionDenied("Unauthorized access to this application")
    
    # 2. Get the issued permit and its associated payment history
    try:
        issued_permit = application.issued_permit
    except permits.IssuedPermit.DoesNotExist:
        raise ValidationError("No permit has been issued for this application yet", code="not_found")

    try:
        payment_history = issued_permit.payment_history
    except models.PaymentHistory.DoesNotExist:
        raise ValidationError("No payment session found for this permit", code="not_found")

    # 3. If already paid or released, return success immediately
    if (
        application.status == permits.PermitApplication.Status.RELEASED
        or issued_permit.is_paid
        or payment_history.status == models.PaymentHistory.Status.SUCCESS
    ):
        return True, payment_history

    if application.status != permits.PermitApplication.Status.PAYMENT_PENDING:
        raise ValidationError(f"Application is not in payment pending state (Current status: {application.status})")

    audit_key = f"Application #{application.application_id}"
    session_id = payment_history.gateway_session_id or ""
    request_id = payment_history.gateway_request_id or ""

    if session_id.startswith("ps-"):
        gateway = "Xendit Payment Session"
        try:
            data = xendit.get_session(session_id)
        except ValidationError as exc:
            AuditTrail.objects.create(
                who_performed=user,
                what_performed=(
                    f"[PAYMENT_GATEWAY_ERROR] - {gateway} error while verifying {audit_key} / "
                    f"Permit {issued_permit.permit_number}: {_error_text(exc.detail)}. "
                    "Payment not released."
                ),
                when_performed=timezone.now(),
            )
            return False, payment_history
        payment_status = data.get("status")
        is_paid = payment_status == "COMPLETED"
        gateway_amount = data.get("amount")
    elif request_id.startswith("pr-"):
        gateway = "Xendit Payment Request"
        try:
            data = xendit.get_payment_request(request_id)
        except ValidationError as exc:
            AuditTrail.objects.create(
                who_performed=user,
                what_performed=(
                    f"[PAYMENT_GATEWAY_ERROR] - {gateway} error while verifying {audit_key} / "
                    f"Permit {issued_permit.permit_number}: {_error_text(exc.detail)}. "
                    "Payment not released."
                ),
                when_performed=timezone.now(),
            )
            return False, payment_history
        payment_status = data.get("status")
        is_paid = payment_status == "SUCCEEDED"
        gateway_amount = data.get("request_amount")
    else:
        recently_logged = AuditTrail.objects.filter(
            what_performed__contains="[PAYMENT_GATEWAY_ERROR]"
        ).filter(
            what_performed__contains=audit_key,
            when_performed__gte=timezone.now() - timedelta(minutes=15),
        ).exists()
        if not recently_logged:
            AuditTrail.objects.create(
                who_performed=user,
                what_performed=(
                    f"[PAYMENT_GATEWAY_ERROR] - No active Xendit payment reference for "
                    f"{audit_key} / Permit {issued_permit.permit_number}. Payment not released."
                ),
                when_performed=timezone.now(),
            )
        return False, payment_history

    expected_pesos = int(issued_permit.permit_fee)
    try:
        reported_pesos = int(float(gateway_amount))
    except (TypeError, ValueError):
        reported_pesos = None
    if is_paid and reported_pesos is not None and reported_pesos != expected_pesos:
        AuditTrail.objects.create(
            who_performed=user,
            what_performed=(
                f"[PAYMENT AMOUNT MISMATCH] - Gateway reported paid with amount "
                f"PHP {reported_pesos} but permit fee is PHP {expected_pesos} for "
                f"Application #{application.application_id}. Release refused."
            ),
            when_performed=timezone.now(),
        )
        raise ValidationError(
            "Payment amount does not match the permit fee. Contact the MAO for assistance."
        )

    if not is_paid:
        recently_logged = AuditTrail.objects.filter(
            what_performed__contains="[PAYMENT_GATEWAY_ERROR]"
        ).filter(
            what_performed__contains=audit_key,
            when_performed__gte=timezone.now() - timedelta(minutes=15),
        ).exists()
        if not recently_logged:
            AuditTrail.objects.create(
                who_performed=user,
                what_performed=(
                    f"[PAYMENT_GATEWAY_ERROR] - {gateway} reported status "
                    f"'{payment_status or 'unpaid'}' for {audit_key} / "
                    f"Permit {issued_permit.permit_number}. Payment not released."
                ),
                when_performed=timezone.now(),
            )
        return False, payment_history

    AuditTrail.objects.create(
        who_performed=user,
        what_performed=(
            f"[PAYMENT_VERIFY_SUCCESS] - Xendit confirmed payment for {audit_key} / "
            f"Permit {issued_permit.permit_number}."
        ),
        when_performed=timezone.now(),
    )

    if is_paid:
        with transaction.atomic():
            # Re-fetch payment history with a lock to prevent concurrent update issues
            payment_history = models.PaymentHistory.objects.select_for_update().get(pk=payment_history.pk)
            issued_permit = permits.IssuedPermit.objects.select_for_update().get(pk=issued_permit.pk)
            application = permits.PermitApplication.objects.select_for_update().get(pk=application.pk)
            
            if payment_history.status == models.PaymentHistory.Status.SUCCESS:
                return True, payment_history
            
            # A. Update Payment History record
            payment_history.status = models.PaymentHistory.Status.SUCCESS
            if request_id.startswith("pr-"):
                payment_history.method = models.PaymentHistory.Method.QRPH
            else:
                payment_history.method = 'ONLINE'
            gateway_payment_id = str(data.get("payment_id") or "")
            if gateway_payment_id:
                payment_history.gateway_payment_id = gateway_payment_id
            payment_history.confirmed_at = timezone.now()
            payment_history.save()

            # B. Update the Issued Permit state
            issued_permit.is_paid = True
            issued_permit.payment_method = 'ONLINE'
            issued_permit.valid_until = timezone.now().date() + timedelta(days=3)

            # Generate unique numbers using the atomic helpers
            ensure_aic_number(issued_permit)
            ensure_mao_cert_number(issued_permit)

            issued_permit.save()

            # C. Advance the Application status to RELEASED
            if _release_permit_and_queue_pdfs(application):
                _notify_agri_online_payment(application, issued_permit)
        
        return True, payment_history

def process_xendit_webhook(event_type, data):
    """Apply a Xendit webhook event to a pending permit. Returns True when released."""
    if event_type in ("payment_session.expired", "payment.failure", "payment_request.expired"):
        session_id = str(data.get("payment_session_id") or "")
        request_id = str(data.get("payment_request_id") or "")
        if session_id.startswith("ps-"):
            history = models.PaymentHistory.objects.filter(
                gateway_session_id=session_id,
                status=models.PaymentHistory.Status.PENDING,
            ).first()
        elif request_id.startswith("pr-"):
            history = models.PaymentHistory.objects.filter(
                gateway_request_id=request_id,
                status=models.PaymentHistory.Status.PENDING,
            ).first()
        else:
            history = None
        if history:
            history.status = models.PaymentHistory.Status.FAILED
            history.save(update_fields=["status"])
            application = history.issued_permit.application
            Notification.objects.create(
                recipient=application.farmer,
                type=Notification.Type.WARNING,
                section=Notification.Section.PAYMENTS,
                title="Payment Session Expired or Failed",
                message=(
                    f"Your online payment attempt for application #{application.application_id} "
                    "expired or failed. Please try paying again before the deadline."
                ),
            )
        return False

    if event_type not in ("payment_session.completed", "payment.capture"):
        return False

    event_status = data.get("status")
    if event_type == "payment_session.completed" and event_status not in (None, "COMPLETED"):
        return False
    if event_type == "payment.capture" and event_status not in (None, "SUCCEEDED"):
        return False

    session_id = str(data.get("payment_session_id") or "")
    request_id = str(data.get("payment_request_id") or "")
    if session_id.startswith("ps-"):
        history = models.PaymentHistory.objects.filter(
            gateway_session_id=session_id
        ).select_related("issued_permit__application").first()
        method = "ONLINE"
        gateway_amount = data.get("amount")
    elif request_id.startswith("pr-"):
        history = models.PaymentHistory.objects.filter(
            gateway_request_id=request_id
        ).select_related("issued_permit__application").first()
        method = models.PaymentHistory.Method.QRPH
        gateway_amount = data.get("request_amount")
    else:
        return False

    if not history:
        return False

    issued_permit = history.issued_permit
    application = issued_permit.application
    if (
        application.status == permits.PermitApplication.Status.RELEASED
        or issued_permit.is_paid
        or history.status == models.PaymentHistory.Status.SUCCESS
    ):
        return False
    if application.status != permits.PermitApplication.Status.PAYMENT_PENDING:
        return False

    expected_pesos = int(issued_permit.permit_fee)
    try:
        reported_pesos = int(float(gateway_amount)) if gateway_amount is not None else None
    except (TypeError, ValueError):
        reported_pesos = None
    if reported_pesos is not None and reported_pesos != expected_pesos:
        AuditTrail.objects.create(
            what_performed=(
                f"[PAYMENT AMOUNT MISMATCH] - Xendit webhook reported paid with amount "
                f"PHP {reported_pesos} but permit fee is PHP {expected_pesos} for "
                f"Application #{application.application_id}. Release refused."
            ),
            when_performed=timezone.now(),
        )
        return False

    payment_id = str(data.get("payment_id") or "")
    with transaction.atomic():
        history = models.PaymentHistory.objects.select_for_update().get(pk=history.pk)
        issued_permit = permits.IssuedPermit.objects.select_for_update().get(pk=issued_permit.pk)
        application = permits.PermitApplication.objects.select_for_update().get(pk=application.pk)

        if history.status == models.PaymentHistory.Status.SUCCESS:
            return False

        history.status = models.PaymentHistory.Status.SUCCESS
        history.method = method
        if payment_id:
            history.gateway_payment_id = payment_id
        history.confirmed_at = timezone.now()
        history.save()

        issued_permit.is_paid = True
        issued_permit.payment_method = 'ONLINE'
        issued_permit.valid_until = timezone.now().date() + timedelta(days=3)

        ensure_aic_number(issued_permit)
        ensure_mao_cert_number(issued_permit)
        issued_permit.save()

        if _release_permit_and_queue_pdfs(application):
            _notify_agri_online_payment(application, issued_permit)

    AuditTrail.objects.create(
        what_performed=(
            f"[PAYMENT_VERIFY_SUCCESS] - Xendit webhook confirmed payment for "
            f"Application #{application.application_id} / Permit {issued_permit.permit_number}."
        ),
        when_performed=timezone.now(),
    )
    return True


def farmer_simulate_payment(application_pk: int, user, payment_method: str):
    """
    Allows a Farmer to simulate a complete payment transaction in DEBUG mode.
    This mimics the full Xendit webhook flow from the farmer's perspective:
    
    1. Creates a PaymentHistory record (as if the checkout session was opened)
    2. Marks it as SUCCESS (simulates the payment gateway callback)
    3. Marks IssuedPermit as paid
    4. Generates AIC number
    5. Advances application to RELEASED
    6. Queues PDF generation
    7. Returns structured receipt data matching the real PaymentListSerializers shape
    
    Only available when DEBUG=True. Ownership-enforced (farmer can only pay their own).
    
    Args:
        application_pk: PK of the PermitApplication
        user: The requesting Farmer user
        payment_method: One of 'gcash', 'card', 'paymaya', 'qrph'
    """
    if not settings.DEBUG:
        raise PermissionDenied("Payment simulation is not available in production.")

    if user.role != 'Farmer':
        raise PermissionDenied("Only farmers can use the farmer payment simulation.")

    VALID_METHODS = ['gcash', 'card', 'paymaya', 'qrph']
    if payment_method not in VALID_METHODS:
        raise ValidationError(
            f"Invalid payment method '{payment_method}'. Choose from: {', '.join(VALID_METHODS)}"
        )

    application = get_object_or_404(permits.PermitApplication, pk=application_pk)

    # Ownership check — farmer can only pay their own applications
    if application.farmer != user:
        raise PermissionDenied("You can only simulate payment for your own applications.")

    if application.status != permits.PermitApplication.Status.PAYMENT_PENDING:
        raise ValidationError(
            f"Application is not awaiting payment. Current status: {application.status}"
        )

    try:
        issued_permit = application.issued_permit
    except permits.IssuedPermit.DoesNotExist:
        raise ValidationError("No permit has been issued for this application yet.")

    if issued_permit.is_paid:
        raise ValidationError("This permit has already been paid.")

    with transaction.atomic():
        # Lock rows in verify-path order (PaymentHistory -> IssuedPermit -> PermitApplication)
        # and re-check guards so concurrent release attempts serialize at the DB level.
        payment_history = models.PaymentHistory.objects.select_for_update().filter(
            issued_permit=issued_permit
        ).first()
        issued_permit = permits.IssuedPermit.objects.select_for_update().get(pk=issued_permit.pk)
        application = permits.PermitApplication.objects.select_for_update().get(pk=application.pk)

        from apps.permits.services.mao import require_mao_confirmation
        require_mao_confirmation(application)

        if issued_permit.is_paid:
            raise ValidationError("This permit has already been paid.")
        if application.status != permits.PermitApplication.Status.PAYMENT_PENDING:
            raise ValidationError(
                f"Application is not awaiting payment. Current status: {application.status}"
            )
        if payment_history is not None and payment_history.status == models.PaymentHistory.Status.SUCCESS:
            raise ValidationError("This permit has already been paid.")

        # Simulate the payment gateway creating a record + immediately succeeding
        fake_session_id = f"cs_sim_{uuid_hex()}"
        fake_payment_id = f"pay_sim_{uuid_hex()}"

        payment_history, _ = models.PaymentHistory.objects.update_or_create(
            issued_permit=issued_permit,
            defaults={
                'status': models.PaymentHistory.Status.SUCCESS,
                'method': payment_method,
                'amount': int(issued_permit.permit_fee),
                'gateway_session_id': fake_session_id,
                'gateway_payment_id': fake_payment_id,
                'confirmed_at': timezone.now(),
            }
        )

        # Mark permit as paid
        issued_permit.is_paid = True
        issued_permit.payment_method = permits.IssuedPermit.PaymentMethodChoices.ONLINE

        # Assign AIC and MAO Certificate numbers atomically (if not already set)
        ensure_aic_number(issued_permit)
        ensure_mao_cert_number(issued_permit)

        issued_permit.save()

        # Advance to RELEASED (triggers SMS + notifications to farmer)
        if _release_permit_and_queue_pdfs(application):
            _notify_agri_online_payment(application, issued_permit)

        AuditTrail.objects.create(
            who_performed=user,
            what_performed=(
                f"[SANDBOX PAYMENT] - Farmer simulated '{payment_method}' payment for "
                f"Permit {issued_permit.permit_number} / "
                f"Application #{application.application_id}."
            ),
            when_performed=timezone.now(),
        )

    return payment_history


def uuid_hex() -> str:
    """Returns a short random hex string for simulated IDs."""
    return uuid.uuid4().hex[:12]


def confirm_offline_payment(application_pk: int, user, or_number: str):
    """
    Agri officer confirms a walk-in (offline/cash) payment for an issued permit.

    - Sets PaymentHistory to SUCCESS with method=OFFLINE
    - Records the OR number and who confirmed it
    - Marks IssuedPermit as paid
    - Generates AIC number (atomic, no duplicates)
    - Advances application to RELEASED
    - Queues PDF generation

    Args:
        application_pk: PK of the PermitApplication
        user: The requesting user (must be Agri role)
        or_number: Official Receipt number from the cashier
    """
    if user.role != 'Agri':
        raise PermissionDenied("Only Agri officers can confirm offline payments.")

    if not or_number or not or_number.strip():
        raise ValidationError("Official Receipt (OR) number is required.")

    cleaned_or = or_number.strip()
    if len(cleaned_or) > 20:
        raise ValidationError("Official Receipt (OR) number must be 20 characters or fewer.")

    application = get_object_or_404(permits.PermitApplication, pk=application_pk)

    if application.status != permits.PermitApplication.Status.PAYMENT_PENDING:
        raise ValidationError(
            f"Application is not awaiting payment. Current status: {application.status}"
        )

    try:
        issued_permit = application.issued_permit
    except permits.IssuedPermit.DoesNotExist:
        raise ValidationError("No permit has been issued for this application.")

    if issued_permit.is_paid:
        raise ValidationError("This permit has already been paid.")

    with transaction.atomic():
        # Lock rows in verify-path order (PaymentHistory -> IssuedPermit -> PermitApplication)
        # and re-check guards so concurrent release attempts serialize at the DB level.
        payment_history = models.PaymentHistory.objects.select_for_update().filter(
            issued_permit=issued_permit
        ).first()
        issued_permit = permits.IssuedPermit.objects.select_for_update().get(pk=issued_permit.pk)
        application = permits.PermitApplication.objects.select_for_update().get(pk=application.pk)

        from apps.permits.services.mao import require_mao_confirmation
        require_mao_confirmation(application)

        if issued_permit.is_paid:
            raise ValidationError("This permit has already been paid.")
        if application.status != permits.PermitApplication.Status.PAYMENT_PENDING:
            raise ValidationError(
                f"Application is not awaiting payment. Current status: {application.status}"
            )
        if payment_history is not None and payment_history.status == models.PaymentHistory.Status.SUCCESS:
            raise ValidationError("This permit has already been paid.")
        if models.PaymentHistory.objects.filter(or_number=cleaned_or).exclude(issued_permit=issued_permit).exists():
            raise ValidationError("This Official Receipt (OR) number has already been used for another payment.")

        # Create or update a PaymentHistory record for the offline payment
        payment_history, _ = models.PaymentHistory.objects.update_or_create(
            issued_permit=issued_permit,
            defaults={
                'status': models.PaymentHistory.Status.SUCCESS,
                'method': models.PaymentHistory.Method.OFFLINE,
                'amount': int(issued_permit.permit_fee),
                'or_number': cleaned_or,
                'confirmed_by': user,
                'confirmed_at': timezone.now(),
            }
        )

        # Mark the issued permit as paid (OFFLINE method)
        issued_permit.is_paid = True
        issued_permit.payment_method = permits.IssuedPermit.PaymentMethodChoices.OFFLINE

        # Assign AIC and MAO Certificate numbers atomically (if not already set)
        ensure_aic_number(issued_permit)
        ensure_mao_cert_number(issued_permit)

        issued_permit.save()

        # Advance application to RELEASED (triggers SMS + notification)
        _release_permit_and_queue_pdfs(application)

        AuditTrail.objects.create(
            who_performed=user,
            what_performed=(
                f"[OFFLINE PAYMENT CONFIRMED] - OR#{or_number.strip()} recorded for "
                f"Permit {issued_permit.permit_number} / "
                f"Application #{application.application_id} by {user.get_full_name() or user.username}."
            ),
            when_performed=timezone.now(),
        )

    return payment_history


def generate_collection_report(user, start_date_str, end_date_str):
    if user.role != 'Agri':
        raise PermissionDenied("Only Agri officers can generate collection reports.")

    start_date, end_date = parse_date_range_strings(start_date_str, end_date_str)
    pdf_buffer = generate_collection_report_pdf(start_date=start_date, end_date=end_date, requesting_user=user)
    return pdf_buffer, start_date, end_date


def check_and_handle_payment_expiration(issued_permit):
    """
    Checks if payment_deadline or expires_at has passed for an unpaid permit.
    Updates PaymentHistory status to FAILED if expired, creates AuditTrail,
    and returns dict with expiration state.
    """
    now = timezone.now()
    if issued_permit.is_paid:
        return {"is_expired": False, "time_remaining_seconds": 0, "status": "PAID"}

    deadline = issued_permit.payment_deadline
    payment_history = getattr(issued_permit, 'payment_history', None)
    if payment_history and payment_history.expires_at:
        deadline = min(deadline, payment_history.expires_at) if deadline else payment_history.expires_at

    if not deadline:
        deadline = now + timedelta(hours=24)

    diff_seconds = (deadline - now).total_seconds()
    is_expired = diff_seconds <= 0

    if is_expired and payment_history and payment_history.status == models.PaymentHistory.Status.PENDING:
        with transaction.atomic():
            payment_history.status = models.PaymentHistory.Status.FAILED
            payment_history.save()
            AuditTrail.objects.create(
                who_performed=None,
                what_performed=f"[PAYMENT EXPIRED] - Payment window expired for Permit #{issued_permit.permit_number} (App #{issued_permit.application.application_id}).",
                when_performed=now,
            )
            from apps.api.models import Notification
            Notification.objects.create(
                recipient=issued_permit.application.farmer,
                type=Notification.Type.WARNING,
                section=Notification.Section.PAYMENTS,
                title="Payment Deadline Expired",
                message=f"The payment deadline for application #{issued_permit.application.application_id} has expired."
            )

    return {
        "is_expired": is_expired,
        "time_remaining_seconds": max(0, int(diff_seconds)),
        "deadline": deadline.isoformat() if deadline else None,
        "status": payment_history.status if payment_history else "PENDING"
    }
