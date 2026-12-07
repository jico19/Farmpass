import pytest
from rest_framework.test import APIClient
from django.utils import timezone
from datetime import timedelta
from apps.permits.models import PermitApplication, TransportOrigin, OPVValidation
from apps.api.models import User
from apps.maps.models import Barangay, HogSurvey
from apps.dashboard.models import CachedInsight
from apps.dashboard.insights_engine import (
    RoleMetricExtractor,
    FallbackInsightsBuilder,
    get_or_generate_insight,
)

@pytest.mark.django_db
class TestOPVIntelligence:
    def test_opv_dashboard_returns_unified_data(self):
        client = APIClient()
        user = User.objects.create_user(username='opv_user', role='Opv', password='password', phone_no='09999999999')
        client.force_authenticate(user=user)
        
        # Setup data: 1 validated application with 10 pigs from 'Barangay A' to 'Manila'
        farmer = User.objects.create_user(username='farmer', role='Farmer', phone_no='09888888888')
        b1 = Barangay.objects.create(name='Barangay A')
        app = PermitApplication.objects.create(
            farmer=farmer, 
            status=PermitApplication.Status.OPV_VALIDATED,
            destination='Manila',
            transport_date=timezone.now().date()
        )
        TransportOrigin.objects.create(application=app, barangay=b1, number_of_pigs=10)
        
        # Create validation record
        OPVValidation.objects.create(
            application=app, 
            opv_staff=user, 
            status=OPVValidation.Status.VALIDATED,
            validated_at=timezone.now()
        )

        response = client.get('/dashboard/opv-metrics/')
        assert response.status_code == 200
        data = response.data
        
        # Check Workload KPIs
        assert 'waiting_for_opv' in data['kpis']
        
        # Check Tactical KPIs
        assert data['kpis']['total_volume'] == 10
        assert data['kpis']['pass_rate'] == 100.0
        
        # Check Tactical Charts
        assert data['charts']['top_barangays'][0]['name'] == 'Barangay A'
        assert data['charts']['top_barangays'][0]['count'] == 10
        assert data['charts']['top_destinations'][0]['name'] == 'Manila'

    def test_opv_revalidation_updates_validated_at_and_validated_today(self):
        from django.core.cache import cache
        from django.core.files.uploadedfile import SimpleUploadedFile
        from apps.permits.services.opv import create_approve_opv_validation, create_reject_opv_validation

        cache.clear()
        opv = User.objects.create_user(username='opv_reval', role='Opv', password='password', phone_no='09999999991')
        farmer = User.objects.create_user(username='farmer_reval', role='Farmer', phone_no='09888888881')
        b1 = Barangay.objects.create(name='Barangay Reval')
        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.FORWARDED_TO_OPV,
            destination='Batangas',
            transport_date=timezone.localdate(),
        )
        TransportOrigin.objects.create(application=app, barangay=b1, number_of_pigs=15)

        # Reject 5 days ago
        val = create_reject_opv_validation(app.pk, {'remarks': 'Missing docs'}, opv)
        old_time = timezone.now() - timedelta(days=5)
        OPVValidation.objects.filter(pk=val.pk).update(validated_at=old_time)

        # Re-approve today
        files = {
            'veterinary_health_certificate': SimpleUploadedFile('vhc.pdf', b'%PDF-1.4\n', content_type='application/pdf'),
            'transportation_pass': SimpleUploadedFile('pass.pdf', b'%PDF-1.4\n', content_type='application/pdf'),
        }
        create_approve_opv_validation(app.pk, files, opv, {'aic_verified': True, 'remarks': 'OK'})
        val.refresh_from_db()
        assert timezone.localtime(val.validated_at).date() == timezone.localdate()

        client = APIClient()
        client.force_authenticate(user=opv)
        res = client.get('/dashboard/opv-metrics/')
        assert res.status_code == 200
        assert res.data['kpis']['validated_today'] == 1
        assert res.data['kpis']['pass_rate'] == 100.0
        assert res.data['kpis']['total_volume'] == 15

    def test_opv_total_volume_uses_validated_at_not_created_at(self):
        from django.core.cache import cache

        cache.clear()
        opv = User.objects.create_user(username='opv_oldapp', role='Opv', password='password', phone_no='09999999992')
        farmer = User.objects.create_user(username='farmer_oldapp', role='Farmer', phone_no='09888888882')
        b1 = Barangay.objects.create(name='Barangay OldApp')
        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.OPV_VALIDATED,
            destination='Laguna',
            transport_date=timezone.localdate(),
        )
        # Backdate application creation >30 days ago, but validate today
        PermitApplication.objects.filter(pk=app.pk).update(created_at=timezone.now() - timedelta(days=45))
        TransportOrigin.objects.create(application=app, barangay=b1, number_of_pigs=22)
        OPVValidation.objects.create(
            application=app,
            opv_staff=opv,
            status=OPVValidation.Status.VALIDATED,
            validated_at=timezone.now(),
        )

        client = APIClient()
        client.force_authenticate(user=opv)
        res = client.get('/dashboard/opv-metrics/')
        assert res.status_code == 200
        assert res.data['kpis']['total_volume'] == 22
        assert res.data['charts']['top_barangays'][0]['name'] == 'Barangay OldApp'
        assert res.data['charts']['top_destinations'][0]['name'] == 'Laguna'

    def test_active_permits_exclude_expired_and_checked_for_farmer_and_inspector(self):
        import uuid
        from django.core.cache import cache
        from apps.permits.models import IssuedPermit

        cache.clear()
        farmer = User.objects.create_user(username='farmer_act', role='Farmer', phone_no='09888888883')
        inspector = User.objects.create_user(username='insp_act', role='Inspector', phone_no='09888888884')
        today = timezone.localdate()

        def make_released(is_checked, valid_until, is_paid=True):
            a = PermitApplication.objects.create(
                farmer=farmer,
                status=PermitApplication.Status.RELEASED,
                is_checked=is_checked,
                destination='Manila',
                transport_date=today,
            )
            IssuedPermit.objects.create(
                permit_number=uuid.uuid4().hex[:13].upper(),
                application=a,
                qr_token=str(uuid.uuid4()),
                is_paid=is_paid,
                valid_until=valid_until,
            )
            return a

        make_released(is_checked=False, valid_until=today + timedelta(days=2))  # Active
        make_released(is_checked=False, valid_until=today - timedelta(days=1))  # Expired
        make_released(is_checked=True, valid_until=today + timedelta(days=2))   # Already checked

        client = APIClient()
        client.force_authenticate(user=farmer)
        farmer_res = client.get('/dashboard/farmer-metrics/')
        assert farmer_res.status_code == 200
        assert farmer_res.data['kpis']['active_permits'] == 1

        client.force_authenticate(user=inspector)
        insp_res = client.get('/dashboard/inspector-metrics/')
        assert insp_res.status_code == 200
        assert insp_res.data['kpis']['total_active_permits_in_system'] == 1


