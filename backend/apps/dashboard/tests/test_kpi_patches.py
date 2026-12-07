"""Targeted tests for Audit Trail stats, Payment filter/stats alignment, and Application summary."""
import uuid
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.api.models import AuditTrail, User
from apps.payment.models import PaymentHistory
from apps.permits.models import IssuedPermit, PermitApplication


_phone_counter = 1000


def _make_user(username, role):
    global _phone_counter
    _phone_counter += 1
    return User.objects.create_user(
        username=username,
        password="password",
        role=role,
        phone_no=f"0917000{_phone_counter}",
    )


@pytest.mark.django_db
class TestAuditTrailStats:
    def test_stats_aggregates_entire_dataset_not_current_page_and_scopes_by_role(self):
        agri = _make_user("audit_agri", "Agri")
        farmer = _make_user("audit_farmer", "Farmer")
        now = timezone.now()
        yesterday = now - timedelta(days=1)

        # Create 20 records (> 15-row page size): 12 today (10 Permits & Releases, 2 System), 8 yesterday
        for i in range(10):
            AuditTrail.objects.create(
                who_performed=agri,
                what_performed=f"Permit #{i} approved and released",
                when_performed=now,
            )
        for i in range(2):
            AuditTrail.objects.create(
                who_performed=None,
                what_performed=f"System rejected payment #{i}",
                when_performed=now,
            )
        for i in range(8):
            AuditTrail.objects.create(
                who_performed=farmer,
                what_performed=f"Farmer submitted application #{i}",
                when_performed=yesterday,
            )

        client = APIClient()
        client.force_authenticate(user=agri)
        res = client.get("/audit-trail/stats/")
        assert res.status_code == 200
        assert res.data["total"] == 20
        assert res.data["today"] == 12
        assert res.data["actors"] == 3  # agri, farmer, System (NULL)
        assert res.data["top_category"] == "Permits & Releases"

        # Farmer only sees own logs
        client.force_authenticate(user=farmer)
        farmer_res = client.get("/audit-trail/stats/")
        assert farmer_res.status_code == 200
        assert farmer_res.data["total"] == 8
        assert farmer_res.data["today"] == 0
        assert farmer_res.data["actors"] == 1
        assert farmer_res.data["top_category"] == "Submissions & Requests"


@pytest.mark.django_db
class TestPaymentFiltersAndStats:
    def test_multi_status_and_multi_method_filters_and_confirmed_at_today_stats(self):
        agri = _make_user("pay_agri", "Agri")
        farmer = _make_user("pay_farmer", "Farmer")
        today = timezone.localdate()
        now = timezone.now()
        yesterday = now - timedelta(days=1)

        def make_payment(status_val, method_val, amount=150, created_at=None, confirmed_at=None):
            app = PermitApplication.objects.create(
                farmer=farmer,
                status=PermitApplication.Status.RELEASED,
                destination="Manila",
                transport_date=today,
            )
            permit = IssuedPermit.objects.create(
                permit_number=uuid.uuid4().hex[:13].upper(),
                application=app,
                qr_token=str(uuid.uuid4()),
                is_paid=(status_val in [PaymentHistory.Status.SUCCESS, PaymentHistory.Status.CONFIRMED]),
                permit_fee=amount,
                valid_until=today + timedelta(days=3),
            )
            ph = PaymentHistory.objects.create(
                issued_permit=permit,
                status=status_val,
                method=method_val,
                amount=amount,
                confirmed_at=confirmed_at,
            )
            if created_at is not None:
                PaymentHistory.objects.filter(pk=ph.pk).update(created_at=created_at)
            return ph

        # Created yesterday, confirmed today -> should count in today_collected / today_cleared
        make_payment(PaymentHistory.Status.SUCCESS, PaymentHistory.Method.GCASH, amount=150, created_at=yesterday, confirmed_at=now)
        # Confirmed yesterday -> should NOT count in today_collected
        make_payment(PaymentHistory.Status.CONFIRMED, PaymentHistory.Method.QRPH, amount=200, created_at=yesterday, confirmed_at=yesterday)
        # Pending payment
        make_payment(PaymentHistory.Status.PENDING, PaymentHistory.Method.ONLINE, amount=150, created_at=now, confirmed_at=None)

        client = APIClient()
        client.force_authenticate(user=agri)

        stats_res = client.get("/payment/stats/")
        assert stats_res.status_code == 200
        assert stats_res.data["total_cleared"] == 2
        assert stats_res.data["total_collected"] == 350
        assert stats_res.data["today_cleared"] == 1
        assert stats_res.data["today_collected"] == 150
        assert stats_res.data["digital_count"] == 2
        assert stats_res.data["pending_count"] == 1

        # Multi-status filter matches Cleared Transactions card
        cleared_res = client.get("/payment/?status=SUCCESS,CONFIRMED")
        assert cleared_res.status_code == 200
        assert cleared_res.data["count"] == 2

        # Multi-method + cleared status matches Digital Gateways card
        digital_res = client.get("/payment/?status=SUCCESS,CONFIRMED&method=ONLINE,qrph,gcash,card,paymaya")
        assert digital_res.status_code == 200
        assert digital_res.data["count"] == 2


