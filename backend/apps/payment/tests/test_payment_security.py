from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.payment import models as payment_models
from apps.payment import services
from apps.payment.serializers import PaymentWriteAndDetailSerializer
from apps.permits.models import PermitApplication

from .test_payment_workflow import make_releasable_application

User = get_user_model()


@pytest.fixture
def farmer_user(db):
    return User.objects.create_user(
        username="sec-farmer",
        email="sec-farmer@test.local",
        password="password",
        role="Farmer",
        phone_no="09111111111",
        verification_status="VERIFIED",
    )


@pytest.fixture
def agri_user(db):
    return User.objects.create_user(
        username="sec-agri",
        email="sec-agri@test.local",
        password="password",
        role="Agri",
        phone_no="09222222222",
    )


@pytest.fixture
def barangay_user(db):
    return User.objects.create_user(
        username="sec-barangay",
        email="sec-barangay@test.local",
        password="password",
        role="Barangay",
        phone_no="09333333333",
    )


@pytest.fixture
def inspector_user(db):
    return User.objects.create_user(
        username="sec-inspector",
        email="sec-inspector@test.local",
        password="password",
        role="Inspector",
        phone_no="09444444444",
    )


@pytest.mark.django_db
class TestPaymentSecurityBaseline:
    def test_payment_history_detail_is_not_writable(self, agri_user, farmer_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        history = payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="cs_test_123",
        )
        client = APIClient()
        client.force_authenticate(user=agri_user)
        url = reverse("payment-detail", kwargs={"pk": history.pk})

        assert client.post(url, {}, format="json").status_code == status.HTTP_405_METHOD_NOT_ALLOWED
        assert client.put(url, {}, format="json").status_code == status.HTTP_405_METHOD_NOT_ALLOWED
        assert client.patch(url, {}, format="json").status_code == status.HTTP_405_METHOD_NOT_ALLOWED
        assert client.delete(url).status_code == status.HTTP_405_METHOD_NOT_ALLOWED

    def test_write_serializer_has_no_writable_money_or_lifecycle_fields(self):
        immutable_fields = [
            "status",
            "amount",
            "method",
            "or_number",
            "confirmed_by",
            "confirmed_at",
            "paymongo_payment_id",
            "paymongo_session_id",
            "paymongo_payment_intent_id",
        ]
        fields = PaymentWriteAndDetailSerializer().fields
        for field_name in immutable_fields:
            assert fields[field_name].read_only is True

    def test_gateway_amount_mismatch_does_not_release(self, agri_user, farmer_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="ps-test99991234567890123456789012",
        )

        gateway_amount = int(issued_permit.permit_fee) + 9999
        with mock.patch("apps.payment.services.xendit.get_session") as mock_get:
            mock_get.return_value = {
                "status": "COMPLETED",
                "amount": gateway_amount,
            }
            with pytest.raises(ValidationError):
                services.verify_paymongo_session(application.pk, farmer_user)

        application.refresh_from_db()
        assert application.status != PermitApplication.Status.RELEASED

        from apps.api.models import AuditTrail
        assert AuditTrail.objects.filter(what_performed__contains="AMOUNT MISMATCH").exists()

    def test_checkout_amount_is_always_the_permit_fee(self, agri_user, farmer_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        fee = int(issued_permit.permit_fee)

        with mock.patch("apps.payment.services.xendit.create_session") as mock_create:
            mock_create.return_value = {
                "payment_session_id": "ps-test4567890123456789012345",
                "payment_link_url": "https://checkout-staging.xendit.co/session/test",
                "status": "ACTIVE",
            }
            services.create_checkout_session(application.pk)

        sent_json = mock_create.call_args.args[0]
        assert sent_json["amount"] == fee

        history = payment_models.PaymentHistory.objects.get(issued_permit=issued_permit)
        assert history.amount == fee

    def test_qrph_amount_is_always_the_permit_fee(self, agri_user, farmer_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        fee = int(issued_permit.permit_fee)

        with mock.patch("apps.payment.services.xendit.create_qrph_request") as mock_create:
            mock_create.return_value = {
                "payment_request_id": "pr-test789012345678901234567890",
                "status": "REQUIRES_ACTION",
                "actions": [
                    {
                        "type": "PRESENT_TO_CUSTOMER",
                        "descriptor": "QR_STRING",
                        "value": "000201010211PH...",
                    }
                ],
            }
            result = services.create_qrph_payment(application.pk)

        sent_json = mock_create.call_args.args[0]
        assert sent_json["request_amount"] == fee
        assert sent_json["channel_code"] == "QRPH"
        assert result["qr_image_url"].startswith("data:image/png;base64,")

        history = payment_models.PaymentHistory.objects.get(issued_permit=issued_permit)
        assert history.method == payment_models.PaymentHistory.Method.QRPH
        assert history.amount == fee
        assert result["amount"] == fee


@pytest.mark.django_db
class TestPaymentActionAuthorization:
    def test_barangay_cannot_start_checkout_for_foreign_application(
        self, agri_user, farmer_user, barangay_user
    ):
        application, _ = make_releasable_application(agri_user, farmer_user)
        client = APIClient()
        client.force_authenticate(user=barangay_user)

        url = reverse("payment-checkout-session", kwargs={"pk": application.pk})
        response = client.post(url, {}, format="json")

        assert response.status_code == status.HTTP_403_FORBIDDEN

    def test_inspector_cannot_create_qrph_for_foreign_application(
        self, agri_user, farmer_user, inspector_user
    ):
        application, _ = make_releasable_application(agri_user, farmer_user)
        client = APIClient()
        client.force_authenticate(user=inspector_user)

        url = reverse("payment-create-qrph-payment", kwargs={"pk": application.pk})
        response = client.post(url, {}, format="json")

        assert response.status_code == status.HTTP_403_FORBIDDEN

    def test_owning_farmer_can_start_checkout(self, agri_user, farmer_user):
        application, _ = make_releasable_application(agri_user, farmer_user)
        client = APIClient()
        client.force_authenticate(user=farmer_user)

        url = reverse("payment-checkout-session", kwargs={"pk": application.pk})
        response = client.post(url, {}, format="json")

        assert response.status_code != status.HTTP_403_FORBIDDEN

    def test_agri_can_start_checkout_for_any_application(self, agri_user, farmer_user):
        application, _ = make_releasable_application(agri_user, farmer_user)
        client = APIClient()
        client.force_authenticate(user=agri_user)

        url = reverse("payment-checkout-session", kwargs={"pk": application.pk})
        response = client.post(url, {}, format="json")

        assert response.status_code != status.HTTP_403_FORBIDDEN