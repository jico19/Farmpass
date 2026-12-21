import hashlib
import io
import uuid
from unittest.mock import patch
from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from requests.exceptions import RequestException
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.api.models import AuditTrail, User
from apps.maps.models import Barangay
from apps.permits.models import (
    IssuedPermit,
    PermitApplication,
    SubmittedDocument,
    TransportOrigin,
)
from apps.permits.serializers import (
    SubmittedDocumentListSerializer,
    SubmittedDocumentWriteSerializer,
)
from apps.permits.services.application import approve_application
from apps.permits.services.permit import verify_permit


def png_upload(name="doc.png", color=(0, 0, 0)):
    buffer = io.BytesIO()
    Image.new("RGB", (10, 10), color=color).save(buffer, "png")
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/png")


@pytest.fixture
def verification_users(db):
    farmer = User.objects.create_user(
        username="verify-farmer", password="pw", role="Farmer",
        email="verify-farmer@example.com", phone_no="09111111111"
    )
    agri = User.objects.create_user(
        username="verify-agri", password="pw", role="Agri",
        email="verify-agri@example.com", phone_no="09222222222"
    )
    return farmer, agri


@pytest.fixture
def reviewed_app(db, verification_users):
    farmer, agri = verification_users
    barangay = Barangay.objects.create(name="Verification Barangay")
    app = PermitApplication.objects.create(
        farmer=farmer,
        destination="Lucena",
        transport_date=timezone.now().date() + timedelta(days=2),
        purpose="Slaughter",
        status=PermitApplication.Status.SUBMITTED,
    )
    origin = TransportOrigin.objects.create(
        application=app, barangay=barangay, fattener=5
    )
    doc = SubmittedDocument.objects.create(
        origin=origin, document_type="cis", file=png_upload()
    )
    return app, doc, agri


@pytest.mark.django_db
def test_upload_records_sha256(reviewed_app):
    _, doc, _ = reviewed_app
    doc.file.open("rb")
    expected = hashlib.sha256(doc.file.read()).hexdigest()
    assert doc.sha256 == expected


@pytest.mark.django_db
@pytest.mark.parametrize("exc", [OSError("missing"), RequestException("403 forbidden")])
def test_missing_storage_file_does_not_block_submission(reviewed_app, exc):
    _, doc, _ = reviewed_app
    with patch("apps.permits.models.file_sha256", side_effect=exc):
        attached = SubmittedDocument.objects.create(
            origin=doc.origin,
            document_type="handlers_license",
            file="farmer_licenses/missing.pdf",
        )
    assert attached.sha256 == ""


@pytest.mark.django_db
def test_review_save_does_not_rehash_file(reviewed_app):
    _, doc, agri = reviewed_app
    doc.reviewed_by = agri
    doc.reviewed_at = timezone.now()
    doc.reviewed_sha256 = doc.sha256
    with patch("apps.permits.models.file_sha256") as mock_hash:
        doc.save(update_fields=["reviewed_by", "reviewed_at", "reviewed_sha256"])
    mock_hash.assert_not_called()


@pytest.mark.django_db
def test_is_reviewed_false_when_hash_mismatch(reviewed_app):
    _, doc, agri = reviewed_app
    doc.reviewed_by = agri
    doc.reviewed_at = timezone.now()
    doc.reviewed_sha256 = "0" * 64
    doc.save(update_fields=["reviewed_by", "reviewed_at", "reviewed_sha256"])
    data = SubmittedDocumentListSerializer(doc).data
    assert data["is_reviewed"] is False


@pytest.mark.django_db
def test_review_endpoint_records_verifier_and_audit(reviewed_app):
    app, doc, agri = reviewed_app
    client = APIClient()
    client.force_authenticate(user=agri)

    resp = client.post(reverse("submitteddocument-review", kwargs={"pk": doc.pk}))
    assert resp.status_code == 200
    assert resp.data["is_reviewed"] is True

    doc.refresh_from_db()
    assert doc.reviewed_by_id == agri.pk
    assert doc.reviewed_sha256 == doc.sha256
    assert AuditTrail.objects.filter(
        what_performed__contains="[DOCUMENT VERIFICATION]"
    ).exists()

    client.force_authenticate(user=app.farmer)
    forbidden = client.post(reverse("submitteddocument-review", kwargs={"pk": doc.pk}))
    assert forbidden.status_code == 403


@pytest.mark.django_db
def test_approval_requires_recorded_review(reviewed_app):
    app, doc, agri = reviewed_app

    with pytest.raises(ValidationError, match="reviewed by MAO staff"):
        approve_application(app, agri, remarks="")

    doc.reviewed_by = agri
    doc.reviewed_at = timezone.now()
    doc.reviewed_sha256 = doc.sha256
    doc.save(update_fields=["reviewed_by", "reviewed_at", "reviewed_sha256"])

    approve_application(app, agri, remarks="Clear")
    app.refresh_from_db()
    assert app.status == PermitApplication.Status.FORWARDED_TO_OPV


@pytest.mark.django_db
def test_review_invalidated_when_file_replaced(reviewed_app):
    _, doc, agri = reviewed_app
    doc.reviewed_by = agri
    doc.reviewed_at = timezone.now()
    doc.reviewed_sha256 = doc.sha256
    doc.save(update_fields=["reviewed_by", "reviewed_at", "reviewed_sha256"])

    doc.file.save(
        "replacement.png", png_upload("replacement.png", color=(255, 0, 0)), save=True
    )
    doc.refresh_from_db()

    assert doc.reviewed_at is None
    assert doc.reviewed_by_id is None
    assert doc.reviewed_sha256 == ""


