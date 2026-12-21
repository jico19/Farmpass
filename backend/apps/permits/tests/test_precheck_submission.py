import io
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.api.models import AuditTrail, FarmerDocument, Notification, User
from apps.maps.models import Barangay
from apps.ocr.providers import OCRProviderError
from apps.permits.models import (
    OCRValidationResult,
    PermitApplication,
    SubmittedDocument,
    TransportOrigin,
)


def _png_bytes(color=(30, 110, 50)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (20, 20), color=color).save(buf, "PNG")
    return buf.getvalue()


def _png_file(name="doc.png", raw: bytes | None = None, color=(30, 110, 50)):
    return SimpleUploadedFile(name, raw or _png_bytes(color), content_type="image/png")


@pytest.fixture(autouse=True)
def clear_precheck_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def verified_farmer(db):
    user = User.objects.create_user(
        username="precheck_farmer",
        first_name="Juan",
        last_name="Dela Cruz",
        email="precheck_farmer@example.com",
        password="password123",
        role="Farmer",
        phone_no="09171112222",
        verification_status="VERIFIED",
    )
    for doc_type in (
        FarmerDocument.DocumentType.HANDLERS_LICENSE,
        FarmerDocument.DocumentType.TRANSPORT_CARRIER_REG,
    ):
        FarmerDocument.objects.create(
            user=user,
            document_type=doc_type,
            file=f"farmer_licenses/{doc_type}.jpg",
            is_verified=True,
            ocr_status="PROCESSED",
            extracted_data={
                "registration_number": "2025-DARFO-IV-A-001",
                "license_number": "2025-DARFO-IV-A-001",
                "name_of_applicant": "JUAN DELA CRUZ",
                "business_name": "Dela Cruz Hog Farm",
                "address": "Lutucan 1st, Sariaya, Quezon",
                "plate_no": "ABC 123",
                "maker_brand": "ISUZU",
                "body_type": "DROPSIDE",
                "date_of_issuance": "January 1, 2025",
                "date_of_expiration": "December 31, 2099",
            },
            expiration_date=timezone.localdate() + timedelta(days=365),
        )
    return user


@pytest.fixture
def barangays(db):
    b1 = Barangay.objects.create(name="Lutucan 1st")
    b2 = Barangay.objects.create(name="Concepcion")
    return b1, b2


def _build_new_payload(barangay, transport_date, cis_bytes, end_bytes=None, pigs=10, destination="Sariaya Public Market, Sariaya, Quezon"):
    payload = {
        "destination": destination,
        "transport_date": str(transport_date),
        "purpose": "Slaughter",
        "origins[0][barangay]": barangay.id,
        "origins[0][source_farmer_name]": "Pedro Santos",
        "origins[0][source_phone_no]": "09178889999",
        "origins[0][fattener]": pigs,
        "origin_0_cis": _png_file("cis.png", raw=cis_bytes),
    }
    if end_bytes is not None:
        payload["origin_0_endorsement_cert"] = _png_file("endorsement.png", raw=end_bytes)
    return payload


@pytest.mark.django_db
def test_pre_validate_and_create_reject_mismatch_without_touching_db(verified_farmer, barangays):
    lutucan, _ = barangays
    transport_date = timezone.localdate() + timedelta(days=2)
    cis_bytes = _png_bytes((10, 20, 30))

    mismatched_cis = {
        "number_of_animals": 25,
        "barangay": "Concepcion",
        "origin": "Brgy. Concepcion, Sariaya",
        "shipment_date": str(transport_date),
        "destination": "Sariaya Public Market, Sariaya, Quezon",
        "proprietor_name": "Maria Reyes",
    }

    client = APIClient()
    client.force_authenticate(user=verified_farmer)

    with patch("apps.ocr.precheck._extract_tier1_ocrspace", return_value=(mismatched_cis, "ocrspace")), \
         patch("apps.ocr.precheck._extract_tier2_gemini", return_value=(mismatched_cis, "gemini")):
        # 1. Pre-validate endpoint rejects with glanceable issues & 0 DB rows
        res_pre = client.post(
            "/application/pre-validate/",
            _build_new_payload(lutucan, transport_date, cis_bytes),
            format="multipart",
        )
        assert res_pre.status_code == 400
        assert res_pre.data["error"] == "Document mismatch detected"
        assert len(res_pre.data["issues"]) == 1
        issue = res_pre.data["issues"][0]
        assert issue["document_type"] == "cis"
        assert "Lutucan 1st" in issue["document_label"]
        assert set(issue["fields"]) == {"Pig Count", "Barangay", "Shipper / Farmer Name"}

        assert PermitApplication.objects.count() == 0
        assert TransportOrigin.objects.count() == 0
        assert SubmittedDocument.objects.count() == 0
        assert Notification.objects.count() == 0
        assert AuditTrail.objects.count() == 0

        # 2. Direct POST /application/ also rejects without touching DB
        res_create = client.post(
            "/application/",
            _build_new_payload(lutucan, transport_date, cis_bytes),
            format="multipart",
        )
        assert res_create.status_code == 400
        assert res_create.data["error"] == "Document mismatch detected"
        assert PermitApplication.objects.count() == 0
        assert TransportOrigin.objects.count() == 0
        assert SubmittedDocument.objects.count() == 0
        assert Notification.objects.count() == 0


