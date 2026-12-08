import uuid
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.api.models import AuditTrail, User
from apps.payment.models import PaymentHistory
from apps.permits.models import IssuedPermit, PermitApplication


@pytest.mark.django_db
class TestAuditTrailFilters:
    def setup_method(self):
        self.agri = User.objects.create_user(
            username="agri_filter_tester",
            password="password123",
            first_name="Maria",
            last_name="Santos",
            role="Agri",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.agri)

        now = timezone.now()
        self.hog_added = AuditTrail.objects.create(
            who_performed=self.agri,
            what_performed="[HOG SURVEY ADDED] - Survey for Barangay Lutucan (Total: 12 pigs) submitted successfully.",
            when_performed=now,
        )
        self.hog_updated = AuditTrail.objects.create(
            who_performed=self.agri,
            what_performed="[HOG SURVEY UPDATED] - Survey for Barangay Lutucan (Total: 15 pigs) updated successfully.",
            when_performed=now - timedelta(days=3),
        )
        self.ocr_correction = AuditTrail.objects.create(
            who_performed=self.agri,
            what_performed="[OCR DATA CORRECTION]- Agri Officer manually corrected data fields for Document #1 issued for Application #99.",
            when_performed=now - timedelta(days=2),
        )
        self.cancelled = AuditTrail.objects.create(
            who_performed=self.agri,
            what_performed="[APPLICATION CANCELLED] - Application #99 was cancelled by farmer.",
            when_performed=now - timedelta(days=2),
        )
        self.failed_scan = AuditTrail.objects.create(
            who_performed=self.agri,
            what_performed="[FIELD INSPECTION] - Security QR Code scan failed for Application #99. Result: NOT_RELEASED.",
            when_performed=now - timedelta(days=2),
        )
        self.signatory_updated = AuditTrail.objects.create(
            who_performed=self.agri,
            what_performed="[SIGNATORY UPDATED] - Engr. Juan Reyes updated as Municipal Agriculturist.",
            when_performed=now - timedelta(days=40),
        )

    def test_census_category_captures_hog_survey_added_and_updated(self):
        resp = self.client.get("/audit-trail/", {"category": "census"})
        assert resp.status_code == 200
        ids = {row["id"] for row in resp.data["results"]}
        assert ids == {self.hog_added.id, self.hog_updated.id}
        assert all(row["category"] == "census" for row in resp.data["results"])

    def test_overrides_rejections_and_admin_categories_not_hijacked(self):
        ov_resp = self.client.get("/audit-trail/", {"category": "overrides"})
        assert {r["id"] for r in ov_resp.data["results"]} == {self.ocr_correction.id}

        rej_resp = self.client.get("/audit-trail/", {"category": "rejections"})
        assert {r["id"] for r in rej_resp.data["results"]} == {self.cancelled.id, self.failed_scan.id}

        adm_resp = self.client.get("/audit-trail/", {"category": "admin"})
        assert {r["id"] for r in adm_resp.data["results"]} == {self.signatory_updated.id}

    def test_search_and_date_range_server_side(self):
        # Search by actor full name
        resp = self.client.get("/audit-trail/", {"search": "Maria Santos", "category": "census"})
        assert resp.status_code == 200
        assert resp.data["count"] == 2

        # Search by exact log ID
        id_resp = self.client.get("/audit-trail/", {"search": str(self.hog_added.id)})
        assert [r["id"] for r in id_resp.data["results"]] == [self.hog_added.id]

        # Date range presets
        today_resp = self.client.get("/audit-trail/", {"date_range": "today"})
        assert [r["id"] for r in today_resp.data["results"]] == [self.hog_added.id]

        week_resp = self.client.get("/audit-trail/", {"date_range": "7days"})
        week_ids = {r["id"] for r in week_resp.data["results"]}
        assert self.hog_added.id in week_ids
        assert self.hog_updated.id in week_ids
        assert self.signatory_updated.id not in week_ids

    def test_stats_uses_shared_category_classifier(self):
        resp = self.client.get("/audit-trail/stats/")
        assert resp.status_code == 200
        assert resp.data["total"] == 6
        assert resp.data["today"] == 1
        assert resp.data["top_category"] in {"Census & Geospatial", "Rejections & Flags"}


