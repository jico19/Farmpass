import pytest
from django.core.cache import cache
from apps.api.models import User
from apps.dashboard.services import (
    get_agri_dashboard_data,
    get_opv_dashboard_data,
    get_farmer_dashboard_data,
    get_inspector_dashboard_data,
)
from apps.maps.services import HogSurveyService
from apps.api.cache_utils import invalidate_cache_keys


@pytest.mark.django_db
class TestQueryHeavyCaching:
    def setup_method(self):
        cache.clear()

    def teardown_method(self):
        cache.clear()

    def test_agri_dashboard_data_caches_response(self):
        key = "dashboard:agri_metrics"
        assert cache.get(key) is None

        data_first = get_agri_dashboard_data()
        assert cache.get(key) is not None
        assert cache.get(key) == data_first

        # Verify second call returns identical cached dictionary
        data_second = get_agri_dashboard_data()
        assert data_second == data_first

        # Invalidate
        invalidate_cache_keys(key)
        assert cache.get(key) is None

    def test_opv_dashboard_data_caches_response(self):
        key = "dashboard:opv_metrics"
        assert cache.get(key) is None

        data_first = get_opv_dashboard_data()
        assert cache.get(key) is not None
        assert cache.get(key) == data_first

    def test_farmer_dashboard_data_caches_per_user(self):
        farmer = User.objects.create_user(
            username="cache_farmer",
            role="Farmer",
            password="password",
            phone_no="09111111111"
        )
        key = f"dashboard:farmer_metrics:{farmer.id}"
        assert cache.get(key) is None

        data_first = get_farmer_dashboard_data(farmer)
        assert cache.get(key) is not None
        assert cache.get(key) == data_first

    def test_inspector_dashboard_data_caches_per_user(self):
        inspector = User.objects.create_user(
            username="cache_inspector",
            role="Inspector",
            password="password",
            phone_no="09222222222"
        )
        key = f"dashboard:inspector_metrics:{inspector.id}"
        assert cache.get(key) is None

        data_first = get_inspector_dashboard_data(inspector)
        assert cache.get(key) is not None
        assert cache.get(key) == data_first

    def test_maps_transport_volume_caches_response(self):
        key = "maps:transport_volume"
        assert cache.get(key) is None

        data_first = HogSurveyService.calculate_transport_volume()
        assert cache.get(key) is not None
        assert cache.get(key) == data_first

    def test_maps_survey_data_reads_fresh_census(self):
        from apps.maps.models import Barangay, HogSurvey
        barangay = Barangay.objects.create(name="Fresh census")
        first = HogSurveyService.get_aggregated_survey_data()
        assert first[0]["total_pigs"] is None
        HogSurvey.objects.create(barangay=barangay, farmer_name="Raiser", survey_date="2026-06-30",
                                 fattener=12, total_pigs=12)
        second = HogSurveyService.get_aggregated_survey_data()
        assert second[0]["total_pigs"] == 12


