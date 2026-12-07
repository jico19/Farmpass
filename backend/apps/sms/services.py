import requests
import logging
from django.conf import settings
from django.utils import timezone
from datetime import timedelta
from .models import SMSLog

logger = logging.getLogger(__name__)

def send_sms(phone_number, message):
    """
    Sends an SMS using the configured gateway.
    Includes a basic rate limit of 10 messages per 24 hours per phone number.
    """
    if not phone_number or not message:
        return False

    phone_number = str(phone_number).strip()
    normalized_phone = phone_number
    if phone_number.startswith("09"):
        normalized_phone = "+63" + phone_number[1:]
    elif phone_number.startswith("63"):
        normalized_phone = "+" + phone_number

    # Mask phone number for logging
    masked_phone = f"{phone_number[:4]}****{phone_number[-2:]}" if len(phone_number) > 6 else phone_number

    # Collect equivalent local/E.164 formats so rate limiting cannot be bypassed across formats
    phone_variants = {phone_number, normalized_phone}
    if normalized_phone.startswith("+63") and len(normalized_phone) == 13:
        phone_variants.add("0" + normalized_phone[3:])
        phone_variants.add(normalized_phone[1:])

    # Security: Rate limit check (Max 10 messages per day per number)
    day_ago = timezone.now() - timedelta(days=1)
    recent_sms_count = SMSLog.objects.filter(
        phone_number__in=phone_variants,
        send_at__gte=day_ago
    ).count()

    if recent_sms_count >= 10:
        logger.warning(f"Rate limit exceeded for {masked_phone}. SMS not sent.")
        return False

    sms_base_url = (getattr(settings, "SMS_BASE_URL", None) or "").strip().rstrip("/")
    if not sms_base_url:
        logger.warning(f"SMS_BASE_URL is not configured; skipping SMS to {masked_phone}.")
        return False

    try:
        res = requests.post(
            f"{sms_base_url}/messages",
            auth=(settings.SMS_USERNAME, settings.SMS_PASSWORD),
            json={
                "textMessage": { "text": message },
                "phoneNumbers": [normalized_phone]
            },
            timeout=15  # Slightly longer timeout for network reliability
        )
        
        if res.status_code in [201, 202]:
            logger.info(f"SMS successfully sent to {masked_phone}")
            return True
        else:
            logger.error(f"SMS gateway returned error {res.status_code} for {masked_phone}: {res.text}")
            return False
            
    except requests.exceptions.RequestException as e:
        logger.error(f"Network error sending SMS to {masked_phone}: {str(e)}")
        return False
    except Exception as e:
        logger.error(f"Unexpected error sending SMS to {masked_phone}: {str(e)}")
        return False


