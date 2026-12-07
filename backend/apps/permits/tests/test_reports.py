import pytest
from rest_framework.test import APIClient
from django.contrib.auth import get_user_model
from django.utils import timezone

User = get_user_model()

@pytest.fixture
def api_client():
    return APIClient()

@pytest.fixture
def agri_user(db):
    return User.objects.create_user(username='agriofficer', password='password', role='Agri', phone_no='09333333333')

@pytest.fixture
def farmer_user(db):
    return User.objects.create_user(username='farmeruser', password='password', role='Farmer', phone_no='09444444444')

@pytest.mark.django_db
class TestGovernmentReports:
    def test_agri_can_get_draft_report(self, api_client, agri_user):
        api_client.force_authenticate(user=agri_user)
        response = api_client.get('/report/draft/?report_type=permit_issuance&start_date=2026-01-01&end_date=2026-03-01')
        assert response.status_code == 200
        data = response.json()
        assert data['report_type'] == 'permit_issuance'
        assert 'transmittal' in data
        assert 'executive_summary' in data
        assert 'biosecurity_findings' in data
        assert 'operational_observations' in data
        assert 'recommendations' in data
        assert 'signatories' in data
        assert 'HON. MARCELO P. GAYETA' in data['transmittal']['memo_for']

    def test_farmer_cannot_access_draft_report(self, api_client, farmer_user):
        api_client.force_authenticate(user=farmer_user)
        response = api_client.get('/report/draft/?report_type=permit_issuance&start_date=2026-01-01&end_date=2026-03-01')
        assert response.status_code == 403

    def test_agri_can_export_formal_pdf(self, api_client, agri_user):
        api_client.force_authenticate(user=agri_user)
        # Fetch draft first
        draft_res = api_client.get('/report/draft/?report_type=permit_issuance&start_date=2026-01-01&end_date=2026-03-01')
        draft_payload = draft_res.json()

        # Modify a field to simulate user customization
        draft_payload['transmittal']['memo_for'] = 'DR. FLOMIELLA A. CADA, Provincial Veterinarian'
        draft_payload['recommendations'].append('Custom recommendation test')

        # Export formal PDF
        export_res = api_client.post('/report/export-formal-pdf/', data=draft_payload, format='json')
        assert export_res.status_code == 200
        assert export_res['Content-Type'] == 'application/pdf'
        assert len(export_res.getvalue()) > 1000

    def test_revenue_report_counts_confirmed_and_success_by_confirmed_at(self, api_client, agri_user, farmer_user):
        import uuid
        from datetime import date, datetime, timezone as dt_timezone
        from apps.payment.models import PaymentHistory
        from apps.permits.models import IssuedPermit, PermitApplication

        # Created in Jan, confirmed in Feb -> must appear in Feb revenue report
        app1 = PermitApplication.objects.create(
            farmer=farmer_user,
            status=PermitApplication.Status.RELEASED,
            destination='Lucena',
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
            confirmed_at=datetime(2026, 2, 10, 10, 0, tzinfo=dt_timezone.utc),
        )
        PaymentHistory.objects.filter(pk=ph1.pk).update(
            created_at=datetime(2026, 1, 28, 10, 0, tzinfo=dt_timezone.utc)
        )

        api_client.force_authenticate(user=agri_user)
        res = api_client.get('/report/draft/?report_type=revenue_collection&start_date=2026-02-01&end_date=2026-02-28')
        assert res.status_code == 200
        data = res.json()
        metrics_by_label = {m['label']: m['value'] for m in data['key_metrics']}
        assert metrics_by_label['TOTAL REVENUE COLLECTED'] == 'PHP 250.00'
        assert metrics_by_label['TOTAL PAID TRANSACTIONS'] == '1 transactions'
        assert metrics_by_label['DIGITAL CHANNEL SHARE'] == '100.0%'
        assert 'RECONCILIATION ACCURACY' not in metrics_by_label
