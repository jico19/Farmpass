from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.documents.services.summary_reports import (
    generate_collection_report_pdf,
    generate_inspector_report_pdf,
)
from apps.documents.tests.test_permit_pdf import pdf_text
from apps.permits.models import ApplicationSignatory, MunicipalConfig, Signatory
from apps.permits.services.signatory import resolve_report_signatories


@pytest.fixture
def report_roster(db):
    ApplicationSignatory.objects.all().delete()
    Signatory.objects.all().delete()
    vet = Signatory.objects.create(
        name="REPORT DEFAULT VET",
        title="Configured Veterinarian",
        position=Signatory.Position.MUNICIPAL_VETERINARIAN,
        is_default=True,
    )
    agri = Signatory.objects.create(
        name="REPORT DEFAULT AGRI",
        title="Configured Agriculturist",
        position=Signatory.Position.MUNICIPAL_AGRICULTURIST,
        is_default=True,
    )
    return vet, agri


@pytest.fixture
def report_client(db):
    user = get_user_model().objects.create_user(
        username="report_signatory_agri",
        first_name="Report",
        last_name="Preparer",
        role="Agri",
    )
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.mark.django_db
@pytest.mark.parametrize(
    "report_type",
    [
        "permit_issuance",
        "barangay_distribution",
        "inspector_logs",
        "revenue_collection",
    ],
)
def test_statistical_reports_omit_memorandum_and_signatory_blocks(
    report_client, report_roster, report_type
):
    response = report_client.get(
        "/report/draft/",
        {
            "report_type": report_type,
            "start_date": "2026-01-01",
            "end_date": "2026-03-01",
        },
    )
    assert response.status_code == 200
    draft = response.json()
    assert "signatories" not in draft
    assert "transmittal" not in draft
    assert "copy_furnished" not in draft

    pdf_response = report_client.post("/report/export-formal-pdf/", draft, format="json")
    assert pdf_response.status_code == 200
    text = pdf_text(b"".join(pdf_response.streaming_content))
    for forbidden in [
        "MEMORANDUM FOR",
        "Prepared by:",
        "Certified Correct:",
        "Approved by:",
        "REPORT DEFAULT VET",
        "REPORT DEFAULT AGRI",
        "Copy Furnished",
    ]:
        assert forbidden not in text


@pytest.mark.django_db
@pytest.mark.parametrize(
    "generator", [generate_collection_report_pdf, generate_inspector_report_pdf]
)
def test_direct_summary_pdfs_render_statistical_format_without_signatories(
    report_roster, generator
):
    text = pdf_text(generator(date(2026, 1, 1), date(2026, 3, 1)).getvalue())
    assert "MEMORANDUM FOR" not in text
    assert "GLORIA M. VALBUENA" not in text
    assert "REPORT DEFAULT VET" not in text
    assert "REPORT DEFAULT AGRI" not in text
    assert "Page 1 of" in text


@pytest.mark.django_db
def test_resolve_report_signatories_still_reads_settings_and_fallback(report_roster):
    resolved = resolve_report_signatories()
    assert resolved["verified_by_name"] == "REPORT DEFAULT VET"
    assert resolved["approved_by_name"] == "REPORT DEFAULT AGRI"

    vet, _ = report_roster
    vet.is_active = False
    vet.save(update_fields=["is_active"])
    MunicipalConfig.objects.all().delete()
    MunicipalConfig.objects.create(oic_name="MUNICIPAL FALLBACK", oic_title="Fallback Title")

    fallback_resolved = resolve_report_signatories()
    assert fallback_resolved["verified_by_name"] == "MUNICIPAL FALLBACK"
    assert fallback_resolved["verified_by_title"] == "Fallback Title"
    assert fallback_resolved["approved_by_name"] == "REPORT DEFAULT AGRI"