@pytest.mark.django_db(transaction=True)
class TestDashboardCacheInvalidationOnWrite:
    def setup_method(self):
        cache.clear()

    def teardown_method(self):
        cache.clear()

    def test_status_change_invalidates_dashboard_caches_on_commit(self):
        from datetime import date
        from apps.permits.models import PermitApplication
        from apps.permits.services.application import handle_application_status_change

        farmer = User.objects.create_user(username="inv_farmer", role="Farmer", password="p", phone_no="09111111112")
        inspector = User.objects.create_user(username="inv_insp", role="Inspector", password="p", phone_no="09111111113")
        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.DRAFT,
            destination="Lucena",
            transport_date=date.today(),
        )

        # Prime caches
        get_agri_dashboard_data()
        get_opv_dashboard_data()
        get_farmer_dashboard_data(farmer)
        get_inspector_dashboard_data(inspector)
        assert cache.get("dashboard:agri_metrics") is not None
        assert cache.get("dashboard:opv_metrics") is not None
        assert cache.get(f"dashboard:farmer_metrics:{farmer.id}") is not None
        assert cache.get(f"dashboard:inspector_metrics:{inspector.id}") is not None

        handle_application_status_change(app, PermitApplication.Status.SUBMITTED)

        assert cache.get("dashboard:agri_metrics") is None
        assert cache.get("dashboard:opv_metrics") is None
        assert cache.get(f"dashboard:farmer_metrics:{farmer.id}") is None
        # Non-release transition leaves inspector cache intact
        assert cache.get(f"dashboard:inspector_metrics:{inspector.id}") is not None

    def test_inspector_scan_invalidates_farmer_and_all_inspector_caches(self):
        from datetime import date
        from apps.permits.models import PermitApplication
        from apps.inspector.services import create_inspector_log

        farmer = User.objects.create_user(username="scan_farmer", role="Farmer", password="p", phone_no="09111111114")
        inspector1 = User.objects.create_user(username="scan_insp1", role="Inspector", password="p", phone_no="09111111115")
        inspector2 = User.objects.create_user(username="scan_insp2", role="Inspector", password="p", phone_no="09111111116")
        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.RELEASED,
            destination="Lucena",
            transport_date=date.today(),
        )

        get_farmer_dashboard_data(farmer)
        get_inspector_dashboard_data(inspector1)
        get_inspector_dashboard_data(inspector2)

        create_inspector_log(inspector1, {"application": app.pk, "notes": "Checkpoint verified"})

        assert cache.get(f"dashboard:farmer_metrics:{farmer.id}") is None
        assert cache.get(f"dashboard:inspector_metrics:{inspector1.id}") is None
        assert cache.get(f"dashboard:inspector_metrics:{inspector2.id}") is None

    def test_single_hog_survey_create_invalidates_agri_metrics(self):
        from rest_framework.test import APIClient
        from apps.maps.models import Barangay

        agri = User.objects.create_user(username="inv_agri", role="Agri", password="p", phone_no="09111111117")
        barangay = Barangay.objects.create(name="Inv Brgy")
        get_agri_dashboard_data()
        assert cache.get("dashboard:agri_metrics") is not None

        client = APIClient()
        client.force_authenticate(user=agri)
        res = client.post(
            "/hog-survey/",
            {
                "barangay": barangay.id,
                "farmer_name": "Raiser One",
                "survey_date": "2026-03-15",
                "inahin": 2,
                "barako": 1,
                "fattener": 5,
                "grower": 0,
                "bulaw": 0,
                "starter": 0,
            },
            format="json",
        )
        assert res.status_code == 201
        assert cache.get("dashboard:agri_metrics") is None

    def test_quarter_transport_volume_cache_invalidates_on_release(self):
        from datetime import date
        from django.utils import timezone
        from apps.maps.models import Barangay
        from apps.permits.models import PermitApplication, TransportOrigin
        from apps.permits.services.application import handle_application_status_change

        farmer = User.objects.create_user(username="tv_farmer", role="Farmer", password="p", phone_no="09111111119")
        agri = User.objects.create_user(username="tv_agri", role="Agri", password="p", phone_no="09111111120")
        barangay = Barangay.objects.create(name="TV Brgy")
        app = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.PAYMENT_PENDING,
            destination="Lucena",
            transport_date=date(2026, 5, 10),
            mao_confirmed_at=timezone.now(),
            mao_confirmed_by=agri,
            mao_confirmation_reference="MAO-TEST-001",
        )
        TransportOrigin.objects.create(application=app, barangay=barangay, number_of_pigs=14)

        before = HogSurveyService.calculate_transport_volume(year=2026, quarter=2)
        before_row = next(r for r in before if r["barangay"] == "TV Brgy")
        assert before_row["total_transported"] == 0

        handle_application_status_change(app, PermitApplication.Status.RELEASED)

        after = HogSurveyService.calculate_transport_volume(year=2026, quarter=2)
        after_row = next(r for r in after if r["barangay"] == "TV Brgy")
        assert after_row["total_transported"] == 14
