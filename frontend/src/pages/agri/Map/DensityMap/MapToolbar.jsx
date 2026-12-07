import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, X, Upload, SlidersHorizontal, RotateCcw, ArrowLeftRight, Layers, Check } from 'lucide-react';
import { LAYER_LABELS, LAYER_TIERS } from './mapTiers';

const PERIODS = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
const control = 'min-h-11 md:min-h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-sm md:text-xs text-stone-800 transition-colors focus:border-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700';

export default function MapToolbar({ map = [], survey = [], filters, filteredTotals, onOpenUpload }) {
    const [query, setQuery] = useState('');
    const [searchOpen, setSearchOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [tierMenuOpen, setTierMenuOpen] = useState(false);
    const tierMenuRef = useRef(null);
    const inputRef = useRef(null);
    const listboxId = useId();
    const tierPopoverId = useId();

    useEffect(() => {
        if (!tierMenuOpen) return;
        const onPointerDown = (event) => {
            if (tierMenuRef.current && !tierMenuRef.current.contains(event.target)) {
                setTierMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onPointerDown);
        return () => document.removeEventListener('mousedown', onPointerDown);
    }, [tierMenuOpen]);

    const surveyByName = useMemo(() => {
        const lookup = new globalThis.Map();
        for (const row of survey) {
            if (row?.barangay) lookup.set(row.barangay.toLowerCase(), row);
        }
        return lookup;
    }, [survey]);

    const matches = useMemo(
        () => map.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase())),
        [map, query],
    );

    const options = useMemo(
        () => [{ id: '__all__', name: null, label: 'All barangays' }, ...matches.map(item => ({ id: item.id, name: item.name, label: item.name }))],
        [matches],
    );

    const selectOption = (name) => {
        filters.setSelectedBarangay(name);
        setQuery(name || '');
        setSearchOpen(false);
        setActiveIndex(-1);
    };

    const activeOptionId = searchOpen && activeIndex >= 0 && options[activeIndex]
        ? `${listboxId}-opt-${options[activeIndex].id}`
        : undefined;

    const periodSummary = `${PERIODS[filters.selectedQuarter - 1] || 'Period'} ${filters.selectedYear || ''}`.trim();
    const currentTiers = LAYER_TIERS[filters.activeMapLayer] || LAYER_TIERS.density;
    const selectedTierObjects = currentTiers.filter(t => filters.activeFilters.includes(t.key));
    const totalBarangays = filteredTotals?.totalBarangays ?? map.length;
    const matchingCount = filteredTotals?.matchingCount ?? totalBarangays;

    const layers = [
        ['density', 'Population'],
        ['spatial_density', 'True density'],
        ['transport', 'Permit outflows'],
        ...(filters.isCompareMode ? [['growth', 'Population change']] : []),
    ];

    return (
        <header className="shrink-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h1 className="text-lg md:text-xl font-black uppercase tracking-tight text-stone-800">
                        Pig Population Map
                    </h1>
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-xs font-medium text-stone-600">
                        <span className="size-1.5 rounded-full bg-green-700" aria-hidden="true" />
                        Sariaya · {filters.isCompareMode ? `${filters.baselineYear} vs ${filters.selectedYear}` : periodSummary}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={onOpenUpload}
                    className="inline-flex min-h-11 md:min-h-9 items-center gap-2 rounded-lg bg-green-700 px-3.5 text-xs font-black uppercase tracking-widest text-white shadow-xs transition-colors hover:bg-green-600 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
                >
                    <Upload size={14} aria-hidden="true" /> Upload Survey
                </button>
            </div>

            <div className="rounded-xl border border-stone-200 bg-white p-2 shadow-xs space-y-2">
                <div className="flex flex-wrap items-end gap-2">
                    {/* Layer Switcher */}
                    <div className="flex flex-col gap-1">
                        <span className="text-[10px] leading-none font-semibold uppercase tracking-wider text-stone-500">
                            Map layer
                        </span>
                        <div className="inline-flex min-h-11 md:min-h-9 flex-wrap items-center gap-1 rounded-lg bg-stone-100 p-1 md:p-0.5" role="group" aria-label="Map layer">
                            {layers.map(([layer, label]) => (
                                <button
                                    key={layer}
                                    type="button"
                                    aria-pressed={filters.activeMapLayer === layer}
                                    onClick={() => filters.setActiveMapLayer(layer)}
                                    className={`min-h-9 md:min-h-8 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                                        filters.activeMapLayer === layer
                                            ? 'bg-white text-green-700 shadow-xs'
                                            : 'text-stone-600 hover:text-stone-800'
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Barangay Search */}
                    <div
                        className="relative min-w-0 flex-1 basis-44"
                        onBlur={event => {
                            if (!event.currentTarget.contains(event.relatedTarget)) {
                                setSearchOpen(false);
                                setActiveIndex(-1);
                            }
                        }}
                    >
                        <label htmlFor="barangay-search" className="mb-1 block text-[10px] leading-none font-semibold uppercase tracking-wider text-stone-500">
                            Barangay
                        </label>
                        <div className="relative">
                            <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400" />
                            <input
                                ref={inputRef}
                                id="barangay-search"
                                type="search"
                                role="combobox"
                                aria-autocomplete="list"
                                aria-expanded={searchOpen}
                                aria-controls={listboxId}
                                aria-activedescendant={activeOptionId}
                                value={searchOpen ? query : filters.selectedBarangay || ''}
                                placeholder="Find barangay…"
                                className={`${control} w-full pr-10 pl-9`}
                                onFocus={() => {
                                    setQuery(filters.selectedBarangay || '');
                                    setSearchOpen(true);
                                    setActiveIndex(-1);
                                }}
                                onChange={event => {
                                    setQuery(event.target.value);
                                    setSearchOpen(true);
                                    setActiveIndex(0);
                                }}
                                onKeyDown={event => {
                                    if (event.key === 'ArrowDown') {
                                        event.preventDefault();
                                        if (!searchOpen) {
                                            setSearchOpen(true);
                                            setActiveIndex(0);
                                        } else {
                                            setActiveIndex(prev => (prev + 1) % options.length);
                                        }
                                    } else if (event.key === 'ArrowUp') {
                                        event.preventDefault();
                                        if (!searchOpen) {
                                            setSearchOpen(true);
                                            setActiveIndex(options.length - 1);
                                        } else {
                                            setActiveIndex(prev => (prev <= 0 ? options.length - 1 : prev - 1));
                                        }
                                    } else if (event.key === 'Escape') {
                                        setSearchOpen(false);
                                        setActiveIndex(-1);
                                    } else if (event.key === 'Enter' && searchOpen) {
                                        event.preventDefault();
                                        if (activeIndex >= 0 && options[activeIndex]) {
                                            selectOption(options[activeIndex].name);
                                        } else if (matches.length === 1) {
                                            selectOption(matches[0].name);
                                        }
                                    }
                                }}
                            />
                            {filters.selectedBarangay && (
                                <button
                                    type="button"
                                    aria-label="Clear selected barangay"
                                    onClick={() => {
                                        filters.setSelectedBarangay(null);
                                        setQuery('');
                                        setActiveIndex(-1);
                                        inputRef.current?.focus();
                                    }}
                                    className="absolute right-0 top-0 flex size-11 md:size-9 items-center justify-center rounded-r-lg text-stone-500 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    <X size={16} aria-hidden="true" />
                                </button>
                            )}
                        </div>
                        {searchOpen && (
                            <div
                                id={listboxId}
                                role="listbox"
                                aria-label="Barangay options"
                                className="absolute top-full z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-stone-200 bg-white p-1 shadow-sm"
                            >
                                {options.map((opt, idx) => {
                                    const isHighlighted = idx === activeIndex;
                                    const isSelected = opt.name === filters.selectedBarangay;
                                    const record = opt.name ? surveyByName.get(opt.name.toLowerCase()) : null;
                                    return (
                                        <button
                                            key={opt.id}
                                            id={`${listboxId}-opt-${opt.id}`}
                                            type="button"
                                            role="option"
                                            aria-selected={isSelected}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={() => selectOption(opt.name)}
                                            className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-3 text-left text-sm transition-colors ${
                                                opt.name === null ? 'font-semibold text-green-700' : 'text-stone-800'
                                            } ${isHighlighted ? 'bg-green-50 text-green-800' : 'hover:bg-stone-100'}`}
                                        >
                                            <span className="truncate">{opt.label}</span>
                                            {opt.name !== null && (
                                                <span className="shrink-0 text-xs tabular-nums text-stone-500">
                                                    {record?.has_observations
                                                        ? filters.activeMapLayer === 'spatial_density' && record.pigs_per_km2 != null
                                                            ? `${Number(record.pigs_per_km2).toLocaleString()}/km²`
                                                            : `${Number(record.total_pigs || 0).toLocaleString()} pigs`
                                                        : 'No data'}
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                                {!matches.length && (
                                    <p className="p-3 text-sm text-stone-600">No matching barangays.</p>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Mobile Filters Toggle */}
                    <button
                        type="button"
                        aria-expanded={filtersOpen}
                        aria-controls="map-period-filters"
                        onClick={() => setFiltersOpen(!filtersOpen)}
                        className={`${control} inline-flex items-center gap-2 font-medium md:hidden ${
                            filtersOpen ? 'border-green-700/30 bg-green-50/50 text-green-800' : ''
                        }`}
                    >
                        <SlidersHorizontal size={15} aria-hidden="true" />
                        <span>Filters</span>
                        <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-stone-700">
                            {filters.isCompareMode ? `${filters.baselineYear}–${filters.selectedYear}` : periodSummary}
                        </span>
                    </button>

                    {/* Period, Compare & Tier Filters */}
                    <div id="map-period-filters" className={`${filtersOpen ? 'flex' : 'hidden'} w-full flex-wrap items-end gap-2 pt-1 md:flex md:w-auto md:pt-0`}>
                        {filters.isCompareMode && (
                            <label className="flex flex-col gap-1 text-[10px] leading-none font-semibold uppercase tracking-wider text-green-700">
                                Baseline
                                <select
                                    aria-label="Baseline year"
                                    value={filters.baselineYear}
                                    onChange={event => filters.setBaselineYear(event.target.value)}
                                    className={`${control} border-green-700/30 bg-green-50/40 font-medium`}
                                >
                                    {filters.years.filter(year => year !== filters.selectedYear).map(year => <option key={year}>{year}</option>)}
                                </select>
                            </label>
                        )}
                        <label className="flex flex-col gap-1 text-[10px] leading-none font-semibold uppercase tracking-wider text-stone-500">
                            {filters.isCompareMode ? 'Target year' : 'Year'}
                            <select value={filters.selectedYear} onChange={event => filters.setSelectedYear(event.target.value)} className={`${control} font-medium`}>
                                {!filters.years.length && <option value="">No periods</option>}
                                {filters.years.map(year => <option key={year}>{year}</option>)}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1 text-[10px] leading-none font-semibold uppercase tracking-wider text-stone-500">
                            Quarter
                            <select value={filters.selectedQuarter || ''} onChange={event => filters.setSelectedQuarter(event.target.value)} className={`${control} font-medium`}>
                                {!filters.selectedQuarter && <option value="">No periods</option>}
                                {PERIODS.map((period, index) => (
                                    <option key={period} value={index + 1} disabled={!filters.availableQuarters.includes(index + 1)}>
                                        {period}{!filters.availableQuarters.includes(index + 1) ? ' · No data' : ''}
                                    </option>
                                ))}
                            </select>
                        </label>

                        {/* Tier Filter Popover */}
                        <div className="relative" ref={tierMenuRef}>
                            <span className="mb-1 block text-[10px] leading-none font-semibold uppercase tracking-wider text-stone-500">
                                Tiers
                            </span>
                            <button
                                type="button"
                                aria-expanded={tierMenuOpen}
                                aria-controls={tierPopoverId}
                                onClick={() => setTierMenuOpen(open => !open)}
                                className={`${control} inline-flex items-center gap-1.5 font-semibold ${
                                    filters.isTierFiltered ? 'border-green-700/30 bg-green-50 text-green-700' : 'text-stone-700 hover:bg-stone-50'
                                }`}
                            >
                                <Layers size={14} aria-hidden="true" />
                                <span>Tiers</span>
                                <span className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                                    filters.isTierFiltered ? 'bg-green-700 text-white' : 'bg-stone-100 text-stone-600'
                                }`}>
                                    {filters.activeFilters.length}/{currentTiers.length}
                                </span>
                            </button>
                            {tierMenuOpen && (
                                <div
                                    id={tierPopoverId}
                                    role="dialog"
                                    aria-label={`${LAYER_LABELS[filters.activeMapLayer]} tier filters`}
                                    className="absolute right-0 top-full z-30 mt-1.5 w-64 rounded-xl border border-stone-200 bg-white p-2 shadow-md"
                                >
                                    <div className="flex items-center justify-between border-b border-stone-100 px-1.5 pb-1.5">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                            {LAYER_LABELS[filters.activeMapLayer]} tiers
                                        </span>
                                        {filters.isTierFiltered && (
                                            <button
                                                type="button"
                                                onClick={filters.resetTierFilters}
                                                className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-green-700 hover:bg-green-50"
                                            >
                                                Show all
                                            </button>
                                        )}
                                    </div>
                                    <div className="mt-1.5 space-y-0.5">
                                        {currentTiers.map(({ key, label, range, color }) => {
                                            const isActive = filters.activeFilters.includes(key);
                                            const isLightSwatch = color === '#e2e8f0' || color === '#eab308' || color === '#cbd5e1' || color === '#34d399';
                                            return (
                                                <button
                                                    key={key}
                                                    type="button"
                                                    aria-pressed={isActive}
                                                    onClick={() => filters.toggleFilter(key)}
                                                    className={`flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors ${
                                                        isActive ? 'text-stone-800 hover:bg-stone-50' : 'text-stone-400 hover:bg-stone-50'
                                                    }`}
                                                >
                                                    <span
                                                        aria-hidden="true"
                                                        className={`flex size-3.5 shrink-0 items-center justify-center rounded-sm border border-stone-300 ${
                                                            isActive ? 'opacity-100' : 'opacity-35'
                                                        }`}
                                                        style={{ backgroundColor: color }}
                                                    >
                                                        {isActive && <Check size={10} strokeWidth={3} className={isLightSwatch ? 'text-stone-900' : 'text-white'} />}
                                                    </span>
                                                    <span className="flex-1 truncate font-medium">{label}</span>
                                                    <span className="shrink-0 text-[11px] tabular-nums text-stone-500">{range}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            aria-pressed={filters.isCompareMode}
                            disabled={filters.years.length < 2}
                            onClick={() => filters.setIsCompareMode(!filters.isCompareMode)}
                            className={`${control} inline-flex items-center gap-1.5 font-semibold disabled:opacity-50 ${
                                filters.isCompareMode ? 'border-green-700/30 bg-green-50 text-green-700' : 'text-stone-700 hover:bg-stone-50'
                            }`}
                        >
                            <ArrowLeftRight size={14} aria-hidden="true" />
                            {filters.isCompareMode ? 'Comparing' : 'Compare'}
                        </button>
                    </div>
                </div>

                {/* Active Filter Chips & Live Matching Count */}
                {filters.hasActiveFilters && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {filters.activeMapLayer !== 'density' && (
                                <button
                                    type="button"
                                    onClick={() => filters.setActiveMapLayer('density')}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-stone-200 bg-stone-50 px-2 py-1 text-xs font-medium text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-100"
                                >
                                    <span>Layer: {LAYER_LABELS[filters.activeMapLayer]}</span>
                                    <X size={13} aria-hidden="true" className="text-stone-500" />
                                </button>
                            )}
                            {filters.isCompareMode && (
                                <button
                                    type="button"
                                    onClick={() => filters.setIsCompareMode(false)}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-green-700/25 bg-green-50 px-2 py-1 text-xs font-medium text-green-800 transition-colors hover:bg-green-100"
                                >
                                    <span>Compare: {filters.baselineYear} vs {filters.selectedYear}</span>
                                    <X size={13} aria-hidden="true" />
                                </button>
                            )}
                            {filters.selectedBarangay && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        filters.setSelectedBarangay(null);
                                        setQuery('');
                                    }}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-green-700/25 bg-green-50 px-2 py-1 text-xs font-medium text-green-800 transition-colors hover:bg-green-100"
                                >
                                    <span>Barangay: {filters.selectedBarangay}</span>
                                    <X size={13} aria-hidden="true" />
                                </button>
                            )}
                            {filters.isTierFiltered && (
                                selectedTierObjects.length > 0 ? (
                                    selectedTierObjects.map(tier => (
                                        <button
                                            key={tier.key}
                                            type="button"
                                            onClick={() => filters.toggleFilter(tier.key)}
                                            className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2 py-1 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-50"
                                        >
                                            <span className="size-2.5 shrink-0 rounded-full border border-stone-300" style={{ backgroundColor: tier.color }} aria-hidden="true" />
                                            <span>{tier.label}</span>
                                            <X size={13} aria-hidden="true" className="text-stone-400" />
                                        </button>
                                    ))
                                ) : (
                                    <button
                                        type="button"
                                        onClick={filters.resetTierFilters}
                                        className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                                    >
                                        <span>No tiers selected · Show all</span>
                                    </button>
                                )
                            )}
                            <button
                                type="button"
                                onClick={() => {
                                    filters.clearFilters();
                                    setQuery('');
                                }}
                                className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-800"
                            >
                                <RotateCcw size={12} aria-hidden="true" />
                                Reset all
                            </button>
                        </div>

                        {totalBarangays > 0 && (
                            <span className="inline-flex items-center rounded-md bg-stone-100 px-2 py-1 text-xs font-semibold tabular-nums text-stone-700">
                                {matchingCount} of {totalBarangays} barangays
                            </span>
                        )}
                    </div>
                )}
            </div>
        </header>
    );
}
