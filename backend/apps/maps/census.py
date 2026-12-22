"""Quarterly census rules shared by maps, dashboards and imports."""
import calendar
import math
import unicodedata
from datetime import date

from django.utils import timezone

from .models import Barangay, HogSurvey

EARTH_RADIUS_KM = 6371.0088


def _ring_area_km2(ring):
    if not isinstance(ring, (list, tuple)) or len(ring) < 3:
        return 0.0
    points = []
    for pt in ring:
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            continue
        try:
            lon = float(pt[0])
            lat = float(pt[1])
        except (TypeError, ValueError):
            continue
        if math.isfinite(lon) and math.isfinite(lat):
            points.append((math.radians(lon), math.radians(lat)))
    if len(points) < 3:
        return 0.0
    total = 0.0
    n = len(points)
    for i in range(n):
        lon1, lat1 = points[i]
        lon2, lat2 = points[(i + 1) % n]
        total += (lon2 - lon1) * (2.0 + math.sin(lat1) + math.sin(lat2))
    return abs(total * EARTH_RADIUS_KM * EARTH_RADIUS_KM / 2.0)


def polygon_area_km2(geojson):
    """Compute geodesic polygon area in km² from a Barangay.geojson coordinate array."""
    if not geojson:
        return None
    if isinstance(geojson, dict):
        coords = geojson.get("coordinates")
    else:
        coords = geojson
    if not isinstance(coords, (list, tuple)) or not coords:
        return None

    first = coords[0]
    if not isinstance(first, (list, tuple)) or not first:
        return None

    # Single linear ring: [[lon, lat], ...]
    if isinstance(first[0], (int, float)):
        area = _ring_area_km2(coords)
    # Polygon (outer ring + optional holes): [[[lon, lat], ...], ...]
    elif isinstance(first[0], (list, tuple)) and first[0] and isinstance(first[0][0], (int, float)):
        outer = _ring_area_km2(coords[0])
        holes = sum(_ring_area_km2(hole) for hole in coords[1:])
        area = max(0.0, outer - holes)
    # MultiPolygon: [[[[lon, lat], ...]], ...]
    elif (
        isinstance(first[0], (list, tuple))
        and first[0]
        and isinstance(first[0][0], (list, tuple))
    ):
        area = sum(
            max(0.0, _ring_area_km2(poly[0]) - sum(_ring_area_km2(h) for h in poly[1:]))
            for poly in coords
            if isinstance(poly, (list, tuple)) and poly
        )
    else:
        return None

    return round(area, 3) if area > 0 else None


def classify_spatial_density(pigs_per_km2, has_observations=True):
    """Classify barangay swine spatial concentration (pigs/km²)."""
    if not has_observations or pigs_per_km2 is None:
        return "No data"
    if pigs_per_km2 <= 0:
        return "None"
    if pigs_per_km2 < 25:
        return "Low"
    if pigs_per_km2 < 100:
        return "Medium"
    if pigs_per_km2 < 200:
        return "High"
    return "Very High"


def normalize(value):
    value = unicodedata.normalize("NFKD", value or "")
    return " ".join("".join(c for c in value if not unicodedata.combining(c)).casefold().split())


def quarter_of(value):
    return value.year, (value.month - 1) // 3 + 1


def quarter_end(year, quarter):
    month = quarter * 3
    return date(year, month, calendar.monthrange(year, month)[1])


def period_status(period, today=None):
    """Return calendar completion independently from reporting coverage."""
    today = timezone.localdate() if today is None else today
    return "completed" if quarter_end(*period) <= today else "in_progress"


def latest_completed_period(queryset=None, year=None, today=None):
    """Newest observed quarter whose calendar end is not after local today."""
    queryset = HogSurvey.objects.all() if queryset is None else queryset
    today = timezone.localdate() if today is None else today
    queryset = queryset.filter(survey_date__isnull=False, survey_date__lte=today)
    if year is not None:
        queryset = queryset.filter(survey_date__year=year)
    periods = queryset.values_list("survey_date__year", "survey_date__quarter").distinct()
    return max(
        (period for period in periods if quarter_end(*period) <= today),
        default=None,
    )


def classify(total):
    if total is None:
        return "No data"
    if total == 0:
        return "None"
    if total < 100:
        return "Low"
    if total < 500:
        return "Medium"
    if total < 1500:
        return "High"
    return "Very High"


