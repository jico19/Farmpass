import json

from unittest import mock

import pytest
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from apps.api.models import AuditTrail
from apps.payment import models as payment_models
from apps.permits.models import PermitApplication

from .test_payment_workflow import agri_user, farmer_user, make_releasable_application


@pytest.mark.django_db
class TestXenditWebhook:
    def _url(self):
        return reverse("xendit_webhook")

    @override_settings(XENDIT_WEBHOOK_TOKEN="secret-token")
    def test_invalid_callback_token_is_rejected(self):
        response = APIClient().post(
            self._url(), {"event": "payment_session.completed", "data": {}},
            format="json", HTTP_X_CALLBACK_TOKEN="wrong",
        )
        assert response.status_code == 401

    @override_settings(XENDIT_WEBHOOK_TOKEN="secret-token")
    def test_completed_session_releases_and_is_idempotent(self, farmer_user, agri_user, django_capture_on_commit_callbacks):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            gateway_session_id="ps-webhook1234567890123456789012",
        )
        payload = {
            "event": "payment_session.completed",
            "data": {
                "payment_session_id": "ps-webhook1234567890123456789012",
                "status": "COMPLETED",
                "amount": int(issued_permit.permit_fee),
                "payment_id": "py-webhook-123",
            },
        }
        client = APIClient()

        with mock.patch("apps.payment.services.generate_permit_pdf") as permit_task, \
                mock.patch("apps.payment.services.generate_aic_pdf") as aic_task, \
                mock.patch("apps.payment.services.generate_mao_certificate_pdf") as mao_task, \
                django_capture_on_commit_callbacks(execute=True):
            first = client.post(
                self._url(), payload, format="json",
                HTTP_X_CALLBACK_TOKEN="secret-token",
            )
            assert first.status_code == 200
            assert json.loads(first.content)["processed"] is True

            second = client.post(
                self._url(), payload, format="json",
                HTTP_X_CALLBACK_TOKEN="secret-token",
            )
            assert second.status_code == 200
            assert json.loads(second.content)["processed"] is False

        application.refresh_from_db()
        issued_permit.refresh_from_db()
        history = payment_models.PaymentHistory.objects.get(issued_permit=issued_permit)
        assert application.status == PermitApplication.Status.RELEASED
        assert issued_permit.is_paid is True
        assert history.status == payment_models.PaymentHistory.Status.SUCCESS
        assert history.confirmed_at is not None
        assert history.gateway_payment_id == "py-webhook-123"
        permit_task.enqueue.assert_called_once()
        aic_task.enqueue.assert_called_once()
        mao_task.enqueue.assert_called_once()

        from apps.api.models import Notification
        assert Notification.objects.filter(
            recipient=agri_user,
            section=Notification.Section.PAYMENTS,
            title="Online Payment Received",
        ).count() == 1

    @override_settings(XENDIT_WEBHOOK_TOKEN="secret-token")
    def test_amount_mismatch_does_not_release(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            gateway_session_id="ps-mismatch123456789012345678901",
        )
        response = APIClient().post(
            self._url(),
            {
                "event": "payment_session.completed",
                "data": {
                    "payment_session_id": "ps-mismatch123456789012345678901",
                    "status": "COMPLETED",
                    "amount": int(issued_permit.permit_fee) + 9999,
                },
            },
            format="json", HTTP_X_CALLBACK_TOKEN="secret-token",
        )
        assert response.status_code == 200
        assert json.loads(response.content)["processed"] is False
        application.refresh_from_db()
        assert application.status == PermitApplication.Status.PAYMENT_PENDING
        assert AuditTrail.objects.filter(
            what_performed__contains="AMOUNT MISMATCH"
        ).exists()

    @override_settings(XENDIT_WEBHOOK_TOKEN="secret-token")
    def test_non_completed_status_is_ignored(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            gateway_session_id="ps-active12345678901234567890123",
        )
        response = APIClient().post(
            self._url(),
            {
                "event": "payment_session.completed",
                "data": {
                    "payment_session_id": "ps-active12345678901234567890123",
                    "status": "ACTIVE",
                    "amount": int(issued_permit.permit_fee),
                },
            },
            format="json", HTTP_X_CALLBACK_TOKEN="secret-token",
        )
        assert response.status_code == 200
        assert json.loads(response.content)["processed"] is False
        application.refresh_from_db()
        assert application.status == PermitApplication.Status.PAYMENT_PENDING

    @override_settings(XENDIT_WEBHOOK_TOKEN="secret-token")
    def test_expired_webhook_marks_pending_failed(self, farmer_user, agri_user):
        _, issued_permit = make_releasable_application(agri_user, farmer_user)
        history = payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            gateway_session_id="ps-expired1234567890123456789012",
        )
        response = APIClient().post(
            self._url(),
            {
                "event": "payment_session.expired",
                "data": {
                    "payment_session_id": "ps-expired1234567890123456789012",
                },
            },
            format="json", HTTP_X_CALLBACK_TOKEN="secret-token",
        )
        assert response.status_code == 200
        assert json.loads(response.content)["processed"] is False
        history.refresh_from_db()
        assert history.status == payment_models.PaymentHistory.Status.FAILED

        from apps.api.models import Notification
        assert Notification.objects.filter(
            recipient=farmer_user,
            section=Notification.Section.PAYMENTS,
            title="Payment Session Expired or Failed",
        ).exists()