@pytest.mark.django_db
def test_extension_content_mismatch_rejected(reviewed_app):
    _, doc, _ = reviewed_app
    serializer = SubmittedDocumentWriteSerializer(data={
        "origin": doc.origin_id,
        "document_type": "handlers_license",
        "file": SimpleUploadedFile("fake.pdf", b"not a pdf", content_type="application/pdf"),
    })
    assert not serializer.is_valid()
    assert "file" in serializer.errors


@pytest.mark.django_db
@pytest.mark.parametrize("is_paid,status", [
    (False, PermitApplication.Status.RELEASED),
    (True, PermitApplication.Status.PAYMENT_PENDING),
])
def test_qr_scan_rejects_permit_not_released_for_transport(
    verification_users, is_paid, status
):
    farmer, agri = verification_users
    app = PermitApplication.objects.create(
        farmer=farmer,
        destination="Lucena",
        transport_date=timezone.now().date() + timedelta(days=2),
        purpose="Slaughter",
        status=status,
    )
    permit = IssuedPermit.objects.create(
        permit_number=uuid.uuid4().hex[:13].upper(),
        application=app,
        issued_by=agri,
        qr_token=str(uuid.uuid4()),
        is_paid=is_paid,
        valid_until=timezone.now().date() + timedelta(days=3),
    )

    with pytest.raises(ValidationError, match="not been released"):
        verify_permit(permit.qr_token, agri)


@pytest.mark.django_db
def test_empty_sha256_cannot_pass_review_or_approval(reviewed_app):
    app, doc, agri = reviewed_app
    with patch("apps.permits.models.file_sha256", side_effect=OSError("missing")):
        missing_doc = SubmittedDocument.objects.create(
            origin=doc.origin,
            document_type="handlers_license",
            file="submitted_docs/missing.png",
        )
    assert missing_doc.sha256 == ""

    SubmittedDocument.objects.filter(pk=missing_doc.pk).update(
        reviewed_by=agri,
        reviewed_at=timezone.now(),
        reviewed_sha256="",
    )
    missing_doc.refresh_from_db()

    assert SubmittedDocumentListSerializer(missing_doc).data["is_reviewed"] is False

    doc.reviewed_by = agri
    doc.reviewed_at = timezone.now()
    doc.reviewed_sha256 = doc.sha256
    doc.save(update_fields=["reviewed_by", "reviewed_at", "reviewed_sha256"])

    with pytest.raises(ValidationError, match="reviewed by MAO staff"):
        approve_application(app, agri, remarks="")

    client = APIClient()
    client.force_authenticate(user=agri)
    with patch("apps.permits.models.file_sha256", side_effect=OSError("missing")):
        resp = client.post(reverse("submitteddocument-review", kwargs={"pk": missing_doc.pk}))
    assert resp.status_code == 400


@pytest.mark.django_db
def test_seeded_shared_sample_media_uses_default_storage():
    from django.core.files.storage import default_storage
    from scripts import seed_realistic_operations as seed

    seed._SEED_SAMPLE_FILES.clear()
    stored_name = None
    try:
        stored_name, digest = seed.get_shared_sample_media("submitted_docs_test", "png")
        assert default_storage.exists(stored_name)
        with default_storage.open(stored_name, "rb") as f:
            raw = f.read()
            assert hashlib.sha256(raw).hexdigest() == digest
            Image.open(io.BytesIO(raw)).load()

        with patch("apps.permits.models.file_sha256") as mock_hash:
            barangay = Barangay.objects.create(name="Seed Test Barangay")
            farmer = User.objects.create_user(
                username="seed-doc-farmer", password="pw", role="Farmer",
                email="seed-doc-farmer@example.com", phone_no="09333333333",
            )
            app = PermitApplication.objects.create(
                farmer=farmer,
                destination="Lucena",
                transport_date=timezone.now().date() + timedelta(days=2),
                purpose="Slaughter",
                status=PermitApplication.Status.SUBMITTED,
            )
            origin = TransportOrigin.objects.create(application=app, barangay=barangay, fattener=5)
            seeded_doc = SubmittedDocument.objects.create(
                origin=origin,
                document_type="cis",
                file=stored_name,
                sha256=digest,
            )
        mock_hash.assert_not_called()
        assert seeded_doc.sha256 == digest
    finally:
        seed._SEED_SAMPLE_FILES.clear()
        if stored_name and default_storage.exists(stored_name):
            default_storage.delete(stored_name)


@pytest.mark.django_db
def test_document_list_order_stays_stable_after_review(reviewed_app):
    app, cis_doc, agri = reviewed_app
    origin = cis_doc.origin
    hl_doc = SubmittedDocument.objects.create(
        origin=origin, document_type="handlers_license", file=png_upload("hl.png", color=(10, 10, 10))
    )
    tcr_doc = SubmittedDocument.objects.create(
        origin=origin, document_type="transport_carrier_reg", file=png_upload("tcr.png", color=(20, 20, 20))
    )

    client = APIClient()
    client.force_authenticate(user=agri)

    before = client.get(f"/application/{app.id}/")
    assert before.status_code == 200
    before_ids = [d["id"] for d in before.data["all_documents"]]
    assert before_ids == [cis_doc.id, hl_doc.id, tcr_doc.id]

    # Mark the first document reviewed (updates its Postgres tuple)
    rev = client.post(f"/document/{cis_doc.id}/review/")
    assert rev.status_code == 200

    after = client.get(f"/application/{app.id}/")
    assert after.status_code == 200
    after_ids = [d["id"] for d in after.data["all_documents"]]
    assert after_ids == before_ids
    assert [d["id"] for d in after.data["origins"][0]["documents"]] == before_ids
