from django.db.models import Sum, Q
from apps.api.utils import parse_date_range_strings
from apps.permits.models import PermitApplication, TransportOrigin
from .models import Barangay, HogSurvey
from apps.api.cache_utils import get_cache_version, get_or_set_cached_data

class HogSurveyService:
    @staticmethod
    def import_csv(file_obj, barangay_restriction=None):
        from .survey_import import import_surveys
        report = import_surveys(file_obj, barangay_restriction)
        return report["imported"], report["errors"]

    @staticmethod
    def _compute_transport_volume(year=None, quarter=None):
        """
        Calculates the total number of pigs being transported out of each barangay
        based on active/released permits.
        Supports exact (year, quarter) or full-year (year, 'all').
        """
        # Count only RELEASED permits so confirmed outflows match actual stock deductions.
        active_origins = TransportOrigin.objects.filter(
            application__status=PermitApplication.Status.RELEASED
        )
        if year is not None and str(quarter).lower() == "all":
            active_origins = active_origins.filter(
                application__transport_date__year=year,
            )
        elif year is not None and quarter is not None:
            active_origins = active_origins.filter(
                application__transport_date__year=year,
                application__transport_date__quarter=quarter,
            )
        active_origins = active_origins.values("barangay__name").annotate(
            total_transported=Sum("number_of_pigs")
        )

        # Convert volume_data to a dictionary for faster lookups
        volume_map = {
            v["barangay__name"]: v["total_transported"] for v in active_origins
        }

        volume_payload = []
        # Get all barangays to ensure we return 0 for those with no transport activity
        all_barangays = Barangay.objects.all()

        for b in all_barangays:
            total = volume_map.get(b.name, 0)

            # Classification for Transport Volume
            if total == 0:
                level = "Stable"
            elif total < 20:
                level = "Light"
            elif total < 100:
                level = "Moderate"
            elif total < 300:
                level = "Heavy"
            else:
                level = "Congested"

            volume_payload.append(
                {
                    "barangay": b.name,
                    "total_transported": total,
                    "volume_level": level,
                    "latitude": b.latitude,
                    "longitude": b.longitude,
                }
            )

        return volume_payload

    @staticmethod
    def calculate_transport_volume(year=None, quarter=None):
        cache_key = "maps:transport_volume"
        if year is not None and quarter is not None:
            version = get_cache_version("maps:transport_volume:version")
            q_label = "all" if str(quarter).lower() == "all" else f"q{quarter}"
            cache_key = f"{cache_key}:v{version}:{year}:{q_label}"
        return get_or_set_cached_data(
            cache_key,
            lambda: HogSurveyService._compute_transport_volume(year, quarter),
            timeout=120,
        )

    @staticmethod
    def generate_export_csv_data(start_date_str, end_date_str):
        """
        Retrieves survey data and builds CSV rows list.
        """
        queryset = HogSurvey.objects.all().order_by("-survey_date")

        start_date, end_date = parse_date_range_strings(
            start_date_str, end_date_str, default_to_today=False
        )

        if start_date:
            queryset = queryset.filter(survey_date__gte=start_date)
        if end_date:
            queryset = queryset.filter(survey_date__lte=end_date)

        rows = []
        for s in queryset:
            rows.append([
                s.barangay.name,
                s.survey_date,
                s.farmer_name or "",
                s.contact_number or "",
                s.inahin,
                s.barako,
                s.fattener,
                s.grower,
                s.bulaw,
                s.starter,
                s.total_pigs,
            ])
        return rows

    @staticmethod
    def get_aggregated_survey_data(target_month=None, start_month=None, end_month=None,
                                   target_season=None, target_year=None, target_quarter=None, compare_year=None,
                                   barangay_ids=None):
        from .census import annual_census_rows, census_rows, latest_completed_period
        from rest_framework.exceptions import ValidationError
        queryset = HogSurvey.objects.filter(survey_date__isnull=False)
        barangays = Barangay.objects.all()
        if barangay_ids is not None:
            barangays = barangays.filter(pk__in=barangay_ids)
        try:
            if target_month:
                month = int(target_month)
                if not 1 <= month <= 12:
                    raise ValueError
                queryset = queryset.filter(survey_date__month=month)
            elif start_month or end_month:
                sm, em = int(start_month), int(end_month)
                if not (1 <= sm <= 12 and 1 <= em <= 12):
                    raise ValueError
                queryset = queryset.filter(survey_date__month__range=(sm, em)) if sm <= em else queryset.filter(
                    Q(survey_date__month__gte=sm) | Q(survey_date__month__lte=em))
            elif target_season in ['wet', 'dry']:
                months = [6, 7, 8, 9, 10, 11] if target_season == 'wet' else [12, 1, 2, 3, 4, 5]
                queryset = queryset.filter(survey_date__month__in=months)
            elif target_season not in [None, '', 'all']:
                raise ValueError
            year = int(target_year) if target_year else None
            if year is not None and not 1 <= year <= 9999:
                raise ValueError

            is_full_year = str(target_quarter or "").strip().lower() == "all"
            if is_full_year:
                if year is None:
                    raise ValueError
                observations = HogSurvey.objects.filter(survey_date__year=year)
                if barangay_ids is not None:
                    observations = observations.filter(barangay_id__in=barangay_ids)
                return annual_census_rows(observations, year, barangays)

            quarter = int(target_quarter) if target_quarter not in [None, ""] else None
            if quarter is not None:
                if year is None or not 1 <= quarter <= 4:
                    raise ValueError
                period = (year, quarter)
            elif compare_year:
                other_year = int(compare_year)
                if not year or not 1 <= other_year <= 9999:
                    raise ValueError
                completed = latest_completed_period(queryset)
                quarters = set(queryset.filter(survey_date__year=year).values_list('survey_date__quarter', flat=True))
                other = set(queryset.filter(survey_date__year=other_year).values_list('survey_date__quarter', flat=True))
                if completed:
                    quarters = {q for q in quarters if (year, q) <= completed}
                    other = {q for q in other if (other_year, q) <= completed}
                common = quarters & other
                period = (year, max(common)) if common else None
            else:
                period = latest_completed_period(queryset, year=year)
        except (ValueError, TypeError):
            raise ValidationError('Invalid census calendar filters.') from None
        # Calendar filters select a quarter. All observations in that quarter count.
        observations = HogSurvey.objects.filter(survey_date__year=period[0], survey_date__quarter=period[1]) if period else []
        if period and barangay_ids is not None:
            observations = observations.filter(barangay_id__in=barangay_ids)
        return census_rows(observations, period, barangays)

    @staticmethod
    def _classify_delta_tier(diff, high_threshold):
        if diff is None:
            return "no_data"
        if diff >= high_threshold:
            return "growth_high"
        if diff > 0:
            return "growth_mod"
        if diff <= -high_threshold:
            return "drop_high"
        if diff < 0:
            return "drop_mod"
        return "stable"

    @staticmethod
    def _pct_change(diff, baseline):
        if diff is None or baseline is None or baseline == 0:
            return None
        return round((diff / baseline) * 100.0, 1)

    @staticmethod
    def _compute_year_comparison(baseline_year, target_year, barangay_ids=None):
        """Server-side full-year comparison across all 3 map layers:
        Population (density), True density (spatial_density, pigs/km²), and Permit outflows (transport).
        """
        from .census import annual_census_rows, polygon_area_km2

        barangays_qs = Barangay.objects.all().order_by("name")
        if barangay_ids is not None:
            barangays_qs = barangays_qs.filter(pk__in=barangay_ids)
        barangays = list(barangays_qs)

        base_obs = HogSurvey.objects.filter(survey_date__year=baseline_year)
        targ_obs = HogSurvey.objects.filter(survey_date__year=target_year)
        if barangay_ids is not None:
            base_obs = base_obs.filter(barangay_id__in=barangay_ids)
            targ_obs = targ_obs.filter(barangay_id__in=barangay_ids)

        base_census = {row["barangay"]: row for row in annual_census_rows(base_obs, baseline_year, barangays)}
        targ_census = {row["barangay"]: row for row in annual_census_rows(targ_obs, target_year, barangays)}

        base_transport = {
            row["barangay"]: int(row["total_transported"] or 0)
            for row in HogSurveyService._compute_transport_volume(baseline_year, "all")
        }
        targ_transport = {
            row["barangay"]: int(row["total_transported"] or 0)
            for row in HogSurveyService._compute_transport_volume(target_year, "all")
        }

        barangay_rows = []
        # Municipal summary accumulators
        pop_base_total = 0
        pop_targ_total = 0
        pop_comp = pop_inc = pop_dec = pop_stable = 0

        sp_area_total = 0.0
        sp_base_pigs = 0
        sp_targ_pigs = 0
        sp_comp = sp_inc = sp_dec = sp_stable = 0

        tr_base_total = 0
        tr_targ_total = 0
        tr_inc = tr_dec = tr_stable = 0

        density_shifts = []
        spatial_shifts = []
        transport_shifts = []

        for b in barangays:
            bc = base_census.get(b.name, {})
            tc = targ_census.get(b.name, {})
            area_km2 = tc.get("area_km2") if tc.get("area_km2") is not None else polygon_area_km2(b.geojson)

            # 1. Population (density) layer
            both_obs = bool(bc.get("has_observations")) and bool(tc.get("has_observations"))
            b_pigs = int(bc["total_pigs"]) if bc.get("has_observations") and bc.get("total_pigs") is not None else None
            t_pigs = int(tc["total_pigs"]) if tc.get("has_observations") and tc.get("total_pigs") is not None else None
            p_diff = (t_pigs - b_pigs) if both_obs and b_pigs is not None and t_pigs is not None else None
            p_pct = HogSurveyService._pct_change(p_diff, b_pigs)
            p_tier = HogSurveyService._classify_delta_tier(p_diff, high_threshold=51)

            if p_diff is not None:
                pop_comp += 1
                pop_base_total += b_pigs
                pop_targ_total += t_pigs
                if p_diff > 0:
                    pop_inc += 1
                elif p_diff < 0:
                    pop_dec += 1
                else:
                    pop_stable += 1
                if p_diff != 0:
                    density_shifts.append({
                        "name": b.name,
                        "baseline": b_pigs,
                        "target": t_pigs,
                        "diff": p_diff,
                        "pct_change": p_pct,
                        "tier": p_tier,
                    })

            # 2. True spatial density (pigs/km²) layer
            b_sp = bc.get("pigs_per_km2") if bc.get("has_observations") else None
            t_sp = tc.get("pigs_per_km2") if tc.get("has_observations") else None
            sp_has = both_obs and b_sp is not None and t_sp is not None
            sp_diff = round(float(t_sp) - float(b_sp), 1) if sp_has else None
            sp_pct = HogSurveyService._pct_change(sp_diff, b_sp)
            sp_tier = HogSurveyService._classify_delta_tier(sp_diff, high_threshold=25.0)

            if sp_has:
                sp_comp += 1
                if area_km2:
                    sp_area_total += float(area_km2)
                    sp_base_pigs += b_pigs or 0
                    sp_targ_pigs += t_pigs or 0
                if sp_diff > 0:
                    sp_inc += 1
                elif sp_diff < 0:
                    sp_dec += 1
                else:
                    sp_stable += 1
                if sp_diff != 0:
                    spatial_shifts.append({
                        "name": b.name,
                        "baseline": b_sp,
                        "target": t_sp,
                        "diff": sp_diff,
                        "pct_change": sp_pct,
                        "area_km2": area_km2,
                        "tier": sp_tier,
                    })

            # 3. Permit outflows (transport) layer — zero-filled for all barangays
            b_tr = base_transport.get(b.name, 0)
            t_tr = targ_transport.get(b.name, 0)
            tr_diff = t_tr - b_tr
            tr_pct = HogSurveyService._pct_change(tr_diff, b_tr)
            tr_tier = HogSurveyService._classify_delta_tier(tr_diff, high_threshold=51)

            tr_base_total += b_tr
            tr_targ_total += t_tr
            if tr_diff > 0:
                tr_inc += 1
            elif tr_diff < 0:
                tr_dec += 1
            else:
                tr_stable += 1
            if tr_diff != 0:
                transport_shifts.append({
                    "name": b.name,
                    "baseline": b_tr,
                    "target": t_tr,
                    "diff": tr_diff,
                    "pct_change": tr_pct,
                    "tier": tr_tier,
                })

            barangay_rows.append({
                "id": b.pk,
                "barangay": b.name,
                "area_km2": area_km2,
                "density": {
                    "baseline": b_pigs,
                    "target": t_pigs,
                    "diff": p_diff,
                    "pct_change": p_pct,
                    "tier": p_tier,
                    "has_comparison": p_diff is not None,
                },
                "spatial_density": {
                    "baseline": b_sp,
                    "target": t_sp,
                    "diff": sp_diff,
                    "pct_change": sp_pct,
                    "tier": sp_tier,
                    "has_comparison": sp_has,
                },
                "transport": {
                    "baseline": b_tr,
                    "target": t_tr,
                    "diff": tr_diff,
                    "pct_change": tr_pct,
                    "tier": tr_tier,
                    "has_comparison": True,
                },
            })

        def _rank_shifts(items):
            ordered = sorted(items, key=lambda r: (-abs(r["diff"]), r["name"]))[:5]
            return [{"rank": idx + 1, **row} for idx, row in enumerate(ordered)]

        pop_net = pop_targ_total - pop_base_total
        sp_base_avg = round(sp_base_pigs / sp_area_total, 1) if sp_area_total > 0 else None
        sp_targ_avg = round(sp_targ_pigs / sp_area_total, 1) if sp_area_total > 0 else None
        sp_net = round(sp_targ_avg - sp_base_avg, 1) if (sp_base_avg is not None and sp_targ_avg is not None) else None
        tr_net = tr_targ_total - tr_base_total

        return {
            "baseline_year": baseline_year,
            "target_year": target_year,
            "scope": "year",
            "summary": {
                "density": {
                    "baseline_total": pop_base_total,
                    "target_total": pop_targ_total,
                    "net_diff": pop_net,
                    "pct_change": HogSurveyService._pct_change(pop_net, pop_base_total),
                    "comparable_barangays": pop_comp,
                    "increased": pop_inc,
                    "decreased": pop_dec,
                    "stable": pop_stable,
                },
                "spatial_density": {
                    "baseline_avg": sp_base_avg,
                    "target_avg": sp_targ_avg,
                    "net_diff": sp_net,
                    "pct_change": HogSurveyService._pct_change(sp_net, sp_base_avg),
                    "comparable_barangays": sp_comp,
                    "observed_area_km2": round(sp_area_total, 2),
                    "increased": sp_inc,
                    "decreased": sp_dec,
                    "stable": sp_stable,
                },
                "transport": {
                    "baseline_total": tr_base_total,
                    "target_total": tr_targ_total,
                    "net_diff": tr_net,
                    "pct_change": HogSurveyService._pct_change(tr_net, tr_base_total),
                    "comparable_barangays": len(barangays),
                    "increased": tr_inc,
                    "decreased": tr_dec,
                    "stable": tr_stable,
                },
            },
            "top_shifts": {
                "density": _rank_shifts(density_shifts),
                "spatial_density": _rank_shifts(spatial_shifts),
                "transport": _rank_shifts(transport_shifts),
            },
            "barangays": barangay_rows,
        }

    @staticmethod
    def compare_years(baseline_year, target_year, barangay_ids=None):
        survey_ver = get_cache_version("maps:survey:version")
        tv_ver = get_cache_version("maps:transport_volume:version")
        scope = "all" if barangay_ids is None else ",".join(str(i) for i in sorted(barangay_ids))
        cache_key = f"maps:compare:v{survey_ver}:{tv_ver}:{baseline_year}:{target_year}:{scope}"
        return get_or_set_cached_data(
            cache_key,
            lambda: HogSurveyService._compute_year_comparison(baseline_year, target_year, barangay_ids),
            timeout=120,
        )
