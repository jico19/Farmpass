from datetime import date, datetime, timezone as dt_timezone
import uuid

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.documents.tests.test_permit_pdf import pdf_text
from apps.inspector.models import InspectorLogs
from apps.maps.models import Barangay, HogSurvey
from apps.payment.models import PaymentHistory
from apps.permits.models import IssuedPermit, PermitApplication, TransportOrigin

User = get_user_model()

FORBIDDEN_MEMO_STRINGS = [
    "MEMORANDUM FOR",
    "ACCOMPLISHMENT REPORT",
    "Copy Furnished",
    "Prepared by:",
    "Certified Correct:",
    "Approved by:",
    "HON. MARCELO P. GAYETA",
    "GLORIA M. VALBUENA",
]


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def agri_user(db):
    return User.objects.create_user(
        username="agriofficer",
        first_name="Maria",
        last_name="Santos",
        password="password",
        role="Agri",
        phone_no="09333333333",
    )


@pytest.fixture
def farmer_user(db):
    return User.objects.create_user(
        username="farmeruser",
        first_name="Juan",
        last_name="Dela Cruz",
        password="password",
        role="Farmer",
        phone_no="09444444444",
    )


@pytest.fixture
def inspector_user(db):
    return User.objects.create_user(
        username="inspector_one",
        first_name="Mario",
        last_name="Reyes",
        password="password",
        role="Inspector",
        phone_no="09555555555",
    )


