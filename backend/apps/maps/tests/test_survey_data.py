import pytest
from datetime import date
from apps.maps.models import Barangay, HogSurvey
from apps.maps.services import HogSurveyService
from apps.permits.models import PermitApplication, TransportOrigin
from rest_framework.test import APIClient
from django.contrib.auth import get_user_model
from django.utils import timezone

User = get_user_model()

@pytest.fixture
def api_client():
    return APIClient()

@pytest.fixture
def agri_user(db):
    return User.objects.create_user(username='agri_test', password='password', role='Agri', phone_no='09222222224')

@pytest.mark.django_db
class TestSurveyData:
    def test_survey_data_sums_correctly(self, api_client, agri_user):
        b = Barangay.objects.create(name="Barangay A", latitude=1.0, longitude=1.0)
        
        # Create two surveys for the same barangay in the same month/year
        HogSurvey.objects.create(barangay=b, survey_date="2026-06-01", farmer_name="Farmer A", total_pigs=10, inahin=5, fattener=5)
        HogSurvey.objects.create(barangay=b, survey_date="2026-06-15", farmer_name="Farmer B", total_pigs=20, inahin=10, fattener=10)
        
        api_client.force_authenticate(user=agri_user)
        response = api_client.get("/hog-survey/survey_data/", {"year": 2026, "month": 6})
        
        assert response.status_code == 200
        data = response.data
        assert len(data) == 1
        assert data[0]["barangay"] == "Barangay A"
        assert data[0]["total_pigs"] == 30  # 10 + 20
        assert data[0]["breakdown"]["inahin"] == 15  # 5 + 10

    def test_survey_data_defaults_to_latest_year(self, api_client, agri_user):
        b = Barangay.objects.create(name="Barangay A", latitude=1.0, longitude=1.0)
        
        # Create surveys in different years
        HogSurvey.objects.create(barangay=b, survey_date="2025-06-01", total_pigs=100, fattener=100)
        HogSurvey.objects.create(barangay=b, survey_date="2026-06-01", total_pigs=200, fattener=200)
        
        api_client.force_authenticate(user=agri_user)
        # No filters should default to latest year (2026)
        response = api_client.get("/hog-survey/survey_data/")
        
        assert response.status_code == 200
        data = response.data
        assert len(data) == 1
        assert data[0]["total_pigs"] == 200  # Should only count 2026