@pytest.mark.django_db(transaction=True)
def test_pre_validate_then_create_reuses_ocr_cache_and_validates_immediately(verified_farmer, barangays):
    lutucan, _ = barangays
    transport_date = timezone.localdate() + timedelta(days=2)
    cis_bytes = _png_bytes((40, 120, 60))

    matching_cis = {
        "number_of_animals": 10,
        "barangay": "Brgy. Lutucan I",
        "origin": "Brgy. Lutucan 1st, Sariaya, Quezon",
        "shipment_date": str(transport_date),
        "destination": "Sariaya Public Market, Sariaya, Quezon",
        "proprietor_name": "JUAN M. DELA CRUZ",
    }

    client = APIClient()
    client.force_authenticate(user=verified_farmer)

    with patch("apps.ocr.precheck._extract_tier1_ocrspace", return_value=(matching_cis, "ocrspace")) as m1, \
         patch("apps.ocr.precheck._extract_tier2_gemini") as m2, \
         patch("apps.permits.services.permit.extract_document_info") as mock_bg_ocr:
        # Step 1: Pre-validate passes and touches zero PermitApplication rows
        res_pre = client.post(
            "/application/pre-validate/",
            _build_new_payload(lutucan, transport_date, cis_bytes),
            format="multipart",
        )
        assert res_pre.status_code == 200
        assert res_pre.data == {"valid": True}
        assert PermitApplication.objects.count() == 0
        assert m1.call_count == 1
        assert m2.call_count == 0

        # Step 2: Create immediately reuses cached OCR (0 new provider calls, 0 bg task enqueues)
        res_create = client.post(
            "/application/",
            _build_new_payload(lutucan, transport_date, cis_bytes),
            format="multipart",
        )
        assert res_create.status_code == 201, res_create.data
        assert m1.call_count == 1
        assert m2.call_count == 0
        assert mock_bg_ocr.enqueue.call_count == 0

        app = PermitApplication.objects.get(pk=res_create.data["id"])
        assert app.status == PermitApplication.Status.OCR_VALIDATED
        cis_doc = SubmittedDocument.objects.get(origin__application=app, document_type="cis")
        assert cis_doc.ocr.status == OCRValidationResult.ValidationStatus.PASSED
        assert cis_doc.ocr.extracted_field["number_of_animals"] == 10


@pytest.mark.django_db
def test_create_fails_open_when_ocr_unavailable(verified_farmer, barangays):
    lutucan, _ = barangays
    transport_date = timezone.localdate() + timedelta(days=2)
    cis_bytes = _png_bytes((90, 90, 90))

    client = APIClient()
    client.force_authenticate(user=verified_farmer)

    with patch("apps.ocr.precheck._extract_tier1_ocrspace", side_effect=OCRProviderError("down")), \
         patch("apps.ocr.precheck._extract_tier2_gemini", side_effect=OCRProviderError("down")):
        res = client.post(
            "/application/",
            _build_new_payload(lutucan, transport_date, cis_bytes),
            format="multipart",
        )
        assert res.status_code == 201
        assert PermitApplication.objects.count() == 1


