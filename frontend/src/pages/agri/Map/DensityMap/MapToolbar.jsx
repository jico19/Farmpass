import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
    Search,
    X,
    Upload,
    SlidersHorizontal,
    RotateCcw,
    ArrowRight,
    ArrowLeftRight,
    Calendar,
    Layers,
    Check,
} from 'lucide-react';
import { getActiveTiers, getLayerLabel } from './mapTiers';

const PERIODS = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];

const selectClass =
    'min-h-11 md:min-h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-sm md:text-xs font-semibold text-stone-800 transition-colors hover:border-stone-300 focus:border-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700 disabled:bg-stone-50 disabled:text-stone-400';

export default function MapToolbar({ map = [], survey = [], filters, filteredTotals, onOpenUpload }) {
    const [query, setQuery] = useState('');
    const [searchOpen, setSearchOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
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
        const onKeyDown = (event) => {
            if (event.key === 'Escape') setTierMenuOpen(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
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
        () => [
            { id: '__all__', name: null, label: 'All barangays' },
            ...matches.map(item => ({ id: item.id, name: item.name, label: item.name })),
        ],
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

    const periodSummary = filters.isCompareMode
        ? `${filters.baselineYear} → ${filters.selectedYear}`
        : filters.selectedQuarter === 'all'
            ? `Full Year ${filters.selectedYear || ''}`.trim()
            : `${PERIODS[filters.selectedQuarter - 1] || 'Period'} ${filters.selectedYear || ''}`.trim();

    const currentTiers = getActiveTiers(filters.activeMapLayer, filters.isCompareMode);
    const currentLayerLabel = getLayerLabel(filters.activeMapLayer, filters.isCompareMode);
    const selectedTierObjects = currentTiers.filter(t => filters.activeFilters.includes(t.key));
    const totalBarangays = filteredTotals?.totalBarangays ?? map.length;
    const matchingCount = filteredTotals?.matchingCount ?? totalBarangays;
    const canCompare = filters.years.length >= 2;
    const showSecondaryStrip = Boolean(filters.selectedBarangay || filters.isTierFiltered);

    const layers = [
        ['density', 'Population'],
        ['spatial_density', 'True density'],
        ['transport', 'Permit outflows'],
    ];

    return (
        <header className="shrink-0 space-y-2">
            {/* Row 1: Title, quick Barangay search, and primary Upload CTA */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2.5 min-w-0">
                    <h1 className="text-lg md:text-xl font-black uppercase tracking-tight text-stone-900">
                        Pig Population Map
                    </h1>
                    <span className="hidden sm:inline text-xs font-medium text-stone-500">
                        Sariaya · {periodSummary}
                    </span>
                </div>

                <div className="flex flex-1 sm:flex-initial items-center justify-end gap-2 min-w-0">
                    {/* Barangay Jump Search */}
                    <div
                        className="relative flex-1 sm:flex-initial sm:w-56 md:w-64 min-w-0"
                        onBlur={event => {
                            if (!event.currentTarget.contains(event.relatedTarget)) {
                                setSearchOpen(false);
                                setActiveIndex(-1);
                            }
                        }}
                    >
                        <label htmlFor="barangay-search" className="sr-only">
                            Find barangay
                        </label>
                        <Search
                            size={14}
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                        />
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
                            className="min-h-11 md:min-h-9 w-full rounded-lg border border-stone-200 bg-white pr-9 pl-9 text-sm md:text-xs text-stone-800 placeholder:text-stone-400 transition-colors hover:border-stone-300 focus:border-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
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
                                <X size={15} aria-hidden="true" />
                            </button>
                        )}
                        {searchOpen && (
                            <div
                                id={listboxId}
                                role="listbox"
                                aria-label="Barangay options"
                                className="absolute right-0 top-full z-40 mt-1 max-h-64 w-full min-w-[220px] overflow-auto rounded-lg border border-stone-200 bg-white p-1 shadow-md"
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
                                            className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs transition-colors ${
                                                opt.name === null ? 'font-bold text-green-700' : 'font-medium text-stone-800'
                                            } ${isHighlighted ? 'bg-green-50 text-green-800' : 'hover:bg-stone-100'}`}
                                        >
                                            <span className="truncate">{opt.label}</span>
                                            {opt.name !== null && (
                                                <span className="shrink-0 text-[11px] tabular-nums text-stone-500">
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
                                    <p className="p-3 text-xs text-stone-600">No matching barangays.</p>
                                )}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={onOpenUpload}
                        className="inline-flex min-h-11 md:min-h-9 shrink-0 items-center gap-2 rounded-lg bg-green-700 px-3.5 text-xs font-black uppercase tracking-wider text-white transition-colors hover:bg-green-800 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
                    >
                        <Upload size={14} aria-hidden="true" />
                        <span className="hidden sm:inline">Upload Survey</span>
                        <span className="sm:hidden">Upload</span>
                    </button>
                </div>
            </div>

            {/* Row 2: Unified Control Bar (3 clear logical zones: Layer | Time & Compare | Tiers) */}
            <div className="rounded-xl border border-stone-200 bg-white p-2 shadow-2xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Zone 1: Map Layer Segmented Control */}
                    <div
                        className="inline-flex min-h-11 md:min-h-9 flex-wrap items-center gap-0.5 rounded-lg bg-stone-100 p-1"
                        role="group"
                        aria-label="Map layer"
                    >
                        {layers.map(([layer, label]) => {
                            const active = filters.activeMapLayer === layer;
                            return (
                                <button
                                    key={layer}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => filters.setActiveMapLayer(layer)}
                                    className={`min-h-9 md:min-h-7 rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                                        active
                                            ? 'bg-white text-stone-900 shadow-2xs ring-1 ring-stone-200/80'
                                            : 'text-stone-600 hover:text-stone-900'
                                    }`}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </div>

                    {/* Mobile Filters Toggle */}
                    <button
                        type="button"
                        aria-expanded={mobileFiltersOpen}
                        aria-controls="map-time-and-tier-controls"
                        onClick={() => setMobileFiltersOpen(open => !open)}
                        className={`md:hidden inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                            mobileFiltersOpen || filters.isCompareMode || filters.isTierFiltered
                                ? 'border-green-700/30 bg-green-50 text-green-800'
                                : 'border-stone-200 bg-white text-stone-700'
                        }`}
                    >
                        <SlidersHorizontal size={14} aria-hidden="true" />
                        <span>{periodSummary}</span>
                    </button>

                    {/* Zone 2 & 3: Time / Compare + Tiers */}
                    <div
                        id="map-time-and-tier-controls"
                        className={`${mobileFiltersOpen ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-2 border-t border-stone-100 pt-2 md:flex md:w-auto md:border-t-0 md:pt-0`}
                    >
                        {/* Zone 2: Unified Time & Compare Control */}
                        <div className="flex flex-wrap items-center gap-2">
                            {/* Single vs Compare Mode Switch */}
                            <div
                                className="inline-flex min-h-11 md:min-h-9 items-center gap-0.5 rounded-lg bg-stone-100 p-1"
                                role="group"
                                aria-label="Time mode"
                            >
                                <button
                                    type="button"
                                    aria-pressed={!filters.isCompareMode}
                                    onClick={() => filters.setIsCompareMode(false)}
                                    className={`inline-flex min-h-9 md:min-h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                                        !filters.isCompareMode
                                            ? 'bg-white text-stone-900 shadow-2xs ring-1 ring-stone-200/80'
                                            : 'text-stone-600 hover:text-stone-900'
                                    }`}
                                >
                                    <Calendar size={13} aria-hidden="true" />
                                    <span>Single</span>
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={filters.isCompareMode}
                                    disabled={!canCompare}
                                    title={!canCompare ? 'Upload surveys from at least two years to compare' : 'Compare two full years'}
                                    onClick={() => filters.setIsCompareMode(true)}
                                    className={`inline-flex min-h-9 md:min-h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-green-700 ${
                                        filters.isCompareMode
                                            ? 'bg-green-700 text-white shadow-2xs'
                                            : 'text-stone-600 hover:text-stone-900'
                                    }`}
                                >
                                    <ArrowLeftRight size={13} aria-hidden="true" />
                                    <span>Compare</span>
                                </button>
                            </div>

                            {/* Contextual Date Selectors (no layout jump, reads naturally left-to-right) */}
                            {filters.isCompareMode ? (
                                <div className="flex items-center gap-1.5 rounded-lg border border-green-700/25 bg-green-50/50 px-2 py-0.5">
                                    <select
                                        aria-label="Baseline year"
                                        value={filters.baselineYear}
                                        onChange={event => filters.setBaselineYear(event.target.value)}
                                        className="min-h-9 md:min-h-8 rounded-md border border-stone-200 bg-white px-2 text-xs font-bold tabular-nums text-stone-800 focus:border-green-700 focus-visible:outline-2 focus-visible:outline-green-700"
                                    >
                                        {filters.years
                                            .filter(year => year !== filters.selectedYear)
                                            .map(year => (
                                                <option key={year} value={year}>{year}</option>
                                            ))}
                                    </select>
                                    <ArrowRight size={13} aria-hidden="true" className="shrink-0 text-green-700" />
                                    <select
                                        aria-label="Target year"
                                        value={filters.selectedYear}
                                        onChange={event => filters.setSelectedYear(event.target.value)}
                                        className="min-h-9 md:min-h-8 rounded-md border border-stone-200 bg-white px-2 text-xs font-bold tabular-nums text-stone-800 focus:border-green-700 focus-visible:outline-2 focus-visible:outline-green-700"
                                    >
                                        {filters.years.map(year => (
                                            <option key={year} value={year}>{year}</option>
                                        ))}
                                    </select>
                                    <span className="hidden sm:inline pl-1 pr-0.5 text-[11px] font-semibold text-green-800">
                                        Full year
                                    </span>
                                </div>
                            ) : (
                                <div className="flex items-center gap-1.5">
                                    <select
                                        aria-label="Year"
                                        value={filters.selectedYear}
                                        onChange={event => filters.setSelectedYear(event.target.value)}
                                        className={`${selectClass} tabular-nums`}
                                    >
                                        {!filters.years.length && <option value="">No years</option>}
                                        {filters.years.map(year => (
                                            <option key={year} value={year}>{year}</option>
                                        ))}
                                    </select>
                                    <select
                                        aria-label="Period"
                                        value={filters.selectedQuarter || ''}
                                        disabled={!filters.selectedYear}
                                        onChange={event => filters.setSelectedQuarter(event.target.value)}
                                        className={selectClass}
                                    >
                                        {!filters.selectedQuarter && <option value="">No periods</option>}
                                        {filters.selectedYear && (
                                            <option value="all">Full Year</option>
                                        )}
                                        {PERIODS.map((period, index) => (
                                            <option
                                                key={period}
                                                value={index + 1}
                                                disabled={!filters.availableQuarters.includes(index + 1)}
                                            >
                                                {period}{!filters.availableQuarters.includes(index + 1) ? ' · No data' : ''}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}
                        </div>

                        <div className="hidden md:block h-6 w-px bg-stone-200" aria-hidden="true" />

                        {/* Zone 3: Tier Filter Popover & Reset */}
                        <div className="flex items-center gap-1.5">
                            <div className="relative" ref={tierMenuRef}>
                                <button
                                    type="button"
                                    aria-expanded={tierMenuOpen}
                                    aria-controls={tierPopoverId}
                                    onClick={() => setTierMenuOpen(open => !open)}
                                    className={`min-h-11 md:min-h-9 inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                                        filters.isTierFiltered
                                            ? 'border-green-700/35 bg-green-50 text-green-800'
                                            : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50'
                                    }`}
                                >
                                    <Layers size={14} aria-hidden="true" />
                                    <span>Tiers</span>
                                    {filters.isTierFiltered && (
                                        <span className="rounded-md bg-green-700 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                                            {filters.activeFilters.length}/{currentTiers.length}
                                        </span>
                                    )}
                                </button>

                                {tierMenuOpen && (
                                    <div
                                        id={tierPopoverId}
                                        role="dialog"
                                        aria-label={`${currentLayerLabel} tier filters`}
                                        className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-stone-200 bg-white p-2 shadow-lg"
                                    >
                                        <div className="flex items-center justify-between border-b border-stone-100 px-1.5 pb-1.5">
                                            <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                                {currentLayerLabel}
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
                                                const isLightSwatch =
                                                    color === '#e2e8f0' ||
                                                    color === '#eab308' ||
                                                    color === '#cbd5e1' ||
                                                    color === '#34d399';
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
                                                            {isActive && (
                                                                <Check
                                                                    size={10}
                                                                    strokeWidth={3}
                                                                    className={isLightSwatch ? 'text-stone-900' : 'text-white'}
                                                                />
                                                            )}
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

                            {filters.hasActiveFilters && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        filters.clearFilters();
                                        setQuery('');
                                    }}
                                    title="Reset all filters"
                                    className="inline-flex min-h-11 md:min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    <RotateCcw size={13} aria-hidden="true" />
                                    <span>Reset</span>
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* Secondary Active Chips Strip — only appears when a Barangay or specific Tiers are filtered */}
                {showSecondaryStrip && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                            {filters.selectedBarangay && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        filters.setSelectedBarangay(null);
                                        setQuery('');
                                    }}
                                    className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-green-700/25 bg-green-50 px-2 py-1 text-xs font-semibold text-green-800 transition-colors hover:bg-green-100"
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
                                            <span
                                                className="size-2.5 shrink-0 rounded-full border border-stone-300"
                                                style={{ backgroundColor: tier.color }}
                                                aria-hidden="true"
                                            />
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
