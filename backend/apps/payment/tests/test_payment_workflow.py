import uuid
from decimal import Decimal
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.api.models import AuditTrail
from apps.payment import models as payment_models
from apps.payment import services
from apps.permits.models import IssuedPermit, PermitApplication

User = get_user_model()


def make_releasable_application(agri_user, farmer_user, fee=150.00):
    application = PermitApplication.objects.create(
        farmer=farmer_user,
        status=PermitApplication.Status.PAYMENT_PENDING,
        mao_confirmed_by=agri_user, mao_confirmed_at=timezone.now(),
        mao_confirmation_reference="Reviewed official records", mao_certificate_number="OMA-TEST-PAY",
        destination="Lucena",
        transport_date=timezone.now().date(),
        purpose="Slaughter",
    )
    issued_permit = IssuedPermit.objects.create(
        permit_number=uuid.uuid4().hex[:13].upper(),
        application=application,
        issued_by=agri_user,
        qr_token=str(uuid.uuid4()),
        permit_fee=Decimal(str(fee)),
    )
    return application, issued_permit


@pytest.fixture
def farmer_user(db):
    return User.objects.create_user(
        username="pay-farmer",
        email="wf-farmer@test.local",
        password="password",
        role="Farmer",
        phone_no="09111111111",
        verification_status="VERIFIED",
    )


@pytest.fixture
def agri_user(db):
    return User.objects.create_user(
        username="pay-agri",
        email="wf-agri@test.local",
        password="password",
        role="Agri",
        phone_no="09222222222",
    )