def census_rows(observations, period, barangays):
    """Keep the last observation per normalized raiser identity in one quarter.

    Legacy unnamed rows cannot identify a raiser, so remain separate observations.
    Totals always come from categories, including for older inconsistent records.
    """
    barangays = list(barangays)
    allowed_ids = {b.pk for b in barangays}
    latest = {}
    for survey in observations:
        if survey.barangay_id not in allowed_ids or not survey.survey_date or quarter_of(survey.survey_date) != period:
            continue
        identity = normalize(survey.farmer_name) or ("unnamed", survey.pk if survey.pk is not None else id(survey))
        key = (survey.barangay_id, identity)
        old = latest.get(key)
        if old is None or (survey.survey_date, survey.pk or 0) > (old.survey_date, old.pk or 0):
            latest[key] = survey

    groups = {}
    for survey in latest.values():
        groups.setdefault(survey.barangay_id, []).append(survey)
    result = []
    for barangay in barangays:
        rows = groups.get(barangay.pk, [])
        breakdown = {field: sum(getattr(s, field) for s in rows) for field in HogSurvey.PIG_FIELDS}
        total = sum(breakdown.values()) if rows else None
        area_km2 = polygon_area_km2(barangay.geojson)
        pigs_per_km2 = round(total / area_km2, 1) if (total is not None and area_km2) else None
        result.append({
            "barangay": barangay.name,
            "latitude": barangay.latitude,
            "longitude": barangay.longitude,
            "area_km2": area_km2,
            "total_pigs": total,
            "pigs_per_km2": pigs_per_km2,
            "density_level": classify(total),
            "spatial_density_level": classify_spatial_density(pigs_per_km2, has_observations=bool(rows)),
            "breakdown": breakdown,
            "trend": "stable",
            "is_prediction": False,
            "census_date": quarter_end(*period).isoformat() if period else None,
            "survey_date": max(s.survey_date for s in rows).isoformat() if rows else None,
            "year": period[0] if period else None,
            "quarter": period[1] if period else None,
            "period_status": period_status(period) if period else None,
            "has_observations": bool(rows),
            "raiser_count": len(rows),
        })
    coverage = {"observed_barangays": len(groups), "total_barangays": len(result)}
    for row in result:
        row["coverage"] = coverage
    return result


def annual_census_rows(observations, year, barangays, today=None):
    """Keep the last observation per normalized raiser identity across a full calendar year.

    Prevents double-counting the same raiser across multiple quarters within one year.
    """
    today = timezone.localdate() if today is None else today
    barangays = list(barangays)
    allowed_ids = {b.pk for b in barangays}
    latest = {}
    for survey in observations:
        if survey.barangay_id not in allowed_ids or not survey.survey_date or survey.survey_date.year != year:
            continue
        identity = normalize(survey.farmer_name) or ("unnamed", survey.pk if survey.pk is not None else id(survey))
        key = (survey.barangay_id, identity)
        old = latest.get(key)
        if old is None or (survey.survey_date, survey.pk or 0) > (old.survey_date, old.pk or 0):
            latest[key] = survey

    groups = {}
    for survey in latest.values():
        groups.setdefault(survey.barangay_id, []).append(survey)

    year_end = date(year, 12, 31)
    status = "completed" if year_end <= today else "in_progress"
    result = []
    for barangay in barangays:
        rows = groups.get(barangay.pk, [])
        breakdown = {field: sum(getattr(s, field) for s in rows) for field in HogSurvey.PIG_FIELDS}
        total = sum(breakdown.values()) if rows else None
        area_km2 = polygon_area_km2(barangay.geojson)
        pigs_per_km2 = round(total / area_km2, 1) if (total is not None and area_km2) else None
        result.append({
            "barangay": barangay.name,
            "latitude": barangay.latitude,
            "longitude": barangay.longitude,
            "area_km2": area_km2,
            "total_pigs": total,
            "pigs_per_km2": pigs_per_km2,
            "density_level": classify(total),
            "spatial_density_level": classify_spatial_density(pigs_per_km2, has_observations=bool(rows)),
            "breakdown": breakdown,
            "trend": "stable",
            "is_prediction": False,
            "census_date": year_end.isoformat(),
            "survey_date": max(s.survey_date for s in rows).isoformat() if rows else None,
            "year": year,
            "quarter": "all",
            "period_status": status,
            "has_observations": bool(rows),
            "raiser_count": len(rows),
        })
    coverage = {"observed_barangays": len(groups), "total_barangays": len(result)}
    for row in result:
        row["coverage"] = coverage
    return result


def current_census(queryset=None, barangays=None):
    queryset = HogSurvey.objects.all() if queryset is None else queryset
    barangays = Barangay.objects.all() if barangays is None else barangays
    period = latest_completed_period(queryset)
    observations = queryset.filter(survey_date__year=period[0], survey_date__quarter=period[1]) if period else []
    return census_rows(observations, period, barangays)


def census_periods(queryset=None, barangays=None, year=None):
    """Describe observed census periods and their calendar/coverage status."""
    queryset = HogSurvey.objects.all() if queryset is None else queryset
    barangays = list(Barangay.objects.all() if barangays is None else barangays)
    observations = list(queryset.filter(survey_date__isnull=False).order_by("survey_date", "pk"))
    periods = sorted({quarter_of(survey.survey_date) for survey in observations}, reverse=True)
    if year is not None:
        periods = [period for period in periods if period[0] == year]
    default_period = latest_completed_period(queryset, year=year)
    metadata = []
    for period in periods:
        rows = census_rows(observations, period, barangays)
        coverage = rows[0]["coverage"] if rows else {
            "observed_barangays": 0,
            "total_barangays": len(barangays),
        }
        metadata.append({
            "year": period[0],
            "quarter": period[1],
            "census_date": quarter_end(*period).isoformat(),
            "period_status": period_status(period),
            "coverage": coverage,
            "is_default": period == default_period,
        })
    return metadata, default_period


def census_history(queryset, barangays):
    observations = list(queryset.filter(survey_date__isnull=False).order_by("survey_date", "pk"))
    periods = sorted({quarter_of(s.survey_date) for s in observations})
    barangays = list(barangays)
    return [row for period in periods for row in census_rows(observations, period, barangays)]