@pytest.mark.django_db
class TestTransportVolume:
    def _make_app(self, farmer, status, transport_date=None):
        return PermitApplication.objects.create(
            farmer=farmer,
            status=status,
            destination="Lucena",
            transport_date=transport_date or timezone.now().date(),
            purpose="Slaughter",
        )

    def test_transport_volume_aggregates_origins_and_zero_fills(self, agri_user):
        farmer = User.objects.create_user(
            username="vol_farmer", email="vol_farmer@example.com", password="password", role="Farmer", phone_no="09555555555"
        )

        stable = Barangay.objects.create(name="Stable B", latitude=10.0, longitude=10.0)
        light = Barangay.objects.create(name="Light B", latitude=10.1, longitude=10.1)
        moderate = Barangay.objects.create(name="Moderate B", latitude=10.2, longitude=10.2)
        heavy = Barangay.objects.create(name="Heavy B", latitude=10.3, longitude=10.3)

        # A DRAFT application is NOT counted even if it has an origin -> 0 / Stable
        draft_app = self._make_app(farmer, PermitApplication.Status.DRAFT)
        TransportOrigin.objects.create(application=draft_app, barangay=stable, inahin=500)

        # RELEASED -> counted
        light_app = self._make_app(farmer, PermitApplication.Status.RELEASED)
        TransportOrigin.objects.create(application=light_app, barangay=light, inahin=10)

        # Sum across RELEASED permits only; PAYMENT_PENDING is excluded from confirmed outflows
        moderate_released_1 = self._make_app(farmer, PermitApplication.Status.RELEASED)
        TransportOrigin.objects.create(application=moderate_released_1, barangay=moderate, fattener=20)
        moderate_released_2 = self._make_app(farmer, PermitApplication.Status.RELEASED)
        TransportOrigin.objects.create(application=moderate_released_2, barangay=moderate, inahin=30)
        moderate_pending = self._make_app(farmer, PermitApplication.Status.PAYMENT_PENDING)
        TransportOrigin.objects.create(application=moderate_pending, barangay=moderate, grower=40)

        heavy_app = self._make_app(farmer, PermitApplication.Status.RELEASED)
        TransportOrigin.objects.create(application=heavy_app, barangay=heavy, inahin=150)

        payload = HogSurveyService.calculate_transport_volume()
        by_name = {entry["barangay"]: entry for entry in payload}

        assert by_name["Stable B"]["total_transported"] == 0
        assert by_name["Stable B"]["volume_level"] == "Stable"

        assert by_name["Light B"]["total_transported"] == 10
        assert by_name["Light B"]["volume_level"] == "Light"

        assert by_name["Moderate B"]["total_transported"] == 50
        assert by_name["Moderate B"]["volume_level"] == "Moderate"

        assert by_name["Heavy B"]["total_transported"] == 150
        assert by_name["Heavy B"]["volume_level"] == "Heavy"

        assert set(by_name["Light B"].keys()) == {
            "barangay", "total_transported", "volume_level", "latitude", "longitude",
        }
        assert float(by_name["Light B"]["latitude"]) == float(light.latitude)
        assert float(by_name["Light B"]["longitude"]) == float(light.longitude)

    def test_transport_volume_filters_by_census_quarter(self, api_client, agri_user):
        farmer = User.objects.create_user(
            username="period_farmer", email="period_farmer@example.com", password="password", role="Farmer", phone_no="09555555556"
        )
        barangay = Barangay.objects.create(name="Period B")
        q3 = self._make_app(farmer, PermitApplication.Status.RELEASED, date(2026, 9, 30))
        q4 = self._make_app(farmer, PermitApplication.Status.RELEASED, date(2026, 10, 1))
        TransportOrigin.objects.create(application=q3, barangay=barangay, fattener=30)
        TransportOrigin.objects.create(application=q4, barangay=barangay, fattener=4)

        assert HogSurveyService.calculate_transport_volume(2026, 3)[0]["total_transported"] == 30
        assert HogSurveyService.calculate_transport_volume(2026, 4)[0]["total_transported"] == 4

        api_client.force_authenticate(user=agri_user)
        response = api_client.get("/barangay/transport_volume/?year=2026&quarter=4")
        assert response.status_code == 200
        assert response.data[0]["total_transported"] == 4
        assert api_client.get("/barangay/transport_volume/?year=2026").status_code == 400
        assert api_client.get("/barangay/transport_volume/?year=2026&quarter=5").status_code == 400


