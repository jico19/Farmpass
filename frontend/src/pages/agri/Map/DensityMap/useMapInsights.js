import { computeGrowthTier, computeSpatialDensityTier } from "./mapTiers";
import { getPolygonAreaKm2 } from "./mapBounds";
import { formatDate } from "../../../../lib/utils";

const PERIOD_LABELS = { 1: 'Jan–Mar', 2: 'Apr–Jun', 3: 'Jul–Sep', 4: 'Oct–Dec' };

const SEVERITY_ORDER = {
    exceeds_stock: 0,
    unreported_outflow: 1,
    high_drawdown: 2,
    aligned: 3,
    no_outflows: 4,
};

function computeReconciliation(hasObservations, totalPigs, transportedPigs) {
    const outflows = Number(transportedPigs || 0);
    const pigs = Number(totalPigs || 0);
    if (outflows <= 0) {
        return { status: 'no_outflows', outflowRate: pigs > 0 ? 0 : null };
    }
    if (!hasObservations || pigs <= 0) {
        return { status: 'unreported_outflow', outflowRate: null };
    }
    const outflowRate = (outflows / pigs) * 100;
    if (outflows > pigs) {
        return { status: 'exceeds_stock', outflowRate };
    }
    if (outflowRate >= 50) {
        return { status: 'high_drawdown', outflowRate };
    }
    return { status: 'aligned', outflowRate };
}

