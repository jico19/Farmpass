import hmac
import json
import logging

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny

from . import services

logger = logging.getLogger(__name__)


@csrf_exempt
@api_view(["POST"])
@permission_classes([AllowAny])
def xendit_webhook(request):
    """Verify Xendit's callback token and apply paid payment events."""
    expected_token = settings.XENDIT_WEBHOOK_TOKEN
    received_token = request.headers.get("x-callback-token", "")
    if not expected_token or not hmac.compare_digest(received_token, expected_token):
        logger.warning("Xendit webhook callback token verification failed.")
        return JsonResponse({"error": "Invalid callback token."}, status=401)

    try:
        event = json.loads(request.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        logger.warning("Xendit webhook payload was not valid JSON.")
        return JsonResponse({"error": "Malformed payload."}, status=400)

    event_type = event.get("event")
    data = event.get("data") or {}
    if not isinstance(data, dict):
        return JsonResponse({"error": "Malformed payload."}, status=400)

    try:
        released = services.process_xendit_webhook(event_type, data)
    except Exception as exc:
        logger.error("Error processing Xendit webhook: %s", exc, exc_info=True)
        return JsonResponse({"error": "Failed to process webhook."}, status=500)

    logger.info("Xendit webhook %s processed (released=%s)", event_type, released)
    return JsonResponse({"received": True, "processed": released}, status=200)
