import logging
from datetime import timedelta
from django.tasks import task
from django.utils import timezone
from apps.permits import models as permits
from .models import SMSLog
from .services import send_sms

logger = logging.getLogger(__name__)


@task()
def send_via_status(application_id, attempt=1, target_status=None):
    """
    Sends a status update SMS to the farmer.
    Uses django-tasks for background delivery and retries on gateway failure.
    """
    try:
        application = permits.PermitApplication.objects.get(pk=application_id)
    except permits.PermitApplication.DoesNotExist:
        logger.error(f"PermitApplication {application_id} not found for SMS task.")
        return

    if not application.farmer or not application.farmer.receive_sms or not application.farmer.phone_no:
        return

    phone_no = application.farmer.phone_no.strip()
    current_status = target_status or application.status
    masked_phone = (
        f"{phone_no[:4]}****{phone_no[-2:]}" if len(phone_no) > 6 else phone_no
    )

    # Scoped deduplication per application AND status within a recent window so
    # repeat rejection/resubmission cycles still deliver fresh SMS alerts.
    dedup_cutoff = timezone.now() - timedelta(minutes=5)
    already_sent = SMSLog.objects.filter(
        application=application,
        status_captured=current_status,
        message_type=SMSLog.Type.NOTIFICATION,
        send_at__gte=dedup_cutoff,
    ).exists()

    if already_sent:
        logger.info(
            f"SMS already sent for application {application.application_id} at status {current_status}. Skipping."
        )
        return

    logger.info(
        f"Preparing status update for {application.application_id} (Status: {current_status})"
    )

    message = ""
    Status = permits.PermitApplication.Status

    if current_status == Status.FORWARDED_TO_OPV:
        aic_str = f" (AIC #{application.aic_number})" if application.aic_number else ""
        message = f"[FarmPass | Sariaya MAO] Application {application.application_id}{aic_str} is approved by MAO and endorsed to OPV for validation."
    elif current_status == Status.OPV_VALIDATED:
        message = f"[FarmPass | Sariaya MAO] Application {application.application_id} has been validated by OPV and is pending permit issuance."
    elif current_status == Status.OPV_REJECTED:
        message = f"[FarmPass | Sariaya MAO] Notice: Application {application.application_id} was declined by OPV. Please review the remarks on your portal."
    elif current_status == Status.RESUBMISSION:
        message = f"[FarmPass | Sariaya MAO] Action required: Application {application.application_id} needs resubmission. Please review remarks on your portal."
    elif current_status in [Status.PERMIT_ISSUED, Status.PAYMENT_PENDING]:
        message = f"[FarmPass | Sariaya MAO] Permit {application.application_id} is issued and awaiting payment. Please settle the fees to release."
    elif current_status == Status.RELEASED:
        message = f"[FarmPass | Sariaya MAO] Permit {application.application_id} has been released. You may now download your permit from the portal."

    if message:
        success = send_sms(phone_number=phone_no, message=message)

        if success:
            SMSLog.objects.create(
                application=application,
                phone_number=phone_no,
                message_type=SMSLog.Type.NOTIFICATION,
                status_captured=current_status,
            )
            logger.info(
                f"Successfully sent and logged status update for {application.application_id}"
            )
        else:
            MAX_ATTEMPTS = 3
            if attempt < MAX_ATTEMPTS:
                wait_time = 60 * attempt  # 60s, 120s
                logger.warning(
                    f"SMS delivery failed for {application.application_id} to {masked_phone}. Retrying in {wait_time}s... (Attempt {attempt}/{MAX_ATTEMPTS})"
                )
                retry_kwargs = {"attempt": attempt + 1}
                if target_status is not None:
                    retry_kwargs["target_status"] = target_status
                send_via_status.using(run_after=timezone.now() + timedelta(seconds=wait_time)).enqueue(
                    application_id,
                    **retry_kwargs
                )
            else:
                logger.error(
                    f"Max attempts reached for SMS status update on application {application.application_id}"
                )
                from apps.api.models import Notification, User
                agri_users = User.objects.filter(role="Agri")
                failed_notifs = [
                    Notification(
                        recipient=admin,
                        type=Notification.Type.WARNING,
                        title="SMS Notification Failed",
                        message=f"Status update SMS for Application #{application.application_id} could not be delivered to {masked_phone} after 3 attempts.",
                    )
                    for admin in agri_users
                ]
                if failed_notifs:
                    Notification.objects.bulk_create(failed_notifs)


@task()
def send_scan_notification_sms(phone_number, application_id, timestamp_str):
    """
    Sends a verification scan SMS alert in the background.
    """
    if not phone_number:
        return
    message = f"[FarmPass | Sariaya MAO] Permit #{application_id} was verified at a checkpoint on {timestamp_str}."
    send_sms(phone_number=phone_number.strip(), message=message)


@task()
def send_source_farmer_scan_sms(phone_number, application_id, source_farmer_name, timestamp_str):
    """
    Sends a checkpoint verification scan SMS alert to the source pig owner.
    """
    if not phone_number:
        return
    farmer_label = f" ({source_farmer_name})" if source_farmer_name else ""
    message = f"[FarmPass | Sariaya MAO] Swine from your farm{farmer_label} under Permit #{application_id} was verified at a checkpoint on {timestamp_str}."
    send_sms(phone_number=phone_number.strip(), message=message)


@task()
def send_kyc_status_sms(phone_number, status_label, message):
    """
    Sends a farmer KYC verification status SMS (approved or rejected) in the background
    and records successful delivery in SMSLog.
    """
    if not phone_number or not message:
        return
    cleaned_phone = phone_number.strip()
    if send_sms(phone_number=cleaned_phone, message=message):
        SMSLog.objects.create(
            phone_number=cleaned_phone,
            message_type=SMSLog.Type.NOTIFICATION,
            status_captured=status_label,
        )