@pytest.mark.django_db
class TestBarangayDirectory:
    def test_directory_returns_staff_surveyed_raisers_and_registered_farmers(self, api_client, agri_user):
        lutucan = Barangay.objects.create(name="Lutucan Directory")
        other_bg = Barangay.objects.create(name="Other Directory")

        staff = User.objects.create_user(
            username="brgy_staff_dir",
            email="brgy_staff_dir@example.com",
            password="password",
            first_name="Ernesto",
            last_name="Vega",
            role="Barangay",
            barangay=lutucan,
            phone_no="09171112222",
        )
        farmer = User.objects.create_user(
            username="farmer_dir",
            email="farmer_dir@example.com",
            password="password",
            first_name="Lucio",
            last_name="Santos",
            role="Farmer",
            barangay=lutucan,
            phone_no="09173334444",
            verification_status=User.VerificationStatus.VERIFIED,
        )
        # Other barangay staff/farmer should not leak into Lutucan directory
        User.objects.create_user(
            username="other_staff_dir",
            email="other_staff_dir@example.com",
            password="password",
            role="Barangay",
            barangay=other_bg,
            phone_no="09175556666",
        )

        # Two observations for same raiser in Q3 -> latest observation wins (40 pigs, not 10)
        HogSurvey.objects.create(
            barangay=lutucan,
            farmer_name="Mang Juan",
            contact_number="09180000001",
            survey_date=date(2026, 7, 10),
            fattener=10,
            total_pigs=10,
        )
        HogSurvey.objects.create(
            barangay=lutucan,
            farmer_name="mang juan",
            contact_number="09180000001",
            survey_date=date(2026, 9, 15),
            fattener=40,
            total_pigs=40,
        )
        HogSurvey.objects.create(
            barangay=lutucan,
            farmer_name="Aling Maria",
            contact_number="09180000002",
            survey_date=date(2026, 8, 20),
            fattener=95,
            total_pigs=95,
        )
        # Different quarter should be excluded
        HogSurvey.objects.create(
            barangay=lutucan,
            farmer_name="Q4 Raiser",
            survey_date=date(2026, 10, 5),
            fattener=500,
            total_pigs=500,
        )

        api_client.force_authenticate(user=agri_user)
        response = api_client.get(f"/barangay/{lutucan.pk}/directory/?year=2026&quarter=3")
        assert response.status_code == 200
        data = response.data
        assert data["barangay"] == {"id": lutucan.pk, "name": "Lutucan Directory"}
        assert data["period"] == {"year": 2026, "quarter": 3}

        assert len(data["barangay_staff"]) == 1
        assert data["barangay_staff"][0]["id"] == staff.id
        assert data["barangay_staff"][0]["full_name"] == "Ernesto Vega"
        assert data["barangay_staff"][0]["phone_no"] == "09171112222"

        # Sorted by total_pigs descending, deduplicated per raiser
        assert [(r["farmer_name"], r["total_pigs"]) for r in data["surveyed_raisers"]] == [
            ("Aling Maria", 95),
            ("mang juan", 40),
        ]

        assert len(data["registered_farmers"]) == 1
        assert data["registered_farmers"][0]["id"] == farmer.id
        assert data["registered_farmers"][0]["full_name"] == "Lucio Santos"
        assert data["registered_farmers"][0]["verification_status"] == "VERIFIED"

    def test_directory_enforces_dpa_role_restrictions(self, api_client):
        bg_a = Barangay.objects.create(name="DPA Bg A")
        bg_b = Barangay.objects.create(name="DPA Bg B")

        farmer = User.objects.create_user(
            username="dpa_farmer", email="dpa_farmer@example.com", password="password",
            role="Farmer", barangay=bg_a, phone_no="09191110001",
        )
        inspector = User.objects.create_user(
            username="dpa_inspector", email="dpa_inspector@example.com", password="password",
            role="Inspector", phone_no="09191110002",
        )
        brgy_official = User.objects.create_user(
            username="dpa_brgy", email="dpa_brgy@example.com", password="password",
            role="Barangay", barangay=bg_a, phone_no="09191110003",
        )

        # Unauthenticated -> 401
        assert api_client.get(f"/barangay/{bg_a.pk}/directory/").status_code == 401

        # Farmer & Inspector -> 403
        api_client.force_authenticate(user=farmer)
        assert api_client.get(f"/barangay/{bg_a.pk}/directory/").status_code == 403

        api_client.force_authenticate(user=inspector)
        assert api_client.get(f"/barangay/{bg_a.pk}/directory/").status_code == 403

        # Barangay official -> 200 on own barangay, 403 on other barangay
        api_client.force_authenticate(user=brgy_official)
        assert api_client.get(f"/barangay/{bg_a.pk}/directory/").status_code == 200
        assert api_client.get(f"/barangay/{bg_b.pk}/directory/").status_code == 403

    def test_directory_includes_released_permits_for_period(self, api_client, agri_user):
        bg = Barangay.objects.create(name="Outflow Trace Bg")
        farmer = User.objects.create_user(
            username="trace_farmer", email="trace_farmer@example.com", password="password",
            role="Farmer", barangay=bg, phone_no="09192220001",
        )
        released_q4 = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.RELEASED,
            destination="Lucena Slaughterhouse",
            transport_date=date(2026, 10, 6),
            purpose="Slaughter",
        )
        TransportOrigin.objects.create(application=released_q4, barangay=bg, fattener=13)

        # Non-released permit and other-quarter permit should be excluded
        draft_q4 = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.DRAFT,
            destination="Manila",
            transport_date=date(2026, 10, 10),
            purpose="Slaughter",
        )
        TransportOrigin.objects.create(application=draft_q4, barangay=bg, fattener=25)

        released_q3 = PermitApplication.objects.create(
            farmer=farmer,
            status=PermitApplication.Status.RELEASED,
            destination="Batangas",
            transport_date=date(2026, 8, 15),
            purpose="Slaughter",
        )
        TransportOrigin.objects.create(application=released_q3, barangay=bg, fattener=40)

        api_client.force_authenticate(user=agri_user)
        res = api_client.get(f"/barangay/{bg.pk}/directory/", {"year": 2026, "quarter": 4})
        assert res.status_code == 200
        permits = res.data["released_permits"]
        assert len(permits) == 1
        assert permits[0]["id"] == released_q4.pk
        assert permits[0]["application_id"] == released_q4.application_id
        assert permits[0]["pigs"] == 13
        assert permits[0]["destination"] == "Lucena Slaughterhouse"
        assert permits[0]["transport_date"] == "2026-10-06"


