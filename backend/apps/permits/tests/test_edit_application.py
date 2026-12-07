import io
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.api.models import AuditTrail, Notification, User
from apps.maps.models import Barangay
from apps.permits.models import (
    OCRValidationResult,
    PermitApplication,
    SubmittedDocument,
    TransportOrigin,
)


def _png_upload(name="doc.png", color=(20, 120, 40)):
    buffer = io.BytesIO()
    Image.new("RGB", (10, 10), color=color).save(buffer, "png")
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/png")


@pytest.fixture
def edit_fixture(db):
    farmer = User.objects.create_user(
        username="edit-farmer",
        password="pw",
        role="Farmer",
        email="edit-farmer@example.com",
        phone_no="09171234567",
    )
    other_farmer = User.objects.create_user(
        username="other-edit-farmer",
        password="pw",
        role="Farmer",
        email="other-edit-farmer@example.com",
        phone_no="09171234568",
    )
    agri = User.objects.create_user(
        username="edit-agri",
        password="pw",
        role="Agri",
        email="edit-agri@example.com",
        phone_no="09171234569",
    )
    barangay = Barangay.objects.create(name="Lutucan 1st", latitude=13.96, longitude=121.52)

    app = PermitApplication.objects.create(
        farmer=farmer,
        destination="Sariaya Public Market, Sariaya, Quezon",
        transport_date=timezone.localdate() + timedelta(days=3),
        purpose="Market / Sale",
        status=PermitApplication.Status.OCR_VALIDATED,
    )
    origin = TransportOrigin.objects.create(
        application=app,
        barangay=barangay,
        source_farmer_name="Juan Dela Cruz",
        source_phone_no="09179998888",
        fattener=10,
        number_of_pigs=10,
    )
    docs = [
        SubmittedDocument.objects.create(origin=origin, document_type="handlers_license", file=_png_upload("hl.png")),
        SubmittedDocument.objects.create(origin=origin, document_type="transport_carrier_reg", file=_png_upload("tcr.png")),
        SubmittedDocument.objects.create(origin=origin, document_type="cis", file=_png_upload("cis.png")),
    ]
    for doc in docs:
        doc.reviewed_by = agri
        doc.reviewed_at = timezone.now()
        doc.reviewed_sha256 = doc.sha256
        doc.save(update_fields=["reviewed_by", "reviewed_at", "reviewed_sha256"])
        OCRValidationResult.objects.create(
            document=doc,
            status="PASSED",
            extracted_field={"number_of_animals": 10},
            remarks={"general": "Passed"},
            provider="ocrspace",
        )

    return {
        "farmer": farmer,
        "other_farmer": other_farmer,
        "agri": agri,
        "barangay": barangay,
        "app": app,
        "origin": origin,
        "docs": docs,
    }


@pytest.mark.django_db(transaction=True)
def test_edit_pig_count_resets_status_clears_reviews_and_reruns_ocr(edit_fixture):
    farmer = edit_fixture["farmer"]
    agri = edit_fixture["agri"]
    app = edit_fixture["app"]
    origin = edit_fixture["origin"]
    barangay = edit_fixture["barangay"]
    expected_doc_ids = {d.id for d in edit_fixture["docs"]}

    client = APIClient()
    client.force_authenticate(user=farmer)

    with patch("apps.ocr.tasks.extract_document_info") as mock_task:
        res = client.post(
            f"/application/{app.id}/edit/",
            {
                "destination": app.destination,
                "transport_date": str(app.transport_date),
                "purpose": app.purpose,
                "origins[0][id]": origin.id,
                "origins[0][barangay]": barangay.id,
                "origins[0][source_farmer_name]": "Juan Dela Cruz",
                "origins[0][source_phone_no]": "09179998888",
                "origins[0][inahin]": 5,
                "origins[0][barako]": 0,
                "origins[0][fattener]": 20,
                "origins[0][grower]": 0,
                "origins[0][bulaw]": 0,
                "origins[0][starter]": 0,
            },
            format="multipart",
        )

    assert res.status_code == 200, res.data
    app.refresh_from_db()
    origin.refresh_from_db()

    assert app.status == PermitApplication.Status.SUBMITTED
    assert origin.inahin == 5
    assert origin.fattener == 20
    assert origin.number_of_pigs == 25

    # All prior OCR results cleared and re-enqueued for mandatory OCR re-run
    assert OCRValidationResult.objects.filter(document__origin__application=app).count() == 0
    enqueued_ids = {call.args[0] for call in mock_task.enqueue.call_args_list}
    assert enqueued_ids == expected_doc_ids

    # All prior review stamps invalidated so MAO must re-review
    for doc in SubmittedDocument.objects.filter(origin__application=app):
        assert doc.reviewed_by is None
        assert doc.reviewed_at is None
        assert doc.reviewed_sha256 == ""

    assert AuditTrail.objects.filter(
        who_performed=farmer,
        what_performed__contains="[APPLICATION EDITED]",
    ).exists()
    assert Notification.objects.filter(recipient=agri, title="Application Edited by Farmer").exists()


@pytest.mark.django_db
def test_edit_outside_sariaya_requires_endorsement_cert(edit_fixture):
    farmer = edit_fixture["farmer"]
    app = edit_fixture["app"]
    origin = edit_fixture["origin"]
    barangay = edit_fixture["barangay"]

    client = APIClient()
    client.force_authenticate(user=farmer)

    res = client.post(
        f"/application/{app.id}/edit/",
        {
            "destination": "Lucena City Slaughterhouse, Lucena, Quezon",
            "transport_date": str(app.transport_date),
            "purpose": app.purpose,
            "origins[0][id]": origin.id,
            "origins[0][barangay]": barangay.id,
            "origins[0][source_farmer_name]": "Juan Dela Cruz",
            "origins[0][source_phone_no]": "09179998888",
            "origins[0][fattener]": 10,
        },
        format="multipart",
    )

    assert res.status_code == 400
    assert "Endorsement" in str(res.data)


@pytest.mark.django_db
def test_edit_blocked_after_forwarded_to_opv_and_for_other_users(edit_fixture):
    farmer = edit_fixture["farmer"]
    other_farmer = edit_fixture["other_farmer"]
    agri = edit_fixture["agri"]
    app = edit_fixture["app"]

    # Non-owner farmer gets 404 (queryset-scoped)
    other_client = APIClient()
    other_client.force_authenticate(user=other_farmer)
    res_other = other_client.post(f"/application/{app.id}/edit/", {}, format="multipart")
    assert res_other.status_code == 404

    # Agri officer cannot use farmer edit endpoint
    agri_client = APIClient()
    agri_client.force_authenticate(user=agri)
    res_agri = agri_client.post(f"/application/{app.id}/edit/", {}, format="multipart")
    assert res_agri.status_code == 403

    # Forwarded application cannot be edited by farmer
    app.status = PermitApplication.Status.FORWARDED_TO_OPV
    app.save(update_fields=["status"])

    farmer_client = APIClient()
    farmer_client.force_authenticate(user=farmer)
    res_forwarded = farmer_client.post(f"/application/{app.id}/edit/", {}, format="multipart")
    assert res_forwarded.status_code == 400
