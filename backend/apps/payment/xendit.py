import base64
import logging

import requests
from django.conf import settings
from rest_framework.exceptions import ValidationError

logger = logging.getLogger(__name__)


def _headers(path):
    if not settings.XENDIT_SECRET_KEY:
        logger.error("XENDIT_SECRET_API_KEY is not configured")
        raise ValidationError("Payment provider is not configured.")

    encoded = base64.b64encode(f"{settings.XENDIT_SECRET_KEY}:".encode()).decode()
    headers = {
        "Authorization": f"Basic {encoded}",
        "Content-Type": "application/json",
    }
    if path.startswith("/v3/"):
        headers["api-version"] = settings.XENDIT_API_VERSION
    return headers


def _error_detail(response):
    try:
        body = response.json()
    except ValueError:
        body = response.text or f"HTTP {response.status_code}"
    if isinstance(body, dict):
        body = body.get("message") or body.get("error_code") or body
    return str(body)


def _request(method, path, *, payload=None, timeout=15):
    url = f"{settings.XENDIT_BASE_URL}{path}"
    try:
        response = requests.request(
            method, url, json=payload, headers=_headers(path), timeout=timeout
        )
    except (requests.exceptions.Timeout, requests.exceptions.ConnectionError) as exc:
        logger.error("Xendit connection error: %s", exc)
        raise ValidationError("Payment provider is unreachable. Please try again later.")

    if response.status_code >= 400:
        raise ValidationError(_error_detail(response))
    if not response.content:
        return {}
    try:
        return response.json()
    except ValueError:
        raise ValidationError("Payment provider returned an unreadable response.")


def create_session(payload):
    return _request("POST", "/sessions", payload=payload)


def get_session(session_id):
    return _request("GET", f"/sessions/{session_id}", timeout=10)


def cancel_session(session_id):
    return _request("POST", f"/sessions/{session_id}/cancel")


def create_qrph_request(payload):
    return _request("POST", "/v3/payment_requests", payload=payload)


def get_payment_request(request_id):
    return _request("GET", f"/v3/payment_requests/{request_id}", timeout=10)


def simulate_payment(request_id, amount):
    return _request(
        "POST",
        f"/v3/payment_requests/{request_id}/simulate",
        payload={"amount": amount},
    )