@pytest.mark.django_db
class TestAnnualAndYearComparison:
    # Simple ~1km x 1km square polygon near Sariaya so area_km2 & pigs_per_km2 are computed
    SQUARE_GEOJSON = [[
        [121.50, 13.95],
        [121.51, 13.95],
        [121.51, 13.96],
        [121.50, 13.96],
        [121.50, 13.95],
    ]]

    def test_full_year_survey_transport_and_directory(self, api_client, agri_user):
        from django.core.cache import cache
        cache.clear()

        bg = Barangay.objects.create(name="Annual Brgy", geojson=self.SQUARE_GEOJSON)
        farmer = User.objects.create_user(
            username="annual_farmer", password="password", role="Farmer", phone_no="09190001111"
        )

        # Same raiser in Q1 and Q4 -> annual census keeps latest (80), not sum (110)
        HogSurvey.objects.create(barangay=bg, farmer_name="Juan", survey_date=date(2026, 2, 10), fattener=30, total_pigs=30)
        HogSurvey.objects.create(barangay=bg, farmer_name="juan", survey_date=date(2026, 11, 5), fattener=80, total_pigs=80)
        # Distinct raiser in Q2 -> included (+20 => 100 total)
        HogSurvey.objects.create(barangay=bg, farmer_name="Maria", survey_date=date(2026, 5, 12), fattener=20, total_pigs=20)

        # Permits across Q1 and Q4 -> annual transport sums all quarters (15 + 25 = 40)
        p1 = PermitApplication.objects.create(farmer=farmer, status=PermitApplication.Status.RELEASED, destination="Lucena", transport_date=date(2026, 3, 1))
        TransportOrigin.objects.create(application=p1, barangay=bg, fattener=15)
        p2 = PermitApplication.objects.create(farmer=farmer, status=PermitApplication.Status.RELEASED, destination="Manila", transport_date=date(2026, 10, 15))
        TransportOrigin.objects.create(application=p2, barangay=bg, fattener=25)

        api_client.force_authenticate(user=agri_user)

        survey_res = api_client.get("/hog-survey/survey_data/", {"year": 2026, "quarter": "all"})
        assert survey_res.status_code == 200
        assert survey_res.data[0]["quarter"] == "all"
        assert survey_res.data[0]["total_pigs"] == 100
        assert survey_res.data[0]["raiser_count"] == 2
        assert survey_res.data[0]["pigs_per_km2"] is not None

        vol_res = api_client.get("/barangay/transport_volume/", {"year": 2026, "quarter": "all"})
        assert vol_res.status_code == 200
        assert vol_res.data[0]["total_transported"] == 40

        dir_res = api_client.get(f"/barangay/{bg.pk}/directory/", {"year": 2026, "quarter": "all"})
        assert dir_res.status_code == 200
        assert len(dir_res.data["surveyed_raisers"]) == 2
        assert len(dir_res.data["released_permits"]) == 2

    def test_compare_endpoint_covers_all_three_layers_full_year(self, api_client, agri_user):
        from django.core.cache import cache
        cache.clear()

        b1 = Barangay.objects.create(name="Compare A", geojson=self.SQUARE_GEOJSON)
        b2 = Barangay.objects.create(name="Compare B", geojson=self.SQUARE_GEOJSON)
        farmer = User.objects.create_user(
            username="cmp_farmer", password="password", role="Farmer", phone_no="09190002222"
        )

        # Compare A: 2025 -> 100 pigs, 2026 -> 180 pigs (+80, growth_high)
        HogSurvey.objects.create(barangay=b1, farmer_name="R1", survey_date=date(2025, 3, 1), fattener=100, total_pigs=100)
        HogSurvey.objects.create(barangay=b1, farmer_name="R1", survey_date=date(2026, 9, 1), fattener=180, total_pigs=180)
        # Compare B: 2025 -> 200 pigs, 2026 -> 140 pigs (-60, drop_high)
        HogSurvey.objects.create(barangay=b2, farmer_name="R2", survey_date=date(2025, 6, 1), fattener=200, total_pigs=200)
        HogSurvey.objects.create(barangay=b2, farmer_name="R2", survey_date=date(2026, 4, 1), fattener=140, total_pigs=140)

        # Outflows: Compare A 2025=20 -> 2026=90 (+70, growth_high); Compare B 2025=50 -> 2026=30 (-20, drop_mod)
        for yr, dt, brgy, qty in [
            (2025, date(2025, 2, 10), b1, 20),
            (2026, date(2026, 1, 15), b1, 40),
            (2026, date(2026, 11, 20), b1, 50),
            (2025, date(2025, 7, 10), b2, 50),
            (2026, date(2026, 8, 10), b2, 30),
        ]:
            app = PermitApplication.objects.create(
                farmer=farmer, status=PermitApplication.Status.RELEASED, destination="Lucena", transport_date=dt
            )
            TransportOrigin.objects.create(application=app, barangay=brgy, fattener=qty)

        api_client.force_authenticate(user=agri_user)

        # Validation checks
        assert api_client.get("/hog-survey/compare/", {"baseline_year": 2026, "target_year": 2026}).status_code == 400
        assert api_client.get("/hog-survey/compare/", {"baseline_year": 2025}).status_code == 400

        res = api_client.get("/hog-survey/compare/", {"baseline_year": 2025, "target_year": 2026})
        assert res.status_code == 200
        data = res.data
        assert data["baseline_year"] == 2025
        assert data["target_year"] == 2026
        assert data["scope"] == "year"

        # Population summary
        d_sum = data["summary"]["density"]
        assert d_sum["baseline_total"] == 300
        assert d_sum["target_total"] == 320
        assert d_sum["net_diff"] == 20
        assert d_sum["increased"] == 1
        assert d_sum["decreased"] == 1

        # Spatial density summary
        sp_sum = data["summary"]["spatial_density"]
        assert sp_sum["comparable_barangays"] == 2
        assert sp_sum["target_avg"] > sp_sum["baseline_avg"]
        assert sp_sum["net_diff"] > 0

        # Transport summary
        t_sum = data["summary"]["transport"]
        assert t_sum["baseline_total"] == 70
        assert t_sum["target_total"] == 120
        assert t_sum["net_diff"] == 50
        assert t_sum["increased"] == 1
        assert t_sum["decreased"] == 1

        # Top shifts ranked by |diff|
        assert data["top_shifts"]["density"][0]["name"] == "Compare A"
        assert data["top_shifts"]["density"][0]["diff"] == 80
        assert data["top_shifts"]["spatial_density"][0]["name"] == "Compare A"
        assert data["top_shifts"]["transport"][0]["name"] == "Compare A"
        assert data["top_shifts"]["transport"][0]["diff"] == 70

        by_name = {r["barangay"]: r for r in data["barangays"]}
        assert by_name["Compare A"]["density"]["tier"] == "growth_high"
        assert by_name["Compare B"]["density"]["tier"] == "drop_high"
        assert by_name["Compare A"]["transport"]["tier"] == "growth_high"
        assert by_name["Compare B"]["transport"]["tier"] == "drop_mod"
        assert by_name["Compare A"]["spatial_density"]["has_comparison"] is True
        assert by_name["Compare A"]["spatial_density"]["diff"] > 0