const useMapInsights = ({
    map = [],
    survey = [],
    compareSurvey = [],
    transportVolume = [],
    surveyFetching,
    compareSurveyFetching,
    filters,
}) => {
    const { isCompareMode, selectedBarangay, selectedYear, baselineYear, activeMapLayer, activeFilters = [] } = filters;
    const observed = survey.filter(row => row.has_observations);
    const totalPigs = observed.reduce((sum, row) => sum + Number(row.total_pigs || 0), 0);

    const comparisonPairs = (() => {
        if (!isCompareMode || !survey[0]?.quarter || survey[0].quarter !== compareSurvey[0]?.quarter) return [];
        return survey.flatMap(target => {
            const baseline = compareSurvey.find(row => row.barangay === target.barangay);
            return target.has_observations && baseline?.has_observations ? [{ target, baseline }] : [];
        });
    })();

    const comparisonStats = (() => {
        if (!comparisonPairs.length) return null;
        const targetTotal = comparisonPairs.reduce((sum, p) => sum + Number(p.target.total_pigs || 0), 0);
        const baseTotal = comparisonPairs.reduce((sum, p) => sum + Number(p.baseline.total_pigs || 0), 0);
        const netDiff = targetTotal - baseTotal;
        const netPct = baseTotal > 0 ? Math.abs(netDiff / baseTotal * 100).toFixed(1) : 'N/A';
        return {
            targetTotal, baseTotal, netDiff, netPct,
            increased: comparisonPairs.filter(p => p.target.total_pigs > p.baseline.total_pigs).length,
            decreased: comparisonPairs.filter(p => p.target.total_pigs < p.baseline.total_pigs).length,
            stable: comparisonPairs.filter(p => p.target.total_pigs === p.baseline.total_pigs).length,
            storySummary: `${PERIOD_LABELS[survey[0].quarter]} comparison, ${baselineYear} to ${selectedYear}, across ${comparisonPairs.length} barangays observed in both years.`,
        };
    })();

    const mapAreaByName = new Map(
        map.map(item => [
            item.name?.toLowerCase(),
            item.area_km2 ?? getPolygonAreaKm2(item.geojson),
        ])
    );

    const resolveAreaKm2 = (name, surveyRow) => {
        if (surveyRow?.area_km2 != null) return Number(surveyRow.area_km2);
        const fromMap = mapAreaByName.get(name?.toLowerCase());
        return fromMap != null ? Number(fromMap) : null;
    };

    const resolvePigsPerKm2 = (hasObs, total, areaKm2, surveyRow) => {
        if (!hasObs) return null;
        if (surveyRow?.pigs_per_km2 != null) return Number(surveyRow.pigs_per_km2);
        if (areaKm2 != null && areaKm2 > 0) return Math.round((total / areaKm2) * 10) / 10;
        return null;
    };

    const selected = survey.find(row => row.barangay === selectedBarangay);
    const selectedAreaKm2 = selectedBarangay ? resolveAreaKm2(selectedBarangay, selected) : null;
    const selectedPigsPerKm2 = selectedBarangay
        ? resolvePigsPerKm2(Boolean(selected?.has_observations), Number(selected?.total_pigs || 0), selectedAreaKm2, selected)
        : null;
    const observedAreaKm2 = observed.reduce((sum, row) => {
        const area = resolveAreaKm2(row.barangay, row);
        return area != null ? sum + area : sum;
    }, 0);
    const municipalDensity = observedAreaKm2 > 0
        ? Math.round((totalPigs / observedAreaKm2) * 10) / 10
        : null;

    const date = survey[0]?.census_date ? formatDate(survey[0].census_date, { fallback: null }) : null;
    const coverage = survey[0]?.coverage;
    const isSpatialLayer = activeMapLayer === 'spatial_density';
    const insight = selectedBarangay
        ? selected?.has_observations
            ? isSpatialLayer && selectedPigsPerKm2 !== null && selectedAreaKm2 !== null
                ? `${selectedBarangay} averages ${selectedPigsPerKm2.toLocaleString()} pigs/km² across ${selectedAreaKm2.toFixed(2)} km² (${selected.total_pigs.toLocaleString()} pigs from ${selected.raiser_count} raisers, census dated ${date}).`
                : `${selectedBarangay} recorded ${selected.total_pigs.toLocaleString()} pigs from ${selected.raiser_count} raisers in the census dated ${date}.`
            : `${selectedBarangay} has no observations in the selected census period.`
        : comparisonStats?.storySummary || (isCompareMode
            ? 'No matching census period with observations is available for these years.'
            : isSpatialLayer && municipalDensity !== null
                ? `Average density is ${municipalDensity.toLocaleString()} pigs/km² across ${observedAreaKm2.toFixed(1)} km² of observed land (${totalPigs.toLocaleString()} pigs; ${coverage?.observed_barangays || 0} of ${coverage?.total_barangays || 0} barangays reporting).`
                : `${totalPigs.toLocaleString()} pigs recorded for ${date || 'the selected census period'}. Coverage: ${coverage?.observed_barangays || 0} of ${coverage?.total_barangays || 0} barangays.`);

    const operationalTakeaway = {
        category: isSpatialLayer ? 'SPATIAL DENSITY' : 'QUARTERLY CENSUS',
        title: selectedBarangay || (isSpatialLayer ? 'Municipal pig density' : 'Municipal census'),
        insight,
        action: isSpatialLayer
            ? 'Prioritize high-density barangays (100+ pigs/km²) for biosecurity monitoring and movement checks.'
            : 'Review reporting coverage before comparing population totals.',
        why: isSpatialLayer
            ? {
                summary: 'True spatial density divides each barangay’s quarterly swine headcount by its geodesic land area computed from official barangay boundary polygons.',
                formula: 'True density (pigs/km²) = recorded pigs ÷ barangay land area (km²)',
                evidence: [
                    { label: 'Census date', value: date || 'No data' },
                    ...(selectedAreaKm2 !== null
                        ? [{ label: 'Barangay land area', value: `${selectedAreaKm2.toFixed(3)} km²` }]
                        : observedAreaKm2 > 0
                            ? [{ label: 'Observed land area', value: `${observedAreaKm2.toFixed(2)} km²` }]
                            : []),
                ],
            }
            : {
                summary: 'Each raiser contributes only their latest observation within this three-month period. Missing observations are excluded from counts.',
                formula: "Census population = sum of six categories in each raiser's latest observation for the period",
                evidence: [{ label: 'Census date', value: date || 'No data' }],
            },
        affectedBarangays: [],
    };

    const topHotspots = [...observed]
        .sort((a, b) => Number(b.total_pigs || 0) - Number(a.total_pigs || 0))
        .slice(0, 5)
        .map((row, index) => ({
            rank: index + 1,
            name: row.barangay,
            totalPigs: Number(row.total_pigs || 0),
            density: row.density_level,
            breakdown: row.breakdown,
        }));

    const topDensityHotspots = [...observed]
        .map(row => {
            const areaKm2 = resolveAreaKm2(row.barangay, row);
            const total = Number(row.total_pigs || 0);
            const pigsPerKm2 = resolvePigsPerKm2(true, total, areaKm2, row);
            return {
                name: row.barangay,
                totalPigs: total,
                areaKm2,
                pigsPerKm2,
                spatialDensity: row.spatial_density_level || computeSpatialDensityTier(pigsPerKm2, true),
            };
        })
        .filter(item => item.pigsPerKm2 !== null && item.pigsPerKm2 > 0)
        .sort((a, b) => b.pigsPerKm2 - a.pigsPerKm2 || a.name.localeCompare(b.name))
        .slice(0, 5)
        .map((item, index) => ({ rank: index + 1, ...item }));

    const topOutflows = [...transportVolume]
        .filter(row => Number(row.total_transported || 0) > 0)
        .sort((a, b) => Number(b.total_transported || 0) - Number(a.total_transported || 0))
        .slice(0, 5)
        .map((row, index) => ({
            rank: index + 1,
            name: row.barangay,
            totalTransported: Number(row.total_transported || 0),
            volumeLevel: row.volume_level,
        }));

    const topShifts = [...comparisonPairs]
        .map(({ target, baseline }) => {
            const diff = Number(target.total_pigs || 0) - Number(baseline.total_pigs || 0);
            return {
                name: target.barangay,
                diff,
                targetPigs: Number(target.total_pigs || 0),
                baselinePigs: Number(baseline.total_pigs || 0),
            };
        })
        .filter(item => item.diff !== 0)
        .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
        .slice(0, 5)
        .map((item, index) => ({ rank: index + 1, ...item }));

    const observedNames = new Set(observed.map(row => row.barangay.toLowerCase()));
    const unreportedBarangays = map
        .map(item => item.name)
        .filter(name => !observedNames.has(name.toLowerCase()))
        .sort((a, b) => a.localeCompare(b));

    const surveyByName = new Map(survey.map(row => [row.barangay?.toLowerCase(), row]));
    const compareByName = new Map(compareSurvey.map(row => [row.barangay?.toLowerCase(), row]));
    const transportByName = new Map(transportVolume.map(row => [row.barangay?.toLowerCase(), row]));

    const allBarangayItems = map.map(item => {
        const key = item.name.toLowerCase();
        const s = surveyByName.get(key) || {};
        const c = compareByName.get(key) || {};
        const t = transportByName.get(key) || {};
        const density = s.density_level || 'No data';
        const total = Number(s.total_pigs || 0);
        const hasObservations = Boolean(s.has_observations);
        const areaKm2 = resolveAreaKm2(item.name, s);
        const pigsPerKm2 = resolvePigsPerKm2(hasObservations, total, areaKm2, s);
        const spatialDensity = s.spatial_density_level || computeSpatialDensityTier(pigsPerKm2, hasObservations);
        const transported = Number(t.total_transported || 0);
        const transportLevel = t.volume_level || 'Stable';
        const diff = hasObservations && c.has_observations ? total - Number(c.total_pigs || 0) : null;
        const growthTier = computeGrowthTier(diff);
        const tierKey = activeMapLayer === 'transport'
            ? transportLevel
            : activeMapLayer === 'growth'
                ? growthTier
                : activeMapLayer === 'spatial_density'
                    ? spatialDensity
                    : density;
        const recon = computeReconciliation(hasObservations, total, transported);

        return {
            name: item.name,
            tierKey,
            density,
            spatialDensity,
            areaKm2,
            pigsPerKm2,
            totalPigs: total,
            hasObservations,
            transportedPigs: transported,
            transportLevel,
            diff,
            growthTier,
            reconciliationStatus: recon.status,
            outflowRate: recon.outflowRate,
        };
    });

    const totalOutflows = allBarangayItems.reduce((sum, item) => sum + item.transportedPigs, 0);
    const flaggedBarangays = allBarangayItems
        .filter(item => ['exceeds_stock', 'unreported_outflow', 'high_drawdown'].includes(item.reconciliationStatus))
        .sort((a, b) =>
            (SEVERITY_ORDER[a.reconciliationStatus] - SEVERITY_ORDER[b.reconciliationStatus])
            || (b.transportedPigs - a.transportedPigs)
            || a.name.localeCompare(b.name)
        );
    const selectedRecon = selectedBarangay
        ? allBarangayItems.find(item => item.name.toLowerCase() === selectedBarangay.toLowerCase()) || null
        : null;
    const reconciliation = {
        totalSurveyed: totalPigs,
        totalOutflows,
        municipalOutflowPct: totalPigs > 0 ? (totalOutflows / totalPigs) * 100 : null,
        flaggedBarangays,
        selected: selectedRecon,
    };

    const matchingBarangays = allBarangayItems
        .filter(item => {
            if (selectedBarangay) return item.name.toLowerCase() === selectedBarangay.toLowerCase();
            return activeFilters.includes(item.tierKey);
        })
        .sort((a, b) => {
            if (activeMapLayer === 'transport') return b.transportedPigs - a.transportedPigs || a.name.localeCompare(b.name);
            if (activeMapLayer === 'growth') {
                if (a.diff === null && b.diff === null) return a.name.localeCompare(b.name);
                if (a.diff === null) return 1;
                if (b.diff === null) return -1;
                return Math.abs(b.diff) - Math.abs(a.diff) || a.name.localeCompare(b.name);
            }
            if (activeMapLayer === 'spatial_density') {
                if (a.pigsPerKm2 === null && b.pigsPerKm2 === null) return a.name.localeCompare(b.name);
                if (a.pigsPerKm2 === null) return 1;
                if (b.pigsPerKm2 === null) return -1;
                return b.pigsPerKm2 - a.pigsPerKm2 || a.name.localeCompare(b.name);
            }
            return b.totalPigs - a.totalPigs || a.name.localeCompare(b.name);
        });

    const filteredObservedArea = matchingBarangays.reduce(
        (sum, item) => sum + (item.hasObservations && item.areaKm2 ? item.areaKm2 : 0),
        0
    );
    const filteredObservedPigs = matchingBarangays.reduce(
        (sum, item) => sum + (item.hasObservations ? item.totalPigs : 0),
        0
    );
    const filteredTotals = {
        totalBarangays: map.length,
        matchingCount: matchingBarangays.length,
        totalPigs: filteredObservedPigs,
        avgDensity: filteredObservedArea > 0 ? Math.round((filteredObservedPigs / filteredObservedArea) * 10) / 10 : null,
        totalAreaKm2: Math.round(filteredObservedArea * 100) / 100,
        totalTransported: matchingBarangays.reduce((sum, item) => sum + item.transportedPigs, 0),
        netDiff: matchingBarangays.reduce((sum, item) => sum + (item.diff ?? 0), 0),
        comparableCount: matchingBarangays.filter(item => item.diff !== null).length,
    };

    return {
        comparisonStats,
        operationalTakeaway,
        secondaryTakeaway: null,
        allInsights: [operationalTakeaway],
        totalPigs,
        municipalDensity,
        observedAreaKm2: Math.round(observedAreaKm2 * 100) / 100,
        topHotspots,
        topDensityHotspots,
        topOutflows,
        topShifts,
        unreportedBarangays,
        matchingBarangays,
        filteredTotals,
        reconciliation,
        isMapDataUpdating: surveyFetching || (isCompareMode && compareSurveyFetching),
    };
};

export default useMapInsights;
