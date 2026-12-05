import { computeGrowthTier } from "./mapTiers";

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

    const selected = survey.find(row => row.barangay === selectedBarangay);
    const date = survey[0]?.census_date;
    const coverage = survey[0]?.coverage;
    const insight = selectedBarangay
        ? selected?.has_observations
            ? `${selectedBarangay} recorded ${selected.total_pigs.toLocaleString()} pigs from ${selected.raiser_count} raisers in the census dated ${date}.`
            : `${selectedBarangay} has no observations in the selected census period.`
        : comparisonStats?.storySummary || (isCompareMode
            ? 'No matching census period with observations is available for these years.'
            : `${totalPigs.toLocaleString()} pigs recorded for ${date || 'the selected census period'}. Coverage: ${coverage?.observed_barangays || 0} of ${coverage?.total_barangays || 0} barangays.`);

    const operationalTakeaway = {
        category: 'QUARTERLY CENSUS', title: selectedBarangay || 'Municipal census', insight,
        action: 'Review reporting coverage before comparing population totals.',
        why: {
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
        const transported = Number(t.total_transported || 0);
        const transportLevel = t.volume_level || 'Stable';
        const diff = s.has_observations && c.has_observations ? total - Number(c.total_pigs || 0) : null;
        const growthTier = computeGrowthTier(diff);
        const tierKey = activeMapLayer === 'transport' ? transportLevel : activeMapLayer === 'growth' ? growthTier : density;
        const hasObservations = Boolean(s.has_observations);
        const recon = computeReconciliation(hasObservations, total, transported);

        return {
            name: item.name,
            tierKey,
            density,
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
            return b.totalPigs - a.totalPigs || a.name.localeCompare(b.name);
        });

    const filteredTotals = {
        totalBarangays: map.length,
        matchingCount: matchingBarangays.length,
        totalPigs: matchingBarangays.reduce((sum, item) => sum + (item.hasObservations ? item.totalPigs : 0), 0),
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
        topHotspots,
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