@pytest.mark.django_db
class TestApplicationSummaryAndActiveOnlyFilter:
    def test_summary_and_active_only_match_canonical_rules(self):
        agri = _make_user("sum_agri", "Agri")
        farmer = _make_user("sum_farmer", "Farmer")
        today = timezone.localdate()

        def make_app(st, is_checked=False, valid_until=None, is_paid=False):
            app = PermitApplication.objects.create(
                farmer=farmer,
                status=st,
                is_checked=is_checked,
                destination="Lucena",
                transport_date=today,
            )
            if valid_until is not None:
                IssuedPermit.objects.create(
                    permit_number=uuid.uuid4().hex[:13].upper(),
                    application=app,
                    qr_token=str(uuid.uuid4()),
                    is_paid=is_paid,
                    valid_until=valid_until,
                )
            return app

        make_app(PermitApplication.Status.SUBMITTED)
        make_app(PermitApplication.Status.FORWARDED_TO_OPV)
        make_app(PermitApplication.Status.OPV_REJECTED)
        make_app(PermitApplication.Status.OPV_VALIDATED)
        make_app(PermitApplication.Status.PAYMENT_PENDING)
        active_app = make_app(PermitApplication.Status.RELEASED, is_checked=False, valid_until=today + timedelta(days=2), is_paid=True)
        make_app(PermitApplication.Status.RELEASED, is_checked=True, valid_until=today + timedelta(days=2), is_paid=True)
        make_app(PermitApplication.Status.RELEASED, is_checked=False, valid_until=today - timedelta(days=1), is_paid=True)

        client = APIClient()
        client.force_authenticate(user=agri)
        agri_res = client.get("/application/summary/")
        assert agri_res.status_code == 200
        assert agri_res.data["total"] == 8
        assert agri_res.data["needs_review"] == 1
        assert agri_res.data["at_opv"] == 1  # Excludes OPV_REJECTED
        assert agri_res.data["opv_approved"] == 1
        assert agri_res.data["ready_for_permit"] == 3

        client.force_authenticate(user=farmer)
        farmer_res = client.get("/application/summary/")
        assert farmer_res.status_code == 200
        assert farmer_res.data["total"] == 8
        assert farmer_res.data["active_permits"] == 1
        assert farmer_res.data["waiting_for_farmer"] == 2  # PAYMENT_PENDING + OPV_REJECTED

        active_list_res = client.get("/application/?active_only=true")
        assert active_list_res.status_code == 200
        assert active_list_res.data["count"] == 1
        assert active_list_res.data["results"][0]["id"] == active_app.id