@pytest.mark.django_db
class TestDashboardSmartInsights:
    def test_fallback_insights_builder_structure(self):
        # Test all 5 roles generate complete structured cards
        for role in ['Agri', 'Farmer', 'Barangay', 'OPV', 'Inspector']:
            metrics = {
                'current_metrics': {'submissions': 10, 'revenue_php': 5000, 'total_registered_pigs': 250, 'my_total_scans': 15, 'validations_processed': 20, 'pass_rate_pct': 90},
                'prior_metrics': {'submissions': 8, 'revenue_php': 4000, 'total_registered_pigs': 240, 'my_total_scans': 10, 'validations_processed': 18, 'pass_rate_pct': 85},
                'status_summary': {'active_ready_to_use_permits': 2},
                'backlog_and_queue': {'pending_agri_review': 3},
                'pending_validation_queue': 4,
            }
            res = FallbackInsightsBuilder.build(role, metrics)
            assert 'summary' in res
            assert len(res['summary']) > 0
            assert 'trends' in res
            assert isinstance(res['trends'], list)
            assert len(res['trends']) > 0
            assert 'severity' in res['trends'][0]
            assert 'actions' in res
            assert isinstance(res['actions'], list)
            assert len(res['actions']) > 0

    def test_insights_api_and_caching(self):
        client = APIClient()
        b = Barangay.objects.create(name='Sampaloc 2')
        agri_user = User.objects.create_user(username='agri_admin', role='Agri', password='password', phone_no='09111111111', barangay=b)
        client.force_authenticate(user=agri_user)

        # 1. GET insights (initial creation)
        res1 = client.get('/dashboard/insights/')
        assert res1.status_code == 200
        data1 = res1.data
        assert data1['role'] == 'Agri'
        assert 'summary' in data1
        assert 'trends' in data1
        assert 'actions' in data1
        assert CachedInsight.objects.count() == 1

        # 2. GET insights again (should return cached)
        res2 = client.get('/dashboard/insights/')
        assert res2.status_code == 200
        assert res2.data['id'] == data1['id']
        assert CachedInsight.objects.count() == 1

        # 3. POST refresh (bypasses cache)
        res3 = client.post('/dashboard/insights/refresh/')
        assert res3.status_code == 200
        assert CachedInsight.objects.count() == 1  # updated existing record