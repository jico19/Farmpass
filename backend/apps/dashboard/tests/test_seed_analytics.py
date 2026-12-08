import pytest
from django.core.cache import cache

from apps.api.models import User
from apps.dashboard.services import (
    get_agri_dashboard_data,
    get_barangay_dashboard_data,
    get_farmer_dashboard_data,
    get_inspector_dashboard_data,
    get_opv_dashboard_data,
)
from apps.permits.models import PermitApplication
from scripts import seed_realistic_operations


@pytest.mark.django_db
class TestSeedAnalyticsReconciliation:
    def test_applications_count_enforces_100_to_500_bounds(self):
        with pytest.raises(ValueError, match="between 100 and 500"):
            seed_realistic_operations.run("--mode", "preview", "--applications", "50")

        with pytest.raises(ValueError, match="between 100 and 500"):
            seed_realistic_operations.run("--mode", "preview", "--applications", "600")

    def test_seeded_operations_populate_all_five_role_analytics(self, settings):
        settings.DEBUG = True
        cache.clear()

        seed_realistic_operations.run(total_applications=140, clean=True, seed=42)
        assert PermitApplication.objects.count() == 140

        # 1. Agri analytics
        agri_data = get_agri_dashboard_data()
        assert agri_data["kpis"]["permits_released_30d"] > 0
        assert agri_data["kpis"]["swine_shipped_30d"] > 0
        assert agri_data["kpis"]["revenue_30d"] > 0
        assert len(agri_data["charts"]["stock_vs_outflow"]) > 0
        assert any(s["count"] > 0 for s in agri_data["charts"]["stage_bottlenecks"])
        assert sum(r["local"] for r in agri_data["charts"]["trade_flow"]) > 0
        assert sum(r["external"] for r in agri_data["charts"]["trade_flow"]) > 0
        assert sum(r["digital"] for r in agri_data["charts"]["revenue_by_channel"]) > 0
        assert sum(r["otc"] for r in agri_data["charts"]["revenue_by_channel"]) > 0

        # 2. OPV analytics
        opv_data = get_opv_dashboard_data()
        assert opv_data["kpis"]["validations_processed_30d"] > 0
        assert len(opv_data["charts"]["validation_outcome_trend"]) > 0
        assert sum(b["count"] for b in opv_data["charts"]["turnaround_buckets"]) > 0
        assert len(opv_data["charts"]["rejection_reasons"]) >= 2
        assert len(opv_data["charts"]["top_corridors"]) > 0

        # 3. Farmer analytics
        farmer = User.objects.filter(role="Farmer").first()
        farmer_data = get_farmer_dashboard_data(farmer)
        assert farmer_data["kpis"]["total_applications"] > 0
        assert len(farmer_data["charts"]["approval_funnel"]) == 4
        assert len(farmer_data["charts"]["top_destinations"]) > 0

        # 4. Inspector analytics
        inspector = User.objects.filter(role="Inspector").first()
        insp_data = get_inspector_dashboard_data(inspector)
        assert len(insp_data["charts"]["daily_coverage"]) > 0
        assert sum(h["count"] for h in insp_data["charts"]["peak_activity"]) > 0

        # 5. Barangay analytics
        brgy_user = User.objects.filter(role="Barangay", barangay__isnull=False).first()
        brgy_data = get_barangay_dashboard_data(brgy_user)
        assert brgy_data["kpis"]["total_pigs"] > 0
        assert len(brgy_data["charts"]["stage_breakdown"]) == 6
        assert len(brgy_data["charts"]["stock_vs_outflow_history"]) > 0
        assert len(brgy_data["charts"]["top_raisers"]) > 0

        # 6. Current-quarter census vs. outflow reconciliation (no unreported origins or census overruns)
        from django.utils import timezone
        from apps.maps.census import census_rows, quarter_of
        from apps.maps.models import Barangay, HogSurvey
        from apps.maps.services import HogSurveyService

        today = timezone.localdate()
        cur_year, cur_quarter = quarter_of(today)
        cur_surveys = HogSurvey.objects.filter(
            survey_date__year=cur_year,
            survey_date__quarter=cur_quarter,
            survey_date__lte=today,
        )
        census_by_bg = {
            row["barangay"]: row["total_pigs"] or 0
            for row in census_rows(cur_surveys, (cur_year, cur_quarter), Barangay.objects.all())
        }
        outflows = HogSurveyService._compute_transport_volume(year=cur_year, quarter=cur_quarter)
        assert any(v > 0 for v in census_by_bg.values())
        assert any(row["total_transported"] > 0 for row in outflows)
        for row in outflows:
            shipped = row["total_transported"]
            if shipped > 0:
                surveyed = census_by_bg.get(row["barangay"], 0)
                assert surveyed >= shipped, (
                    f"{row['barangay']} has {shipped} released pigs vs {surveyed} surveyed in Q{cur_quarter} {cur_year}"
                )