@pytest.mark.django_db
class TestUserPaymentPermitFilters:
    def setup_method(self):
        self.agri = User.objects.create_user(
            username="agri_search_tester",
            password="password123",
            first_name="Elena",
            last_name="Cruz",
            role="Agri",
        )
        self.farmer = User.objects.create_user(
            username="farmer_jdc",
            password="password123",
            first_name="Juan",
            last_name="Dela Cruz",
            phone_no="09171234567",
            address="Purok 4, Sitio Maligaya, Sariaya",
            role="Farmer",
            verification_status=User.VerificationStatus.VERIFIED,
        )
        self.other_farmer = User.objects.create_user(
            username="farmer_other",
            password="password123",
            first_name="Pedro",
            last_name="Penduko",
            phone_no="09989990000",
            address="Poblacion 1",
            role="Farmer",
            verification_status=User.VerificationStatus.UNVERIFIED,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.agri)

    def test_user_filter_matches_address_full_name_and_partial_encrypted_phone(self):
        for query in ["Sitio Maligaya", "Juan Dela Cruz", "0917", "4567"]:
            resp = self.client.get("/user/", {"role": "Farmer", "search": query})
            assert resp.status_code == 200
            usernames = [u["username"] for u in resp.data["results"]]
            assert usernames == ["farmer_jdc"], f"Expected farmer_jdc for search={query!r}, got {usernames}"

        ver_resp = self.client.get("/user/", {"role": "Farmer", "verification_status": "VERIFIED"})
        assert [u["username"] for u in ver_resp.data["results"]] == ["farmer_jdc"]

    def test_payment_and_permit_filters(self):
        app = PermitApplication.objects.create(
            farmer=self.farmer,
            destination="Lucena City",
            transport_date=timezone.localdate(),
            purpose="Market",
            status=PermitApplication.Status.RELEASED,
        )
        permit = IssuedPermit.objects.create(
            permit_number="LP2026TEST001",
            application=app,
            issued_by=self.agri,
            qr_token=str(uuid.uuid4()),
            permit_fee=200,
            is_paid=True,
        )
        payment = PaymentHistory.objects.create(
            issued_permit=permit,
            amount=200,
            method=PaymentHistory.Method.QRPH,
            status=PaymentHistory.Status.CONFIRMED,
            or_number="OR-2026-0001",
        )
        old_date = timezone.now() - timedelta(days=15)
        PaymentHistory.objects.filter(pk=payment.pk).update(created_at=old_date)

        # Permit full-name search
        app_resp = self.client.get("/application/", {"search": "Juan Dela Cruz"})
        assert app_resp.status_code == 200
        assert [a["application_id"] for a in app_resp.data["results"]] == [app.application_id]

        # Payment lowercase #trx- search
        trx_resp = self.client.get("/payment/", {"search": f"#trx-{payment.id}"})
        assert trx_resp.status_code == 200
        assert [p["id"] for p in trx_resp.data["results"]] == [payment.id]

        # Payment full-name search
        name_resp = self.client.get("/payment/", {"search": "Juan Dela Cruz"})
        assert [p["id"] for p in name_resp.data["results"]] == [payment.id]

        # Single-bound start_date (excludes 15-day-old payment)
        today_str = timezone.localdate().isoformat()
        start_only = self.client.get("/payment/", {"start_date": today_str})
        assert start_only.status_code == 200
        assert start_only.data["count"] == 0

        # Single-bound end_date (includes 15-day-old payment)
        end_only = self.client.get("/payment/", {"end_date": today_str})
        assert end_only.status_code == 200
        assert [p["id"] for p in end_only.data["results"]] == [payment.id]