@pytest.mark.django_db
class TestStatisticalReports:
    @pytest.mark.parametrize(
        "report_type",
        [
            "permit_issuance",
            "barangay_distribution",
            "inspector_logs",
            "revenue_collection",
        ],
    )
    def test_agri_can_get_statistical_report_draft_without_memo_envelope(
        self, api_client, agri_user, report_type
    ):
        api_client.force_authenticate(user=agri_user)
        response = api_client.get(
            f"/report/draft/?report_type={report_type}&start_date=2026-01-01&end_date=2026-03-01"
        )
        assert response.status_code == 200
        data = response.json()
        assert data["report_type"] == report_type
        assert "transmittal" not in data
        assert "signatories" not in data
        assert "copy_furnished" not in data
        assert "kpis" in data and len(data["kpis"]) >= 4
        assert "charts" in data and len(data["charts"]) >= 2
        assert "tables" in data and len(data["tables"]) >= 2
        assert "methodology" in data

    def test_farmer_cannot_access_draft_report(self, api_client, farmer_user):
        api_client.force_authenticate(user=farmer_user)
        response = api_client.get(
            "/report/draft/?report_type=permit_issuance&start_date=2026-01-01&end_date=2026-03-01"
        )
        assert response.status_code == 403

    @pytest.mark.parametrize(
        "report_type,slug",
        [
            ("permit_issuance", "permit-issuance"),
            ("barangay_distribution", "barangay-distribution"),
            ("inspector_logs", "inspector-logs"),
            ("revenue_collection", "revenue-collection"),
        ],
    )
    def test_all_four_pdf_and_csv_endpoints_succeed_and_omit_memo_format(
        self, api_client, agri_user, report_type, slug
    ):
        api_client.force_authenticate(user=agri_user)

        pdf_res = api_client.get(
            f"/report/{slug}/pdf/?start_date=2026-01-01&end_date=2026-03-01"
        )
        assert pdf_res.status_code == 200
        assert pdf_res["Content-Type"] == "application/pdf"
        raw_pdf = b"".join(pdf_res.streaming_content)
        assert raw_pdf.startswith(b"%PDF-")
        extracted = pdf_text(raw_pdf)
        for forbidden in FORBIDDEN_MEMO_STRINGS:
            assert forbidden not in extracted
        assert "Page 1 of" in extracted

        csv_res = api_client.get(
            f"/report/{slug}/csv/?start_date=2026-01-01&end_date=2026-03-01"
        )
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res["Content-Type"]
        assert csv_res.content.startswith(b"\xef\xbb\xbf")

    def test_export_formal_pdf_preserves_reviewed_narrative_without_memo_chrome(
        self, api_client, agri_user
    ):
        api_client.force_authenticate(user=agri_user)
        draft_res = api_client.get(
            "/report/draft/?report_type=permit_issuance&start_date=2026-01-01&end_date=2026-03-01"
        )
        payload = draft_res.json()
        payload["executive_summary"] = "Custom reviewed statistical executive summary."
        payload["recommendations"] = ["Custom evidence-backed action item."]

        export_res = api_client.post(
            "/report/export-formal-pdf/", data=payload, format="json"
        )
        assert export_res.status_code == 200
        assert export_res["Content-Type"] == "application/pdf"
        raw_pdf = b"".join(export_res.streaming_content)
        extracted = pdf_text(raw_pdf)
        assert "Custom reviewed statistical executive summary." in extracted
        assert "Custom evidence-backed action item." in extracted
        for forbidden in FORBIDDEN_MEMO_STRINGS:
            assert forbidden not in extracted

    def test_barangay_distribution_includes_complete_rankings_beyond_top_five(
        self, api_client, agri_user, farmer_user
    ):
        # Create 7 distinct barangays with issued permits so we prove no top-5 truncation occurs
        for idx in range(1, 8):
            brgy = Barangay.objects.create(name=f"Test Barangay {idx}")
            HogSurvey.objects.create(
                barangay=brgy,
                fattener=100,
                total_pigs=100,
                survey_date=date(2026, 2, 1),
            )
            app = PermitApplication.objects.create(
                farmer=farmer_user,
                status=PermitApplication.Status.RELEASED,
                destination="Lucena City",
                transport_date=date(2026, 2, 15),
            )
            TransportOrigin.objects.create(
                application=app, barangay=brgy, fattener=idx * 5
            )
            permit = IssuedPermit.objects.create(
                permit_number=f"P2026BRGY00{idx}",
                application=app,
                qr_token=str(uuid.uuid4()),
                is_paid=True,
                permit_fee=150,
                valid_until=date(2026, 2, 17),
            )
            IssuedPermit.objects.filter(pk=permit.pk).update(date_issued=date(2026, 2, 14))

        api_client.force_authenticate(user=agri_user)
        res = api_client.get(
            "/report/draft/?report_type=barangay_distribution&start_date=2026-02-01&end_date=2026-02-28"
        )
        assert res.status_code == 200
        data = res.json()
        ranking_table = next(t for t in data["tables"] if t["id"] == "barangay_rankings")
        assert len(ranking_table["rows"]) == 7
        assert ranking_table["totals_row"]["heads"] == "140"

    def test_field_inspection_report_computes_coverage_and_unverified_exceptions(
        self, api_client, agri_user, farmer_user, inspector_user
    ):
        brgy = Barangay.objects.create(name="Lutucan Malabag")

        # 1 verified permit, 1 unverified permit
        app_checked = PermitApplication.objects.create(
            farmer=farmer_user,
            status=PermitApplication.Status.RELEASED,
            destination="Batangas City",
            transport_date=date(2026, 2, 10),
            is_checked=True,
        )
        TransportOrigin.objects.create(application=app_checked, barangay=brgy, fattener=20)
        p_checked = IssuedPermit.objects.create(
            permit_number="P2026INSP0001",
            application=app_checked,
            qr_token=str(uuid.uuid4()),
            is_paid=True,
            permit_fee=150,
            valid_until=date(2026, 2, 12),
        )
        IssuedPermit.objects.filter(pk=p_checked.pk).update(date_issued=date(2026, 2, 10))
        log = InspectorLogs.objects.create(
            inspector=inspector_user,
            application=app_checked,
            notes="Scanned at Lutucan Checkpoint. Verified 20 swine.",
            lat=13.9612,
            longi=121.5261,
        )
        InspectorLogs.objects.filter(pk=log.pk).update(
            scanned_at=datetime(2026, 2, 10, 14, 30, tzinfo=dt_timezone.utc)
        )

        app_unchecked = PermitApplication.objects.create(
            farmer=farmer_user,
            status=PermitApplication.Status.RELEASED,
            destination="Candelaria",
            transport_date=date(2026, 2, 11),
            is_checked=False,
        )
        TransportOrigin.objects.create(application=app_unchecked, barangay=brgy, fattener=10)
        p_unchecked = IssuedPermit.objects.create(
            permit_number="P2026INSP0002",
            application=app_unchecked,
            qr_token=str(uuid.uuid4()),
            is_paid=True,
            permit_fee=150,
            valid_until=date(2026, 2, 13),
        )
        IssuedPermit.objects.filter(pk=p_unchecked.pk).update(date_issued=date(2026, 2, 11))

        api_client.force_authenticate(user=agri_user)
        res = api_client.get(
            "/report/draft/?report_type=inspector_logs&start_date=2026-02-01&end_date=2026-02-28"
        )
        assert res.status_code == 200
        data = res.json()
        kpis = {k["label"]: k["value"] for k in data["kpis"]}
        assert kpis["Total QR Inspections"] == "1"
        assert kpis["Verification Coverage"] == "50.0%"
        assert kpis["Unverified Permits"] == "1"
        assert kpis["Failed QR Attempts"] == "Not Tracked"

        cp_table = next(t for t in data["tables"] if t["id"] == "checkpoints")
        assert cp_table["rows"][0]["checkpoint"] == "Lutucan Checkpoint"

    def test_revenue_report_counts_confirmed_and_success_by_confirmed_at(
        self, api_client, agri_user, farmer_user
    ):
        # Created in Jan, confirmed in Feb -> must appear in Feb revenue report
        app1 = PermitApplication.objects.create(
            farmer=farmer_user,
            status=PermitApplication.Status.RELEASED,
            destination="Lucena",
            transport_date=date(2026, 2, 10),
        )
        permit1 = IssuedPermit.objects.create(
            permit_number=uuid.uuid4().hex[:13].upper(),
            application=app1,
            qr_token=str(uuid.uuid4()),
            is_paid=True,
            permit_fee=250,
            valid_until=date(2026, 2, 13),
        )
        ph1 = PaymentHistory.objects.create(
            issued_permit=permit1,
            status=PaymentHistory.Status.CONFIRMED,
            method=PaymentHistory.Method.GCASH,
            amount=250,
            or_number="1234567",
            confirmed_at=datetime(2026, 2, 10, 10, 0, tzinfo=dt_timezone.utc),
        )
        PaymentHistory.objects.filter(pk=ph1.pk).update(
            created_at=datetime(2026, 1, 28, 10, 0, tzinfo=dt_timezone.utc)
        )

        api_client.force_authenticate(user=agri_user)
        res = api_client.get(
            "/report/draft/?report_type=revenue_collection&start_date=2026-02-01&end_date=2026-02-28"
        )
        assert res.status_code == 200
        data = res.json()
        kpis = {k["label"]: k["value"] for k in data["kpis"]}
        assert kpis["Total Revenue Collected"] == "PHP 250.00"
        assert kpis["Digital Channel Share"] == "100.0%"
        assert kpis["OR Issuance Coverage"] == "100.0%"