@pytest.mark.django_db
def test_resubmit_and_edit_reject_mismatch_without_mutating_db(verified_farmer, barangays):
    lutucan, concepcion = barangays
    transport_date = timezone.localdate() + timedelta(days=3)

    app = PermitApplication.objects.create(
        farmer=verified_farmer,
        destination="Sariaya Public Market, Sariaya, Quezon",
        transport_date=transport_date,
        purpose="Slaughter",
        status=PermitApplication.Status.OCR_VALIDATED,
    )
    origin = TransportOrigin.objects.create(
        application=app,
        barangay=lutucan,
        source_farmer_name="Pedro Santos",
        source_phone_no="09178889999",
        fattener=10,
        number_of_pigs=10,
    )
    cis_doc = SubmittedDocument.objects.create(
        origin=origin,
        document_type="cis",
        file=_png_file("orig_cis.png", color=(10, 50, 10)),
    )
    OCRValidationResult.objects.create(
        document=cis_doc,
        status=OCRValidationResult.ValidationStatus.PASSED,
        extracted_field={
            "number_of_animals": 10,
            "barangay": "Lutucan 1st",
            "shipment_date": str(transport_date),
            "destination": "Sariaya Public Market, Sariaya, Quezon",
            "proprietor_name": "Juan Dela Cruz",
        },
        remarks={"general": "Passed"},
        provider="ocrspace",
    )

    client = APIClient()
    client.force_authenticate(user=verified_farmer)

    # 1. Edit pig count to 25 without updating CIS -> rejected against existing CIS OCR, DB untouched
    res_edit = client.post(
        f"/application/{app.id}/edit/",
        {
            "destination": app.destination,
            "transport_date": str(transport_date),
            "purpose": app.purpose,
            "origins[0][id]": origin.id,
            "origins[0][barangay]": lutucan.id,
            "origins[0][source_farmer_name]": "Pedro Santos",
            "origins[0][source_phone_no]": "09178889999",
            "origins[0][fattener]": 25,
        },
        format="multipart",
    )
    assert res_edit.status_code == 400
    assert res_edit.data["error"] == "Document mismatch detected"
    assert "Pig Count" in res_edit.data["issues"][0]["fields"]

    origin.refresh_from_db()
    app.refresh_from_db()
    assert origin.number_of_pigs == 10
    assert app.status == PermitApplication.Status.OCR_VALIDATED

    # 2. Pre-validate for existing application also flags the conflict without mutating DB
    res_pre_existing = client.post(
        "/application/pre-validate/",
        {
            "application_id": app.id,
            "destination": app.destination,
            "transport_date": str(transport_date),
            "purpose": app.purpose,
            "origins[0][id]": origin.id,
            "origins[0][barangay]": concepcion.id,
            "origins[0][source_farmer_name]": "Pedro Santos",
            "origins[0][source_phone_no]": "09178889999",
            "origins[0][fattener]": 10,
        },
        format="multipart",
    )
    assert res_pre_existing.status_code == 400
    assert "Barangay" in res_pre_existing.data["issues"][0]["fields"]
    origin.refresh_from_db()
    assert origin.barangay_id == lutucan.id

    # 3. Resubmit with a mismatched replacement CIS file -> rejected, status remains RESUBMISSION
    app.status = PermitApplication.Status.RESUBMISSION
    app.save(update_fields=["status"])

    bad_replacement_cis = {
        "number_of_animals": 99,
        "barangay": "Lutucan 1st",
        "shipment_date": str(transport_date),
        "destination": "Sariaya Public Market, Sariaya, Quezon",
        "proprietor_name": "Juan Dela Cruz",
    }
    with patch("apps.ocr.precheck._extract_tier1_ocrspace", return_value=(bad_replacement_cis, "ocrspace")), \
         patch("apps.ocr.precheck._extract_tier2_gemini", return_value=(bad_replacement_cis, "gemini")):
        res_resubmit = client.post(
            f"/application/{app.id}/resubmit/",
            {
                "destination": app.destination,
                "transport_date": str(transport_date),
                "purpose": app.purpose,
                "origins[0][id]": origin.id,
                "origins[0][barangay]": lutucan.id,
                "origins[0][source_farmer_name]": "Pedro Santos",
                "origins[0][source_phone_no]": "09178889999",
                "origins[0][fattener]": 10,
                f"origin_{origin.id}_cis": _png_file("bad_cis.png", color=(200, 10, 10)),
            },
            format="multipart",
        )
    assert res_resubmit.status_code == 400
    assert "Pig Count" in res_resubmit.data["issues"][0]["fields"]
    app.refresh_from_db()
    assert app.status == PermitApplication.Status.RESUBMISSION
