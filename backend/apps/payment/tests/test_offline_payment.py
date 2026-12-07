"""Verify walk-in / offline payment options are removed and GCash is cleanly typed."""
import pytest
from django.urls import NoReverseMatch, reverse

from apps.payment.models import PaymentHistory
from apps.permits.models import IssuedPermit


@pytest.mark.django_db
class TestOfflinePaymentRemoved:
    def test_confirm_offline_payment_route_is_removed(self, api_client, agri, payment_pending_application):
        with pytest.raises(NoReverseMatch):
            reverse("payment-confirm-offline-payment", kwargs={"pk": payment_pending_application.pk})

        api_client.force_authenticate(user=agri)
        response = api_client.post(
            f"/payment/{payment_pending_application.pk}/confirm_offline_payment/",
            {"or_number": "1234567"},
        )
        assert response.status_code == 404

    def test_payment_method_choices_exclude_offline(self):
        assert not hasattr(PaymentHistory.Method, "OFFLINE")
        assert PaymentHistory.Method.GCASH == "gcash"
        assert not hasattr(IssuedPermit.PaymentMethodChoices, "OFFLINE")
        assert IssuedPermit.PaymentMethodChoices.ONLINE == "ONLINE"
