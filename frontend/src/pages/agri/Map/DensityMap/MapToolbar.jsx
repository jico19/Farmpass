import { useId, useMemo, useRef, useState } from 'react';
import { Search, X, Upload, SlidersHorizontal, RotateCcw } from 'lucide-react';

const PERIODS = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
const control = 'min-h-11 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-800 transition-colors focus:border-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700';

export default function MapToolbar({ map = [], survey = [], filters, onOpenUpload }) {
    const [query, setQuery] = useState('');
    const [searchOpen, setSearchOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const compareTriggerRef = useRef(null);
    const inputRef = useRef(null);
    const listboxId = useId();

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

    return (
        <header className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-black uppercase tracking-tight text-stone-800">Pig Population Map</h1>
                    <p className="mt-1 text-sm text-stone-600">
                        Sariaya · {PERIODS[filters.selectedQuarter - 1] || 'Select a period'} {filters.selectedYear}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onOpenUpload}
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-green-700 px-4 text-xs font-black uppercase tracking-widest text-white shadow-xs transition-colors hover:bg-green-600 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
                >
                    <Upload size={16} aria-hidden="true" /> Upload Survey
                </button>
            </div>

            <div className="rounded-xl border border-stone-200 bg-white p-3 shadow-xs">
                <div className="flex flex-wrap items-end gap-3">
                    <div
                        className="relative min-w-0 flex-1 basis-56"
                        onBlur={event => {
                            if (!event.currentTarget.contains(event.relatedTarget)) {
                                setSearchOpen(false);
                                setActiveIndex(-1);
                            }
                        }}
                    >
                        <label htmlFor="barangay-search" className="mb-1 block text-xs font-semibold text-stone-600">
                            Barangay
                        </label>
                        <div className="relative">
                            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-stone-500" />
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
                                    className="absolute right-0 top-0 flex size-11 items-center justify-center rounded-r-lg text-stone-600 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-green-700"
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
                                                <span className="shrink-0 text-xs tabular-nums text-stone-600">
                                                    {record?.has_observations
                                                        ? `${Number(record.total_pigs || 0).toLocaleString()} pigs`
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

                    <button
                        type="button"
                        aria-expanded={filtersOpen}
                        aria-controls="map-period-filters"
                        onClick={() => setFiltersOpen(!filtersOpen)}
                        className={`${control} inline-flex items-center gap-2 font-medium md:hidden`}
                    >
                        <SlidersHorizontal size={16} aria-hidden="true" /> Filters
                    </button>

                    <div id="map-period-filters" className={`${filtersOpen ? 'flex' : 'hidden'} w-full flex-wrap items-end gap-3 md:flex md:w-auto`}>
                        {filters.isCompareMode && (
                            <label className="flex flex-col gap-1 text-xs font-semibold text-green-700">
                                Baseline
                                <select
                                    aria-label="Baseline year"
                                    value={filters.baselineYear}
                                    onChange={event => filters.setBaselineYear(event.target.value)}
                                    className={`${control} border-green-700/30 bg-green-50/40`}
                                >
                                    {filters.years.filter(year => year !== filters.selectedYear).map(year => <option key={year}>{year}</option>)}
                                </select>
                            </label>
                        )}
                        <label className="flex flex-col gap-1 text-xs font-semibold text-stone-600">
                            {filters.isCompareMode ? 'Target year' : 'Year'}
                            <select value={filters.selectedYear} onChange={event => filters.setSelectedYear(event.target.value)} className={control}>
                                {!filters.years.length && <option value="">No periods</option>}
                                {filters.years.map(year => <option key={year}>{year}</option>)}
                            </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-semibold text-stone-600">
                            Quarter
                            <select value={filters.selectedQuarter || ''} onChange={event => filters.setSelectedQuarter(event.target.value)} className={control}>
                                {!filters.selectedQuarter && <option value="">No periods</option>}
                                {PERIODS.map((period, index) => (
                                    <option key={period} value={index + 1} disabled={!filters.availableQuarters.includes(index + 1)}>
                                        {period}{!filters.availableQuarters.includes(index + 1) ? ' · No data' : ''}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button
                            type="button"
                            ref={compareTriggerRef}
                            aria-pressed={filters.isCompareMode}
                            disabled={filters.years.length < 2}
                            onClick={() => filters.setIsCompareMode(!filters.isCompareMode)}
                            className={`${control} font-semibold disabled:opacity-50 ${
                                filters.isCompareMode ? 'border-green-700/30 bg-green-50 text-green-700' : 'hover:bg-stone-50'
                            }`}
                        >
                            {filters.isCompareMode ? 'Comparing' : 'Compare years'}
                        </button>
                        {filters.hasActiveFilters && (
                            <button
                                type="button"
                                onClick={() => {
                                    filters.clearFilters();
                                    setQuery('');
                                }}
                                className={`${control} inline-flex items-center gap-2 font-medium hover:bg-stone-50`}
                            >
                                <RotateCcw size={16} aria-hidden="true" /> Reset
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </header>
    );
}
