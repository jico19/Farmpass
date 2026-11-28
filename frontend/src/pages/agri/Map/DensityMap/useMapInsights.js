const PERIOD_LABELS = { 1: 'Jan–Mar', 2: 'Apr–Jun', 3: 'Jul–Sep', 4: 'Oct–Dec' };

const useMapInsights = ({
    map = [],
    survey = [],
    compareSurvey = [],
    transportVolume = [],
    surveyFetching,
    compareSurveyFetching,
    filters,
}) => {
    const { isCompareMode, selectedBarangay, selectedYear, baselineYear } = filters;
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
        isMapDataUpdating: surveyFetching || (isCompareMode && compareSurveyFetching),
    };
};

export default useMapInsights;
