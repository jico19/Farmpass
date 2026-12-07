import { useMemo, useState } from "react";
import { getTierKeys } from "./mapTiers";

const createInitialTierFilters = () => ({
    density: getTierKeys('density'),
    spatial_density: getTierKeys('spatial_density'),
    transport: getTierKeys('transport'),
    growth: getTierKeys('growth'),
});

const today = new Date();
const CURRENT_CALENDAR_PERIOD = {
    year: today.getFullYear(),
    quarter: Math.floor(today.getMonth() / 3) + 1,
};

/** Owns the selected quarterly census period and cross-layer map filter state. */
const useMapFilters = (metadata) => {
    const periods = useMemo(() => metadata?.periods || [], [metadata?.periods]);
    const currentObservedPeriod = periods.find(period =>
        period.year === CURRENT_CALENDAR_PERIOD.year
        && period.quarter === CURRENT_CALENDAR_PERIOD.quarter
    );
    const defaultPeriod = currentObservedPeriod || metadata?.default_period || periods[0] || {};
    const [selectedYearState, setSelectedYearState] = useState(null);
    const [selectedQuarterState, setSelectedQuarterState] = useState(null);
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
    const selectedQuarter = availableQuarters.includes(Number(selectedQuarterState))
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

    const allTierKeys = getTierKeys(activeMapLayer);
    const activeFilters = tierFiltersByLayer[activeMapLayer] || allTierKeys;
    const isTierFiltered = activeFilters.length < allTierKeys.length;

    const toggleFilter = (tierKey) => {
        setTierFiltersByLayer(previous => {
            const current = previous[activeMapLayer] || getTierKeys(activeMapLayer);
            const next = current.includes(tierKey)
                ? current.filter(item => item !== tierKey)
                : [...current, tierKey];
            return { ...previous, [activeMapLayer]: next };
        });
    };

    const resetTierFilters = () => {
        setTierFiltersByLayer(previous => ({
            ...previous,
            [activeMapLayer]: getTierKeys(activeMapLayer),
        }));
    };

    const setSelectedYear = (year) => {
        setSelectedYearState(String(year));
        setSelectedBarangay(null);
    };
    const setSelectedQuarter = (quarter) => {
        setSelectedQuarterState(Number(quarter));
        setSelectedBarangay(null);
    };
    const setCompareMode = (enabled) => {
        setIsCompareMode(enabled);
        setActiveMapLayer(enabled ? 'growth' : 'density');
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
