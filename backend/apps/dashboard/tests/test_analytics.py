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

    def test_turnaround_returns_none_when_no_validations_exist(self):
        from django.core.cache import cache

        cache.clear()
        farmer = User.objects.create_user(username='farmer_noturn', role='Farmer', password='password', phone_no='09888888890')
        client = APIClient()
        client.force_authenticate(user=farmer)
        res = client.get('/dashboard/farmer-metrics/')
        assert res.status_code == 200
        assert res.data['kpis']['avg_processing_hours'] is None

        opv_metrics = RoleMetricExtractor.extract_opv_metrics()
        assert opv_metrics['current_metrics']['avg_turnaround_hours'] is None

    def test_inspector_recent_activity_aggregates_total_pigs_without_n_plus_one(self):
        from django.core.cache import cache
        from apps.inspector.models import InspectorLogs

        cache.clear()
        farmer = User.objects.create_user(username='farmer_insp_n1', role='Farmer', password='password', phone_no='09888888891')
        insp = User.objects.create_user(username='insp_n1', role='Inspector', password='password', phone_no='09888888892')
        b1 = Barangay.objects.create(name='Brgy N1 A')
        b2 = Barangay.objects.create(name='Brgy N1 B')

        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.RELEASED,
            destination='Manila',
            transport_date=timezone.localdate(),
        )
        TransportOrigin.objects.create(application=app, barangay=b1, number_of_pigs=7)
        TransportOrigin.objects.create(application=app, barangay=b2, number_of_pigs=5)
        InspectorLogs.objects.create(inspector=insp, application=app, notes='Checked')

        client = APIClient()
        client.force_authenticate(user=insp)
        res = client.get('/dashboard/inspector-metrics/')
        assert res.status_code == 200
        assert res.data['recent_activity'][0]['total_pigs'] == 12
        assert res.data['kpis']['swine_heads_inspected_14d'] == 12
        assert res.data['kpis']['scans_14d'] == 1

    def test_barangay_metrics_returns_qoq_breeder_and_outflow_analytics(self):
        from datetime import date
        from django.core.cache import cache

        cache.clear()
        brgy = Barangay.objects.create(name='Brgy Analytics')
        brgy_user = User.objects.create_user(
            username='brgy_ana', role='Barangay', password='password', phone_no='09888888893', barangay=brgy
        )
        farmer = User.objects.create_user(
            username='farmer_brgy_ana', role='Farmer', password='password', phone_no='09888888894', barangay=brgy
        )
        # Prior quarter (Q1 2026) and latest completed quarter (Q2 2026)
        HogSurvey.objects.create(
            barangay=brgy, farmer_name='Raiser 1', survey_date=date(2026, 3, 15),
            inahin=5, barako=1, fattener=14, total_pigs=20,
        )
        HogSurvey.objects.create(
            barangay=brgy, farmer_name='Raiser 1', survey_date=date(2026, 6, 15),
            inahin=6, barako=2, fattener=32, total_pigs=40,
        )
        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.RELEASED,
            destination='Lucena',
            transport_date=timezone.localdate(),
        )
        TransportOrigin.objects.create(application=app, barangay=brgy, number_of_pigs=10)

        client = APIClient()
        client.force_authenticate(user=brgy_user)
        res = client.get('/dashboard/barangay-metrics/')
        assert res.status_code == 200
        assert res.data['kpis']['total_pigs'] == 40
        assert res.data['kpis']['breeder_share_pct'] == 20.0
        assert res.data['kpis']['permits_originating_30d'] == 1
        assert res.data['kpis']['pigs_shipped_30d'] == 10
        assert res.data['kpis']['outflow_to_stock_pct'] == 25.0
        assert res.data['deltas']['total_pigs_qoq']['delta_pct'] == 100.0
        assert len(res.data['charts']['stage_breakdown']) == 6

    def test_deterministic_takeaways_cite_real_entities_not_generic_filler(self):
        from datetime import date
        from django.core.cache import cache

        cache.clear()
        brgy = Barangay.objects.create(name='Lutucan Malabag')
        HogSurvey.objects.create(
            barangay=brgy, farmer_name='Raiser A', survey_date=date(2026, 6, 20),
            inahin=10, barako=2, fattener=88, total_pigs=100,
        )
        metrics = RoleMetricExtractor.extract_agri_metrics()
        out = FallbackInsightsBuilder.build('Agri', metrics)
        density_card = out['chart_insights']['density_trend']
        assert 'Lutucan Malabag' in density_card['title']
        assert '100' in density_card['insight']
        assert 'tire-bath' not in density_card['action'].lower()

    def test_new_analytical_chart_datasets_present_across_all_roles(self):
        from datetime import date
        from django.core.cache import cache

        cache.clear()
        brgy = Barangay.objects.create(name='Brgy Deep')
        agri = User.objects.create_user(username='agri_deep', role='Agri', password='p', phone_no='09888888901')
        opv = User.objects.create_user(username='opv_deep', role='Opv', password='p', phone_no='09888888902')
        farmer = User.objects.create_user(username='farmer_deep', role='Farmer', password='p', phone_no='09888888903', barangay=brgy)
        insp = User.objects.create_user(username='insp_deep', role='Inspector', password='p', phone_no='09888888904')
        brgy_user = User.objects.create_user(username='brgy_deep', role='Barangay', password='p', phone_no='09888888905', barangay=brgy)

        HogSurvey.objects.create(
            barangay=brgy, farmer_name='Juan Dela Cruz', survey_date=date(2026, 6, 15),
            inahin=5, barako=1, fattener=44, total_pigs=50,
        )
        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.RELEASED,
            destination='Lucena City',
            transport_date=date(2026, 6, 20),
        )
        TransportOrigin.objects.create(application=app, barangay=brgy, number_of_pigs=15)
        OPVValidation.objects.create(
            application=app, opv_staff=opv, status=OPVValidation.Status.VALIDATED, validated_at=timezone.now()
        )

        client = APIClient()
        client.force_authenticate(user=agri)
        agri_charts = client.get('/dashboard/agri-metrics/').data['charts']
        assert 'stock_vs_outflow' in agri_charts
        assert 'stage_bottlenecks' in agri_charts
        assert 'trade_flow' in agri_charts
        assert 'revenue_by_channel' in agri_charts

        client.force_authenticate(user=opv)
        opv_charts = client.get('/dashboard/opv-metrics/').data['charts']
        assert 'validation_outcome_trend' in opv_charts
        assert len(opv_charts['turnaround_buckets']) == 4
        assert opv_charts['top_corridors'][0]['corridor'] == 'Brgy Deep → Lucena City'

        client.force_authenticate(user=farmer)
        farmer_charts = client.get('/dashboard/farmer-metrics/').data['charts']
        assert len(farmer_charts['approval_funnel']) == 4
        assert farmer_charts['top_destinations'][0]['name'] == 'Lucena City'

        client.force_authenticate(user=insp)
        insp_charts = client.get('/dashboard/inspector-metrics/').data['charts']
        assert 'daily_coverage' in insp_charts
        assert 'top_corridors' in insp_charts

        client.force_authenticate(user=brgy_user)
        brgy_charts = client.get('/dashboard/barangay-metrics/').data['charts']
        assert 'stock_vs_outflow_history' in brgy_charts
        assert brgy_charts['top_raisers'][0]['name'] == 'Juan Dela Cruz'

    def test_agri_top_destination_municipalities_parsing_and_others_bucket(self):
        from django.core.cache import cache
        from apps.dashboard.services import extract_destination_municipality

        cache.clear()
        assert extract_destination_municipality("Barangay Poblacion 1, SARIAYA, QUEZON") == "Sariaya"
        assert extract_destination_municipality("123 Main St, Barangay I, LUCENA CITY (Capital), QUEZON") == "Lucena City"
        assert extract_destination_municipality("Sariaya Municipal Public Market, Poblacion, Sariaya, Quezon") == "Sariaya"
        assert extract_destination_municipality("Batangas International Port, Batangas City") == "Batangas City"
        assert extract_destination_municipality("Tondo Central Slaughterhouse, Vitas, Tondo, Manila") == "Manila"
        assert extract_destination_municipality("San Fernando Terminal, City of San Fernando, Pampanga") == "City of San Fernando"

        brgy = Barangay.objects.create(name='Brgy Dest Test')
        agri = User.objects.create_user(username='agri_dest', role='Agri', password='p', phone_no='09888888911')
        farmer = User.objects.create_user(username='farmer_dest', role='Farmer', password='p', phone_no='09888888912', barangay=brgy)

        today = timezone.localdate()
        # Two different destination strings that both resolve to Lucena City (should merge: 30 + 20 = 50 pigs, 2 permits)
        for dest, pigs in [
            ("Barangay I, LUCENA CITY (Capital), QUEZON", 30),
            ("Lucena City Public Slaughterhouse, Lucena City, Quezon", 20),
            ("Barangay Poblacion 1, SARIAYA, QUEZON", 25),
            ("Lipa Slaughterhouse, Lipa City, Batangas", 15),
            ("Calamba Hub, Calamba, Laguna", 12),
            ("Tayabas Abattoir, Tayabas, Quezon", 10),
            ("Tondo Depot, Vitas, Tondo, Manila", 9),
            ("Pasay Abattoir, Pasay City, Metro Manila", 8),
            ("Dasmariñas Market, Dasmariñas, Cavite", 7),
            ("Batangas Port, Batangas City", 6),
            ("San Fernando Terminal, City of San Fernando, Pampanga", 4),
        ]:
            app = PermitApplication.objects.create(
                farmer=farmer,
                status=PermitApplication.Status.RELEASED,
                destination=dest,
                transport_date=today,
            )
            TransportOrigin.objects.create(application=app, barangay=brgy, number_of_pigs=pigs)

        # Should be excluded: non-released permit and >30d old released permit
        draft_app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.SUBMITTED,
            destination="Barangay X, LUCENA CITY, QUEZON",
            transport_date=today,
        )
        TransportOrigin.objects.create(application=draft_app, barangay=brgy, number_of_pigs=999)

        old_app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.RELEASED,
            destination="Old Town, Candelaria, Quezon",
            transport_date=today - timedelta(days=45),
        )
        PermitApplication.objects.filter(pk=old_app.pk).update(created_at=timezone.now() - timedelta(days=45))
        TransportOrigin.objects.create(application=old_app, barangay=brgy, number_of_pigs=500)

        client = APIClient()
        client.force_authenticate(user=agri)
        res = client.get('/dashboard/agri-metrics/')
        assert res.status_code == 200

        chart = res.data['charts']['top_destination_municipalities']
        # 10 distinct municipalities -> top 8 + 1 Others bucket = 9 rows
        assert len(chart) == 9
        assert chart[0]['name'] == 'Lucena City'
        assert chart[0]['count'] == 50
        assert chart[0]['permits'] == 2
        assert chart[0]['is_local'] is False
        assert chart[0]['fill'] == '#0284c7'

        assert chart[1]['name'] == 'Sariaya'
        assert chart[1]['count'] == 25
        assert chart[1]['permits'] == 1
        assert chart[1]['is_local'] is True
        assert chart[1]['fill'] == '#15803d'

        others = chart[-1]
        assert others['is_others'] is True
        assert others['count'] == 10  # Batangas City (6) + City of San Fernando (4)
        assert others['permits'] == 2
        assert others['fill'] == '#a8a29e'
        assert others['name'] == 'Others (2)'

        # Verify stale CachedInsight missing top_destination_municipalities auto-regenerates
        from apps.dashboard.insights_engine import get_or_generate_insight
        CachedInsight.objects.create(
            role='Agri',
            scope_key='municipal_agri',
            summary='Stale summary',
            raw_metrics_snapshot={'chart_insights': {'density_trend': {'category': 'X', 'title': 'Y', 'insight': 'Z', 'action': 'A'}}},
            trends=[],
            actions=[],
            expires_at=timezone.now() + timedelta(hours=2),
        )
        refreshed = get_or_generate_insight(agri, 'Agri', force_refresh=False)
        dest_card = refreshed.raw_metrics_snapshot['chart_insights']['top_destination_municipalities']
        assert 'Lucena City' in dest_card['title']
        assert '50' in dest_card['insight']
