import { useMemo, useState } from "react";
import { getTierKeys } from "./mapTiers";

const createInitialTierFilters = () => ({
    density: getTierKeys('density', false),
    spatial_density: getTierKeys('spatial_density', false),
    transport: getTierKeys('transport', false),
    'compare:density': getTierKeys('density', true),
    'compare:spatial_density': getTierKeys('spatial_density', true),
    'compare:transport': getTierKeys('transport', true),
});

const today = new Date();
const CURRENT_CALENDAR_PERIOD = {
    year: today.getFullYear(),
    quarter: Math.floor(today.getMonth() / 3) + 1,
};

/** Owns the selected census period (quarter or full year) and layer-aware comparison filter state. */
const useMapFilters = (metadata) => {
    const periods = useMemo(() => metadata?.periods || [], [metadata?.periods]);
    const currentObservedPeriod = periods.find(period =>
        period.year === CURRENT_CALENDAR_PERIOD.year
        && period.quarter === CURRENT_CALENDAR_PERIOD.quarter
    );
    const defaultPeriod = currentObservedPeriod || metadata?.default_period || periods[0] || {};
    const [selectedYearState, setSelectedYearState] = useState(null);
    const [selectedQuarterState, setSelectedQuarterState] = useState(null); // null | 'all' | 1..4
    const [isCompareMode, setIsCompareMode] = useState(false);
    const [baselineYear, setBaselineYear] = useState('');
    const [tierFiltersByLayer, setTierFiltersByLayer] = useState(createInitialTierFilters);
    const [selectedBarangay, setSelectedBarangay] = useState(null);
    const [activeMapLayer, setActiveMapLayer] = useState('density');

    const years = useMemo(
        () => [...new Set(periods.map(period => String(period.year)))],
        [periods],
    );
    const selectedYear = selectedYearState && years.includes(selectedYearState)
        ? selectedYearState
        : String(defaultPeriod.year || years[0] || '');
    const availableQuarters = useMemo(
        () => periods.filter(period => String(period.year) === selectedYear).map(period => period.quarter),
        [periods, selectedYear],
    );

    // Compare mode always compares full years; outside compare mode, users can pick 'all' (Full Year) or Q1-Q4.
    const selectedQuarter = isCompareMode
        ? (selectedYear ? 'all' : null)
        : selectedQuarterState === 'all'
            ? (selectedYear ? 'all' : null)
            : availableQuarters.includes(Number(selectedQuarterState))
                ? Number(selectedQuarterState)
                : Number(defaultPeriod.year) === Number(selectedYear) && availableQuarters.includes(Number(defaultPeriod.quarter))
                    ? Number(defaultPeriod.quarter)
                    : availableQuarters[0] || null;

    const effectiveBaselineYear = useMemo(() => {
        const currentIndex = years.indexOf(selectedYear);
        const fallback = years[currentIndex + 1] || years.find(year => year !== selectedYear) || selectedYear;
        return baselineYear && years.includes(baselineYear) && baselineYear !== selectedYear
            ? baselineYear
            : fallback;
    }, [baselineYear, selectedYear, years]);

    const filterBucketKey = isCompareMode ? `compare:${activeMapLayer}` : activeMapLayer;
    const allTierKeys = getTierKeys(activeMapLayer, isCompareMode);
    const activeFilters = tierFiltersByLayer[filterBucketKey] || allTierKeys;
    const isTierFiltered = activeFilters.length < allTierKeys.length;

    const toggleFilter = (tierKey) => {
        setTierFiltersByLayer(previous => {
            const current = previous[filterBucketKey] || getTierKeys(activeMapLayer, isCompareMode);
            const next = current.includes(tierKey)
                ? current.filter(item => item !== tierKey)
                : [...current, tierKey];
            return { ...previous, [filterBucketKey]: next };
        });
    };

    const resetTierFilters = () => {
        setTierFiltersByLayer(previous => ({
            ...previous,
            [filterBucketKey]: getTierKeys(activeMapLayer, isCompareMode),
        }));
    };

    const setSelectedYear = (year) => {
        setSelectedYearState(String(year));
        setSelectedBarangay(null);
    };
    const setSelectedQuarter = (quarter) => {
        if (quarter === 'all') {
            setSelectedQuarterState('all');
        } else {
            setSelectedQuarterState(Number(quarter));
        }
        setSelectedBarangay(null);
    };
    const setCompareMode = (enabled) => {
        // Stay on the user's current layer (Population, True density, or Permit outflows)
        setIsCompareMode(enabled);
    };
    const clearFilters = () => {
        setSelectedYearState(null);
        setSelectedQuarterState(null);
        setSelectedBarangay(null);
        setIsCompareMode(false);
        setActiveMapLayer('density');
        setTierFiltersByLayer(createInitialTierFilters());
    };

    return {
        selectedYear, selectedQuarter, availableQuarters, periods,
        isCompareMode, baselineYear: effectiveBaselineYear, years,
        activeFilters, allTierKeys, isTierFiltered, selectedBarangay, activeMapLayer,
        setActiveMapLayer, setSelectedYear, setSelectedQuarter, setBaselineYear,
        setIsCompareMode: setCompareMode, setSelectedBarangay, toggleFilter,
        resetTierFilters, resetDensityFilters: resetTierFilters, clearFilters,
        allDensityLevelsCount: allTierKeys.length,
        hasActiveFilters: selectedBarangay !== null || isCompareMode || isTierFiltered || activeMapLayer !== 'density'
            || selectedYearState !== null || selectedQuarterState !== null,
    };
};

export default useMapFilters;