@pytest.mark.django_db
class TestPaymentWorkflowCharacterization:
    def test_offline_confirm_releases_application_and_audits(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        fee = int(issued_permit.permit_fee)

        payment_history = services.confirm_offline_payment(application.pk, agri_user, "OR123")

        payment_history.refresh_from_db()
        assert payment_history.status == payment_models.PaymentHistory.Status.SUCCESS
        assert payment_history.amount == fee
        assert payment_history.or_number == "OR123"
        assert payment_history.confirmed_by == agri_user

        application.refresh_from_db()
        assert application.status == PermitApplication.Status.RELEASED
        issued_permit.refresh_from_db()
        assert issued_permit.is_paid is True

        assert AuditTrail.objects.filter(what_performed__contains="OR123").exists()

    def test_checkout_uses_issued_permit_fee_in_gateway_payload(
        self, farmer_user, agri_user
    ):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        fee = int(issued_permit.permit_fee)

        response = {
            "payment_session_id": "ps-test1234567890123456789012",
            "payment_link_url": "https://checkout-staging.xendit.co/session/test",
            "status": "ACTIVE",
        }
        with mock.patch("apps.payment.services.xendit.create_session") as mock_create:
            mock_create.return_value = response
            result = services.create_checkout_session(application.pk)

        mock_create.assert_called_once()
        sent_json = mock_create.call_args.args[0]
        assert sent_json["amount"] == fee
        assert sent_json["session_type"] == "PAY"
        assert sent_json["mode"] == "PAYMENT_LINK"
        assert result["checkout_url"] == response["payment_link_url"]

        history = payment_models.PaymentHistory.objects.get(issued_permit=issued_permit)
        assert history.status == payment_models.PaymentHistory.Status.PENDING
        assert history.method == "ONLINE"
        assert history.amount == fee
        assert history.paymongo_session_id == response["payment_session_id"]

    def test_gateway_short_circuits_when_payment_already_success(
        self, farmer_user, agri_user
    ):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.SUCCESS,
            method=payment_models.PaymentHistory.Method.OFFLINE,
            amount=int(issued_permit.permit_fee),
            or_number="OR-ABC-111",
        )

        with mock.patch(
            "apps.payment.services.xendit.get_session",
            side_effect=AssertionError("gateway must not be called"),
        ):
            is_success, history = services.verify_paymongo_session(application.pk, farmer_user)

        assert is_success is True
        assert history.status == payment_models.PaymentHistory.Status.SUCCESS

    def test_completed_session_releases_permit_and_audits(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="ps-test1234567890123456789012",
        )
        with mock.patch("apps.payment.services.xendit.get_session") as mock_get:
            mock_get.return_value = {
                "status": "COMPLETED",
                "amount": int(issued_permit.permit_fee),
            }
            is_success, history = services.verify_paymongo_session(application.pk, farmer_user)

        assert is_success is True
        assert history.status == payment_models.PaymentHistory.Status.SUCCESS
        assert history.method == "ONLINE"

        application.refresh_from_db()
        issued_permit.refresh_from_db()
        assert application.status == PermitApplication.Status.RELEASED
        assert issued_permit.is_paid is True
        assert AuditTrail.objects.filter(
            what_performed__contains="[PAYMENT_VERIFY_SUCCESS]"
        ).exists()

    def test_succeeded_qrph_request_releases_permit_once(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method=payment_models.PaymentHistory.Method.QRPH,
            amount=int(issued_permit.permit_fee),
            paymongo_payment_intent_id="pr-test789012345678901234567890",
        )
        with mock.patch("apps.payment.services.xendit.get_payment_request") as mock_get:
            mock_get.return_value = {
                "status": "SUCCEEDED",
                "request_amount": int(issued_permit.permit_fee),
            }
            assert services.verify_paymongo_session(application.pk, farmer_user)[0] is True
            assert services.verify_paymongo_session(application.pk, farmer_user)[0] is True
            assert mock_get.call_count == 1

        history = payment_models.PaymentHistory.objects.get(issued_permit=issued_permit)
        assert history.status == payment_models.PaymentHistory.Status.SUCCESS
        assert history.method == payment_models.PaymentHistory.Method.QRPH
        application.refresh_from_db()
        assert application.status == PermitApplication.Status.RELEASED

    def test_gateway_error_does_not_release_and_audits_error(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="ps-test401789012345678901234567",
        )
        with mock.patch(
            "apps.payment.services.xendit.get_session",
            side_effect=ValidationError("invalid api key"),
        ):
            is_success, _ = services.verify_paymongo_session(application.pk, farmer_user)

        assert is_success is False
        issued_permit.refresh_from_db()
        application.refresh_from_db()
        assert issued_permit.is_paid is False
        assert application.status == PermitApplication.Status.PAYMENT_PENDING
        assert AuditTrail.objects.filter(
            what_performed__contains="[PAYMENT_GATEWAY_ERROR]"
        ).filter(what_performed__contains="invalid api key").exists()

    def test_unpaid_gateway_response_does_not_release(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="ps-testunpaid0123456789012345678901",
        )
        with mock.patch("apps.payment.services.xendit.get_session") as mock_get:
            mock_get.return_value = {"status": "ACTIVE"}
            is_success, _ = services.verify_paymongo_session(application.pk, farmer_user)

        assert is_success is False
        issued_permit.refresh_from_db()
        application.refresh_from_db()
        assert issued_permit.is_paid is False
        assert application.status == PermitApplication.Status.PAYMENT_PENDING

    def test_gateway_timeout_does_not_release_and_audits_error(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="ps-testtimeout123456789012345678901",
        )
        with mock.patch(
            "apps.payment.services.xendit.get_session",
            side_effect=ValidationError("Payment provider is unreachable. Please try again later."),
        ):
            is_success, _ = services.verify_paymongo_session(application.pk, farmer_user)

        assert is_success is False
        issued_permit.refresh_from_db()
        application.refresh_from_db()
        assert issued_permit.is_paid is False
        assert application.status == PermitApplication.Status.PAYMENT_PENDING
        assert AuditTrail.objects.filter(
            what_performed__contains="[PAYMENT_GATEWAY_ERROR]"
        ).filter(what_performed__contains="unreachable").exists()

    def test_malformed_gateway_payload_does_not_release(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="ps-testnostatus0123456789012345678901",
        )
        with mock.patch("apps.payment.services.xendit.get_session") as mock_get:
            mock_get.return_value = {"amount": int(issued_permit.permit_fee)}
            is_success, _ = services.verify_paymongo_session(application.pk, farmer_user)

        assert is_success is False
        issued_permit.refresh_from_db()
        application.refresh_from_db()
        assert issued_permit.is_paid is False
        assert application.status == PermitApplication.Status.PAYMENT_PENDING
        assert AuditTrail.objects.filter(
            what_performed__contains="reported status 'unpaid'"
        ).exists()

    def test_debug_guard_refuses_simulation_when_debug_off(self, farmer_user, agri_user):
        application, _ = make_releasable_application(agri_user, farmer_user)

        with override_settings(DEBUG=False):
            with pytest.raises(PermissionDenied):
                services.farmer_simulate_payment(application.pk, farmer_user, "gcash")


    def test_create_checkout_session_rejects_already_paid(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        issued_permit.is_paid = True
        issued_permit.save()

        with pytest.raises(ValidationError) as exc_info:
            services.create_checkout_session(application.pk)
        assert "already been paid" in str(exc_info.value.detail)

    def test_create_qrph_cancels_previous_session(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        payment_models.PaymentHistory.objects.create(
            issued_permit=issued_permit,
            status=payment_models.PaymentHistory.Status.PENDING,
            method="ONLINE",
            amount=int(issued_permit.permit_fee),
            paymongo_session_id="ps-oldsession123456789012345678",
        )
        with mock.patch("apps.payment.services.xendit.cancel_session") as mock_cancel, \
                mock.patch("apps.payment.services.xendit.create_qrph_request") as mock_qrph:
            mock_qrph.return_value = {
                "payment_request_id": "pr-newqrph12345678901234567890",
                "actions": [{"descriptor": "QR_STRING", "value": "000201010212"}],
            }
            services.create_qrph_payment(application.pk)

        mock_cancel.assert_called_once_with("ps-oldsession123456789012345678")
        history = payment_models.PaymentHistory.objects.get(issued_permit=issued_permit)
        assert history.paymongo_session_id == ""
        assert history.paymongo_payment_intent_id == "pr-newqrph12345678901234567890"

    def test_create_checkout_rejects_expired_deadline(self, farmer_user, agri_user):
        from datetime import timedelta
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        issued_permit.payment_deadline = timezone.now() - timedelta(minutes=5)
        issued_permit.save(update_fields=["payment_deadline"])

        with pytest.raises(ValidationError) as exc_info:
            services.create_checkout_session(application.pk)
        assert "expired" in str(exc_info.value.detail).lower()


@pytest.mark.django_db(transaction=True)
class TestReleasePdfQueuingTiming:
    def test_offline_release_queues_pdfs_only_after_commit(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)

        with mock.patch("apps.payment.services.generate_permit_pdf") as permit_task, \
                mock.patch("apps.payment.services.generate_aic_pdf") as aic_task, \
                mock.patch("apps.payment.services.generate_mao_certificate_pdf") as mao_task:
            services.confirm_offline_payment(application.pk, agri_user, "OR-TIMING1")

            permit_task.enqueue.assert_called_once_with(permit_application_id=application.pk)
            aic_task.enqueue.assert_called_once_with(permit_application_id=application.pk)
            mao_task.enqueue.assert_called_once_with(permit_application_id=application.pk)

    def test_release_pdfs_never_queued_when_transaction_rolls_back(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)

        with mock.patch("apps.payment.services.generate_permit_pdf") as permit_task, \
                mock.patch("apps.payment.services.generate_aic_pdf") as aic_task, \
                mock.patch("apps.payment.services.generate_mao_certificate_pdf") as mao_task, \
                mock.patch(
                    "apps.permits.services.permit.deduct_hog_survey_for_application",
                    side_effect=RuntimeError("survey crash"),
                ):
            with pytest.raises(RuntimeError):
                services.confirm_offline_payment(application.pk, agri_user, "OR-TIMING2")

        application.refresh_from_db()
        assert application.status != PermitApplication.Status.RELEASED
        issued_permit.refresh_from_db()
        assert issued_permit.is_paid is False
        permit_task.enqueue.assert_not_called()
        aic_task.enqueue.assert_not_called()
        mao_task.enqueue.assert_not_called()


@pytest.mark.django_db
class TestReleaseIdempotency:
    def test_confirm_offline_payment_double_call_releases_once(self, farmer_user, agri_user):
        from apps.maps.models import Barangay, HogSurvey
        from apps.permits.models import TransportOrigin

        barangay = Barangay.objects.create(name="Lock Survey")
        survey = HogSurvey.objects.create(
            barangay=barangay,
            farmer_name="Lock Farmer",
            contact_number="09555555555",
            survey_date=timezone.now().date(),
            inahin=10,
            barako=0,
            fattener=10,
            grower=0,
            bulaw=0,
            starter=0,
            total_pigs=20,
        )
        application, issued_permit = make_releasable_application(agri_user, farmer_user)
        TransportOrigin.objects.create(
            application=application,
            barangay=barangay,
            source_farmer_name="Lock Farmer",
            source_phone_no="09555555555",
            fattener=2,
        )

        services.confirm_offline_payment(application.pk, agri_user, "OR-LOCK1")

        survey.refresh_from_db()
        assert survey.fattener == 8

        with pytest.raises(ValidationError):
            services.confirm_offline_payment(application.pk, agri_user, "OR-LOCK1")

        survey.refresh_from_db()
        assert survey.fattener == 8
        assert AuditTrail.objects.filter(what_performed__contains="OR-LOCK1").count() == 1
        application.refresh_from_db()
        assert application.status == PermitApplication.Status.RELEASED
        issued_permit.refresh_from_db()
        assert issued_permit.is_paid is True

    def test_farmer_simulate_payment_double_call_releases_once(self, farmer_user, agri_user):
        application, issued_permit = make_releasable_application(agri_user, farmer_user)

        with override_settings(DEBUG=True):
            services.farmer_simulate_payment(application.pk, farmer_user, "gcash")

            with pytest.raises(ValidationError):
                services.farmer_simulate_payment(application.pk, farmer_user, "gcash")

        assert AuditTrail.objects.filter(what_performed__contains="SANDBOX PAYMENT").count() == 1
        application.refresh_from_db()
        assert application.status == PermitApplication.Status.RELEASED
        issued_permit.refresh_from_db()
        assert issued_permit.is_paid is True
