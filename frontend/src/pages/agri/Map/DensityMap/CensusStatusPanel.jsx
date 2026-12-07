import Skeleton from 'react-loading-skeleton';
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, Truck, Filter, AlertTriangle, CheckCircle2, Users, UserCheck, Phone, Search } from "lucide-react";
import { LAYER_TIERS } from './mapTiers';

const RECON_BADGE = {
    exceeds_stock: { label: 'Exceeds census', cls: 'border-red-200 bg-red-50 text-red-700' },
    unreported_outflow: { label: 'Unreported origin', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    high_drawdown: { label: 'High drawdown', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    aligned: { label: 'Aligned', cls: 'border-green-200 bg-green-50 text-green-700' },
    no_outflows: { label: 'No outflows', cls: 'border-stone-200 bg-white text-stone-600' },
};

const PERIOD_LABELS = { 1: 'Jan–Mar', 2: 'Apr–Jun', 3: 'Jul–Sep', 4: 'Oct–Dec' };

const HERD_GROUPS = [
    {
        title: 'Breeding stock',
        barClass: 'bg-green-700',
        stages: [
            { key: 'inahin', label: 'Breeding sows' },
            { key: 'barako', label: 'Breeding boars' },
        ],
    },
    {
        title: 'Market & growing stock',
        barClass: 'bg-stone-600',
        stages: [
            { key: 'fattener', label: 'Market fatteners' },
            { key: 'grower', label: 'Growing stock' },
            { key: 'starter', label: 'Piglets / starters' },
            { key: 'bulaw', label: 'Bulaw' },
        ],
    },
];

const VERIFICATION_BADGE = {
    VERIFIED: { label: 'Verified', cls: 'border-green-200 bg-green-50 text-green-700' },
    PENDING_REVIEW: { label: 'Pending', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
    REJECTED: { label: 'Rejected', cls: 'border-red-200 bg-red-50 text-red-700' },
    UNVERIFIED: { label: 'Unverified', cls: 'border-stone-200 bg-stone-50 text-stone-600' },
};

function ReleasedPermitsList({ permits = [], isLoading = false }) {
    if (isLoading) {
        return (
            <div aria-busy="true" className="pt-1.5">
                <Skeleton height={44} borderRadius={8} />
            </div>
        );
    }
    if (!permits.length) return null;

    return (
        <div className="space-y-1.5 pt-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                Source permits ({permits.length})
            </p>
            <ul className="max-h-44 divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200 bg-white">
                {permits.map((permit) => {
                    const formattedDate = permit.transport_date
                        ? new Date(`${permit.transport_date}T00:00:00`).toLocaleDateString('en-PH', {
                            month: 'short', day: 'numeric', year: 'numeric',
                        })
                        : null;
                    return (
                        <li key={permit.id}>
                            <Link
                                to={`/agri/application/detail/${permit.id}`}
                                className="group flex items-start justify-between gap-2 px-2.5 py-2 transition-colors hover:bg-sky-50/70 focus-visible:outline-2 focus-visible:outline-green-700"
                            >
                                <div className="min-w-0">
                                    <p className="flex items-center gap-1 font-mono text-[11px] font-bold text-stone-800 group-hover:text-sky-800">
                                        <span className="truncate">{permit.application_id}</span>
                                        <ArrowUpRight size={11} aria-hidden="true" className="shrink-0 text-stone-400 group-hover:text-sky-700" />
                                    </p>
                                    <p className="mt-0.5 truncate text-[11px] text-stone-500" title={permit.destination}>
                                        {formattedDate ? `${formattedDate}${permit.destination ? ' · ' : ''}` : ''}
                                        {permit.destination || 'No destination'}
                                    </p>
                                </div>
                                <span className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-sky-800">
                                    {Number(permit.pigs || 0).toLocaleString()} pigs
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function BarangayDirectorySection({ directory, isLoading, isError, periodLabel }) {
    const [activeTab, setActiveTab] = useState('surveyed');
    const [searchQuery, setSearchQuery] = useState('');

    if (isLoading) {
        return (
            <div aria-busy="true" className="space-y-3 border-t border-stone-200 pt-4">
                <Skeleton width={140} height={14} />
                <Skeleton height={52} borderRadius={10} />
                <Skeleton width={150} height={14} />
                <Skeleton height={84} borderRadius={10} />
            </div>
        );
    }

    if (isError) {
        return (
            <div role="alert" className="border-t border-stone-200 pt-4 text-xs text-red-700">
                Could not load barangay staff and farmers directory.
            </div>
        );
    }

    if (!directory) return null;

    const staff = directory.barangay_staff || [];
    const surveyed = directory.surveyed_raisers || [];
    const registered = directory.registered_farmers || [];
    const activeList = activeTab === 'surveyed' ? surveyed : registered;
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const filteredList = normalizedQuery
        ? activeList.filter(item => {
            const name = (activeTab === 'surveyed' ? item.farmer_name : item.full_name) || '';
            const phone = (activeTab === 'surveyed' ? item.contact_number : item.phone_no) || '';
            return name.toLowerCase().includes(normalizedQuery) || phone.toLowerCase().includes(normalizedQuery);
        })
        : activeList;

    return (
        <div className="space-y-4 border-t border-stone-200 pt-4">
            {/* Barangay Staff (Hog Survey / CIS Officials) */}
            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                        <UserCheck size={14} aria-hidden="true" className="text-green-700" />
                        Barangay staff
                    </h3>
                    <span className="text-[11px] font-semibold tabular-nums text-stone-500">
                        {staff.length} assigned
                    </span>
                </div>

                {staff.length === 0 ? (
                    <p className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs text-stone-600">
                        No barangay official account assigned yet for this area.
                    </p>
                ) : (
                    <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
                        {staff.map(member => (
                            <li key={member.id} className="space-y-1 p-3">
                                <p className="text-xs font-bold text-stone-800">{member.full_name}</p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-600">
                                    {member.phone_no && (
                                        <a
                                            href={`tel:${member.phone_no}`}
                                            className="inline-flex items-center gap-1 font-medium text-green-700 hover:underline focus-visible:outline-2 focus-visible:outline-green-700"
                                        >
                                            <Phone size={11} aria-hidden="true" />
                                            <span className="tabular-nums">{member.phone_no}</span>
                                        </a>
                                    )}
                                    {member.email && (
                                        <span className="truncate text-stone-500">{member.email}</span>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {/* Farmers & Hog Raisers */}
            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                        <Users size={14} aria-hidden="true" className="text-green-700" />
                        Farmers &amp; hog raisers
                    </h3>
                </div>

                <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1" role="tablist" aria-label="Farmer list view">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'surveyed'}
                        onClick={() => { setActiveTab('surveyed'); setSearchQuery(''); }}
                        className={`min-h-8 rounded-md px-2 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            activeTab === 'surveyed'
                                ? 'bg-white text-green-700 shadow-xs'
                                : 'text-stone-600 hover:text-stone-800'
                        }`}
                    >
                        Surveyed ({surveyed.length})
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'registered'}
                        onClick={() => { setActiveTab('registered'); setSearchQuery(''); }}
                        className={`min-h-8 rounded-md px-2 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            activeTab === 'registered'
                                ? 'bg-white text-green-700 shadow-xs'
                                : 'text-stone-600 hover:text-stone-800'
                        }`}
                    >
                        Registered ({registered.length})
                    </button>
                </div>

                {activeList.length > 5 && (
                    <div className="relative">
                        <Search size={13} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2.5 text-stone-400" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            placeholder={activeTab === 'surveyed' ? 'Filter surveyed raisers…' : 'Filter registered farmers…'}
                            aria-label="Filter farmers in this barangay"
                            className="w-full rounded-lg border border-stone-200 bg-white py-1.5 pr-3 pl-8 text-xs text-stone-800 placeholder:text-stone-400 focus:border-green-700 focus-visible:outline-2 focus-visible:outline-green-700"
                        />
                    </div>
                )}

                {filteredList.length === 0 ? (
                    <p className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs text-stone-600">
                        {normalizedQuery
                            ? 'No matching farmers found.'
                            : activeTab === 'surveyed'
                                ? `No hog raisers surveyed in ${periodLabel || 'this period'}.`
                                : 'No registered FarmPass farmer accounts in this barangay.'}
                    </p>
                ) : (
                    <ul className="max-h-60 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white">
                        {activeTab === 'surveyed' ? (
                            filteredList.map(raiser => (
                                <li key={raiser.id} className="flex items-start justify-between gap-2 px-3 py-2">
                                    <div className="min-w-0">
                                        <p className="truncate text-xs font-semibold text-stone-800">{raiser.farmer_name}</p>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-stone-500">
                                            {raiser.contact_number ? (
                                                <a
                                                    href={`tel:${raiser.contact_number}`}
                                                    className="inline-flex items-center gap-1 font-medium text-green-700 hover:underline"
                                                >
                                                    <Phone size={10} aria-hidden="true" />
                                                    <span className="tabular-nums">{raiser.contact_number}</span>
                                                </a>
                                            ) : (
                                                <span>No contact</span>
                                            )}
                                            {raiser.survey_date && <span>· {raiser.survey_date}</span>}
                                        </div>
                                    </div>
                                    <span className="shrink-0 rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-bold tabular-nums text-stone-800">
                                        {Number(raiser.total_pigs || 0).toLocaleString()} pigs
                                    </span>
                                </li>
                            ))
                        ) : (
                            filteredList.map(farmer => {
                                const badge = VERIFICATION_BADGE[farmer.verification_status] || VERIFICATION_BADGE.UNVERIFIED;
                                return (
                                    <li key={farmer.id} className="flex items-start justify-between gap-2 px-3 py-2">
                                        <div className="min-w-0">
                                            <p className="truncate text-xs font-semibold text-stone-800">{farmer.full_name}</p>
                                            <div className="mt-0.5 text-[11px] text-stone-500">
                                                {farmer.phone_no ? (
                                                    <a
                                                        href={`tel:${farmer.phone_no}`}
                                                        className="inline-flex items-center gap-1 font-medium text-green-700 hover:underline"
                                                    >
                                                        <Phone size={10} aria-hidden="true" />
                                                        <span className="tabular-nums">{farmer.phone_no}</span>
                                                    </a>
                                                ) : (
                                                    <span>No contact</span>
                                                )}
                                            </div>
                                        </div>
                                        <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                                            {badge.label}
                                        </span>
                                    </li>
                                );
                            })
                        )}
                    </ul>
                )}
            </div>
        </div>
    );
}

const CensusStatusPanel = ({
    filters, totalPigs, municipalDensity = null, observedAreaKm2 = 0,
    operationalTakeaway, secondaryTakeaway, comparisonStats,
    survey = [], transportVolume = [], isMapDataUpdating = false,
    surveyLoading = false, surveyPlaceholder = false, surveyError = false,
    comparisonLoading = false, comparisonPlaceholder = false, comparisonError = false,
    transportLoading = false, transportError = false,
    compareSurvey = [], topHotspots = [], topDensityHotspots = [], topOutflows = [], topShifts = [], unreportedBarangays = [],
    matchingBarangays = [], filteredTotals = null, reconciliation = null,
    directory = null, directoryLoading = false, directoryError = false,
}) => {
    const { isCompareMode, selectedYear, selectedQuarter, baselineYear, selectedBarangay, setSelectedBarangay, activeMapLayer, isTierFiltered, resetTierFilters } = filters;
    const headingRef = useRef(null);
    const selectedRecord = selectedBarangay
        ? survey.find(row => row.barangay.toLowerCase() === selectedBarangay.toLowerCase()) : null;
    const transportRecord = selectedBarangay
        ? transportVolume.find(row => row.barangay.toLowerCase() === selectedBarangay.toLowerCase()) : null;
    const censusUpdating = surveyLoading || surveyPlaceholder || isMapDataUpdating
        || (isCompareMode && (comparisonLoading || comparisonPlaceholder));
    const hasObservations = selectedBarangay
        ? Boolean(selectedRecord?.has_observations) : survey.some(row => row.has_observations);
    const periodRecord = selectedRecord || survey[0];
    const coverage = survey[0]?.coverage;
    const pigs = selectedBarangay ? Number(selectedRecord?.total_pigs ?? 0) : totalPigs;
    const share = totalPigs > 0 ? (pigs / totalPigs * 100).toFixed(1) : null;
    const censusReady = !censusUpdating && !surveyError;
    const baselineRecord = compareSurvey.find(row => row.barangay.toLowerCase() === selectedBarangay?.toLowerCase());
    const selectedComparison = selectedRecord?.has_observations && baselineRecord?.has_observations
        && selectedRecord.quarter === baselineRecord.quarter
        ? Number(selectedRecord.total_pigs) - Number(baselineRecord.total_pigs) : null;
    const outflows = selectedBarangay ? transportRecord?.total_transported
        : transportVolume.length ? transportVolume.reduce((sum, row) => sum + Number(row.total_transported || 0), 0) : null;
    const censusDate = periodRecord?.census_date
        ? new Date(`${periodRecord.census_date}T00:00:00`).toLocaleDateString('en-PH', {
            month: 'short', day: 'numeric', year: 'numeric',
        }) : null;

    const selectAndFocus = (name) => {
        setSelectedBarangay(name);
        headingRef.current?.focus();
    };

    return (
        <section aria-label={selectedBarangay ? `${selectedBarangay} census` : 'Sariaya census'}
            className="min-w-0 bg-white p-4 font-sans text-xs text-stone-800">
            {selectedBarangay && (
                <button type="button" onClick={() => selectAndFocus(null)}
                    className="mb-3 flex min-h-10 w-full items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 py-1.5 text-left text-xs font-semibold text-stone-700 transition-colors hover:border-green-700/30 hover:bg-green-50 hover:text-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700">
                    <ArrowLeft size={15} aria-hidden="true" className="shrink-0" />
                    Back to Sariaya overview
                </button>
            )}

            <header className="space-y-1 border-b border-stone-200 pb-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-green-700">{selectedBarangay ? 'Barangay census' : 'Municipal census'}</p>
                <h2 ref={headingRef} tabIndex={-1}
                    className="rounded-md text-lg font-black leading-snug tracking-tight text-stone-800 wrap-break-word focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700">
                    {selectedBarangay || 'Sariaya overview'}
                </h2>
                <p className="text-xs leading-relaxed text-stone-600">
                    {censusReady && periodRecord?.quarter
                        ? `${PERIOD_LABELS[periodRecord.quarter]} ${periodRecord.year || selectedYear}${censusDate ? ` · Census dated ${censusDate}` : ''}`
                        : `Selected year: ${selectedYear}`}
                </p>
            </header>

            {activeMapLayer === 'transport' && (
                <div className="mt-4 space-y-1.5 rounded-xl border border-sky-200/80 bg-sky-50/50 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-800">
                            <Truck size={14} aria-hidden="true" className="text-sky-700" /> Permit outflows
                        </h3>
                        <span className="text-[11px] font-medium text-sky-800/80">{PERIOD_LABELS[selectedQuarter]} {selectedYear}</span>
                    </div>
                    {transportLoading ? <p role="status" className="text-xs text-stone-600">Loading transport figures…</p>
                        : transportError ? <p role="alert" className="text-xs text-red-700">Transport figures could not be loaded. Refresh to try again.</p>
                            : outflows != null ? <p className="text-2xl font-black tracking-tight tabular-nums text-stone-800">{Number(outflows).toLocaleString()} <span className="text-xs font-semibold text-stone-600">pigs</span></p>
                                : <p className="text-stone-600">Transport figures unavailable.</p>}
                    {selectedBarangay && (
                        <ReleasedPermitsList permits={directory?.released_permits} isLoading={directoryLoading} />
                    )}
                </div>
            )}

            {activeMapLayer === 'growth' && selectedBarangay && (
                <div className="mt-4 space-y-1.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">Population change</h3>
                        <span className="text-[11px] font-medium text-stone-500">{baselineYear} to {selectedYear} · {PERIOD_LABELS[selectedQuarter]}</span>
                    </div>
                    {comparisonError || surveyError ? <p role="alert" className="text-xs text-red-700">Comparison could not be loaded.</p>
                        : censusUpdating ? <p role="status" className="text-xs text-stone-600">Updating comparison…</p>
                            : selectedComparison === null ? <p className="text-xs text-stone-600">No observations in both periods for this barangay.</p>
                                : <>
                                    <p className={`text-2xl font-black tracking-tight tabular-nums ${selectedComparison > 0 ? 'text-green-700' : selectedComparison < 0 ? 'text-red-700' : 'text-stone-800'}`}>
                                        {selectedComparison > 0 ? '+' : ''}{selectedComparison.toLocaleString()} <span className="text-xs font-semibold text-stone-600">pigs</span>
                                    </p>
                                    <p className="text-xs tabular-nums text-stone-600">{Number(baselineRecord.total_pigs).toLocaleString()} to {Number(selectedRecord.total_pigs).toLocaleString()} recorded pigs</p>
                                    <p className="text-xs font-medium text-stone-600">{Number(baselineRecord.total_pigs) > 0 ? `${(selectedComparison / Number(baselineRecord.total_pigs) * 100).toFixed(1)}% change` : 'Percentage change unavailable because the baseline is zero.'}</p>
                                </>}
                </div>
            )}

            {censusReady && periodRecord?.period_status === 'in_progress' && (
                <div role="status" className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sky-900">
                    <p className="text-xs font-bold">Census in progress</p>
                    <p className="mt-1 text-xs leading-relaxed">
                        The {PERIOD_LABELS[periodRecord.quarter]} census is still open. {coverage?.observed_barangays || 0} of {coverage?.total_barangays || 0} barangays reporting.
                    </p>
                </div>
            )}

            <div aria-busy={censusUpdating} className="flex flex-col gap-4 py-4">
                <p role="status" className={censusUpdating ? 'text-xs text-stone-600' : 'sr-only'}>
                    {censusUpdating ? (surveyLoading ? 'Loading census…' : 'Updating census…') : ''}
                </p>

                {censusUpdating ? (
                    <div aria-hidden="true" className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                        <Skeleton width={96} height={12} />
                        <Skeleton width={120} height={28} />
                        <Skeleton width="75%" height={12} />
                    </div>
                ) : null}

                {censusReady && !selectedBarangay && isTierFiltered && (
                    <div className="space-y-2.5 rounded-xl border border-green-700/25 bg-green-50/40 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-green-800">
                                <Filter size={12} aria-hidden="true" />
                                Filtered · {filteredTotals?.matchingCount ?? matchingBarangays.length} of {filteredTotals?.totalBarangays ?? 0}
                            </h3>
                            <button
                                type="button"
                                onClick={resetTierFilters}
                                className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-green-700 hover:bg-green-100 focus-visible:outline-2 focus-visible:outline-green-700"
                            >
                                Show all
                            </button>
                        </div>

                        {matchingBarangays.length === 0 ? (
                            <p className="text-xs leading-relaxed text-stone-600">
                                No barangays match the selected tiers.
                            </p>
                        ) : (
                            <>
                                <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                                    <p className="text-[11px] font-medium text-stone-500">
                                        {activeMapLayer === 'transport'
                                            ? 'Filtered permit outflows'
                                            : activeMapLayer === 'growth'
                                                ? 'Filtered net change'
                                                : activeMapLayer === 'spatial_density'
                                                    ? 'Filtered average density'
                                                    : 'Filtered recorded pigs'}
                                    </p>
                                    <p className="mt-0.5 text-xl font-black tracking-tight tabular-nums text-stone-800">
                                        {activeMapLayer === 'transport'
                                            ? `${Number(filteredTotals?.totalTransported || 0).toLocaleString()} pigs`
                                            : activeMapLayer === 'growth'
                                                ? `${filteredTotals?.netDiff > 0 ? '+' : ''}${Number(filteredTotals?.netDiff || 0).toLocaleString()} pigs`
                                                : activeMapLayer === 'spatial_density'
                                                    ? (filteredTotals?.avgDensity != null
                                                        ? `${filteredTotals.avgDensity.toLocaleString()} pigs/km²`
                                                        : 'No data')
                                                    : `${Number(filteredTotals?.totalPigs || 0).toLocaleString()} pigs`}
                                    </p>
                                </div>

                                <ol className="max-h-52 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1">
                                    {matchingBarangays.map(item => {
                                        const tierMeta = (LAYER_TIERS[activeMapLayer] || LAYER_TIERS.density).find(t => t.key === item.tierKey);
                                        const valueLabel = activeMapLayer === 'transport'
                                            ? `${item.transportedPigs.toLocaleString()}`
                                            : activeMapLayer === 'growth'
                                                ? (item.diff === null ? 'No data' : `${item.diff > 0 ? '+' : '−'}${Math.abs(item.diff).toLocaleString()}`)
                                                : activeMapLayer === 'spatial_density'
                                                    ? (item.pigsPerKm2 != null ? `${item.pigsPerKm2.toLocaleString()}/km²` : 'No data')
                                                    : (item.hasObservations ? item.totalPigs.toLocaleString() : 'No data');
                                        return (
                                            <li key={item.name}>
                                                <button
                                                    type="button"
                                                    onClick={() => selectAndFocus(item.name)}
                                                    className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700"
                                                >
                                                    <span
                                                        aria-hidden="true"
                                                        className="size-2.5 shrink-0 rounded-full border border-stone-300"
                                                        style={{ backgroundColor: tierMeta?.color || '#cbd5e1' }}
                                                    />
                                                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-stone-800">{item.name}</span>
                                                    <span className="shrink-0 text-xs font-bold tabular-nums text-stone-700">{valueLabel}</span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ol>
                            </>
                        )}
                    </div>
                )}

                {censusUpdating ? null : surveyError ? (
                    <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 leading-relaxed">
                        <p className="font-semibold text-stone-800">Census could not be loaded</p>
                        <p className="mt-1 text-stone-600">Refresh the page to try again.</p>
                    </div>
                ) : (
                    <>
                        {reconciliation && !transportLoading && !transportError && (
                            (() => {
                                const target = selectedBarangay ? reconciliation.selected : null;
                                const surveyed = selectedBarangay ? (target?.totalPigs ?? 0) : reconciliation.totalSurveyed;
                                const shipped = selectedBarangay ? (target?.transportedPigs ?? 0) : reconciliation.totalOutflows;
                                const pct = selectedBarangay ? target?.outflowRate : reconciliation.municipalOutflowPct;
                                const flagged = reconciliation.flaggedBarangays || [];
                                const statusKey = selectedBarangay
                                    ? (target?.reconciliationStatus || 'no_outflows')
                                    : (flagged.some(f => f.reconciliationStatus === 'exceeds_stock')
                                        ? 'exceeds_stock'
                                        : flagged.some(f => f.reconciliationStatus === 'unreported_outflow')
                                            ? 'unreported_outflow'
                                            : flagged.length > 0
                                                ? 'high_drawdown'
                                                : shipped > 0 ? 'aligned' : 'no_outflows');
                                const badge = RECON_BADGE[statusKey] || RECON_BADGE.no_outflows;
                                const isAlert = statusKey === 'exceeds_stock' || statusKey === 'unreported_outflow';

                                return (
                                    <div className={`space-y-2.5 rounded-xl border p-3.5 ${isAlert ? 'border-amber-200 bg-amber-50/40' : 'border-stone-200 bg-stone-50/70'}`}>
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-600">
                                                {isAlert
                                                    ? <AlertTriangle size={13} aria-hidden="true" className="text-amber-700" />
                                                    : <CheckCircle2 size={13} aria-hidden="true" className="text-green-700" />}
                                                Census vs. Outflows
                                            </h3>
                                            <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                                                {selectedBarangay || !flagged.length ? badge.label : `${flagged.length} flagged`}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2">
                                            <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                                                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">Surveyed</p>
                                                <p className="mt-0.5 text-sm font-black tabular-nums text-stone-800">{Number(surveyed).toLocaleString()}</p>
                                            </div>
                                            <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                                                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">Released</p>
                                                <p className="mt-0.5 text-sm font-black tabular-nums text-sky-800">{Number(shipped).toLocaleString()}</p>
                                            </div>
                                            <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                                                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">Outflow %</p>
                                                <p className="mt-0.5 text-sm font-black tabular-nums text-stone-800">
                                                    {pct != null ? `${pct.toFixed(1)}%` : '—'}
                                                </p>
                                            </div>
                                        </div>

                                        {selectedBarangay ? (
                                            statusKey === 'exceeds_stock' ? (
                                                <p className="text-xs leading-relaxed text-red-700">
                                                    Released outflows ({shipped.toLocaleString()} pigs) exceed surveyed stock ({surveyed.toLocaleString()} pigs) by {(shipped - surveyed).toLocaleString()} — verify latest barangay survey.
                                                </p>
                                            ) : statusKey === 'unreported_outflow' ? (
                                                <p className="text-xs leading-relaxed text-amber-800">
                                                    {shipped.toLocaleString()} pigs shipped via released permits, but this barangay has no surveyed stock recorded for this period.
                                                </p>
                                            ) : statusKey === 'high_drawdown' ? (
                                                <p className="text-xs leading-relaxed text-amber-800">
                                                    High outflow drawdown ({pct?.toFixed(1)}% of surveyed stock shipped this quarter).
                                                </p>
                                            ) : null
                                        ) : flagged.length > 0 && (
                                            <div className="space-y-1 pt-0.5">
                                                <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Discrepancies to review</p>
                                                <ul className="max-h-36 divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200 bg-white p-1">
                                                    {flagged.map(item => {
                                                        const itemBadge = RECON_BADGE[item.reconciliationStatus] || RECON_BADGE.high_drawdown;
                                                        return (
                                                            <li key={item.name}>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => selectAndFocus(item.name)}
                                                                    className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-amber-50/70 focus-visible:outline-2 focus-visible:outline-green-700"
                                                                >
                                                                    <span className="min-w-0 truncate text-xs font-semibold text-stone-800">{item.name}</span>
                                                                    <span className="flex shrink-0 items-center gap-1.5">
                                                                        <span className="text-[11px] font-semibold tabular-nums text-stone-600">
                                                                            {item.transportedPigs.toLocaleString()}/{item.hasObservations ? item.totalPigs.toLocaleString() : '0'}
                                                                        </span>
                                                                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${itemBadge.cls}`}>
                                                                            {itemBadge.label}
                                                                        </span>
                                                                    </span>
                                                                </button>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            </div>
                                        )}
                                    </div>
                                );
                            })()
                        )}

                        {!hasObservations ? (
                            <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 leading-relaxed">
                                <p className="font-semibold text-stone-800">No census observations for this period</p>
                                <p className="text-stone-600">Try another year or quarter. Missing observations do not mean zero pigs.</p>
                            </div>
                        ) : (
                            <>
                        <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                    {activeMapLayer === 'spatial_density' ? 'True pig density' : 'Recorded pigs'}
                                </p>
                                {selectedBarangay ? (
                                    <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                                        {activeMapLayer === 'spatial_density'
                                            ? (selectedRecord.spatial_density_level === 'None' ? 'Zero' : (selectedRecord.spatial_density_level || 'No data'))
                                            : (selectedRecord.density_level === 'None' ? 'Zero' : selectedRecord.density_level)}
                                    </span>
                                ) : coverage && (
                                    <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-stone-700">
                                        {coverage.observed_barangays}/{coverage.total_barangays} reporting
                                    </span>
                                )}
                            </div>
                            {activeMapLayer === 'spatial_density' ? (
                                <p className="text-3xl font-black tracking-tight tabular-nums text-stone-800">
                                    {selectedBarangay
                                        ? (selectedRecord?.pigs_per_km2 != null ? Number(selectedRecord.pigs_per_km2).toLocaleString() : '—')
                                        : (municipalDensity != null ? municipalDensity.toLocaleString() : '—')}
                                    <span className="ml-1.5 text-xs font-semibold text-stone-500">pigs/km²</span>
                                </p>
                            ) : (
                                <p className="text-3xl font-black tracking-tight tabular-nums text-stone-800">{pigs.toLocaleString()}</p>
                            )}
                            {selectedBarangay ? (
                                <div className="space-y-2">
                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs leading-relaxed text-stone-600">
                                        {activeMapLayer === 'spatial_density'
                                            ? <span className="font-medium text-stone-700">{pigs.toLocaleString()} recorded pigs</span>
                                            : (share !== null && <span className="font-medium text-stone-700">{share}% of municipal total</span>)}
                                        <span>·</span>
                                        <span>{selectedRecord.raiser_count.toLocaleString()} reporting raisers</span>
                                    </div>
                                    {selectedRecord?.area_km2 != null && (
                                        <div className="grid grid-cols-2 gap-2 pt-0.5">
                                            <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                                                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">Land area</p>
                                                <p className="mt-0.5 text-xs font-black tabular-nums text-stone-800">
                                                    {Number(selectedRecord.area_km2).toFixed(2)} km²
                                                </p>
                                            </div>
                                            <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                                                <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                                                    {activeMapLayer === 'spatial_density' ? 'Municipal share' : 'True density'}
                                                </p>
                                                <p className="mt-0.5 text-xs font-black tabular-nums text-stone-800">
                                                    {activeMapLayer === 'spatial_density'
                                                        ? (share !== null ? `${share}%` : '—')
                                                        : (selectedRecord.pigs_per_km2 != null ? `${Number(selectedRecord.pigs_per_km2).toLocaleString()}/km²` : '—')}
                                                </p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ) : coverage && (
                                <div className="space-y-2 pt-0.5">
                                    {activeMapLayer === 'spatial_density' && (
                                        <p className="text-xs tabular-nums text-stone-600">
                                            {pigs.toLocaleString()} pigs across {observedAreaKm2.toFixed(1)} km² observed land
                                        </p>
                                    )}
                                    <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-stone-200">
                                        <div
                                            className="h-full rounded-full bg-green-700 transition-all"
                                            style={{ width: `${coverage.total_barangays > 0 ? Math.round((coverage.observed_barangays / coverage.total_barangays) * 100) : 0}%` }}
                                        />
                                    </div>
                                    {unreportedBarangays.length > 0 && (
                                        <details className="rounded-lg border border-stone-200 bg-white p-2.5">
                                            <summary className="cursor-pointer text-xs font-semibold text-stone-700 hover:text-green-700 focus-visible:outline-2 focus-visible:outline-green-700">
                                                View {unreportedBarangays.length} unreported barangay{unreportedBarangays.length === 1 ? '' : 's'}
                                            </summary>
                                            <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-1">
                                                {unreportedBarangays.map(name => (
                                                    <button
                                                        key={name}
                                                        type="button"
                                                        onClick={() => selectAndFocus(name)}
                                                        className="rounded-md border border-stone-200 bg-stone-50 px-2 py-1 text-xs font-medium text-stone-700 transition-colors hover:border-green-700/30 hover:bg-green-50 hover:text-green-700 focus-visible:outline-2 focus-visible:outline-green-700"
                                                    >
                                                        {name}
                                                    </button>
                                                ))}
                                            </div>
                                        </details>
                                    )}
                                </div>
                            )}
                        </div>

                        {selectedBarangay && (
                            <div className="space-y-4 border-t border-stone-200 pt-4">
                                <h3 className="text-sm font-bold tracking-tight text-stone-800">Herd breakdown</h3>
                                {HERD_GROUPS.map(group => {
                                    const groupTotal = group.stages.reduce((sum, s) => sum + Number(selectedRecord.breakdown?.[s.key] ?? 0), 0);
                                    const groupPct = pigs > 0 ? Math.round(groupTotal / pigs * 100) : null;
                                    return (
                                        <div key={group.title} className="space-y-2.5 rounded-xl border border-stone-200/80 bg-white p-3">
                                            <div className="flex items-baseline justify-between gap-2 border-b border-stone-100 pb-2">
                                                <h4 className="text-xs font-bold text-stone-800">{group.title}</h4>
                                                <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-stone-700">
                                                    {groupTotal.toLocaleString()}{groupPct !== null ? ` (${groupPct}%)` : ''}
                                                </span>
                                            </div>
                                            <dl className="space-y-2.5">
                                                {group.stages.map(stage => {
                                                    const count = Number(selectedRecord.breakdown?.[stage.key] ?? 0);
                                                    const percentage = pigs > 0 ? Math.round(count / pigs * 100) : null;
                                                    return (
                                                        <div key={stage.key} className="space-y-1">
                                                            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                                                <dt className="text-xs text-stone-600">{stage.label}</dt>
                                                                <dd className="text-xs font-semibold tabular-nums text-stone-800">
                                                                    {count.toLocaleString()}
                                                                    {percentage !== null && <span className="ml-2 font-normal text-stone-500">{percentage}%</span>}
                                                                </dd>
                                                            </div>
                                                            <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-stone-100">
                                                                <div className={`h-full rounded-full ${group.barClass}`} style={{ width: `${percentage ?? 0}%` }} />
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </dl>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                            </>
                        )}
                    </>
                )}

                {censusReady && !selectedBarangay && isCompareMode && (
                    <div className={`space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 ${activeMapLayer === 'growth' ? 'order-first' : ''}`}>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">{baselineYear} to {selectedYear}</h3>
                        {comparisonError ? (
                            <p role="alert" className="text-stone-600">Comparison could not be loaded. Refresh the page to try again.</p>
                        ) : comparisonStats ? (
                            <>
                                <dl className="grid grid-cols-2 gap-3">
                                    <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                                        <dt className="text-[11px] font-medium text-stone-500">{baselineYear} pigs</dt>
                                        <dd className="mt-0.5 text-base font-bold tabular-nums text-stone-800">{comparisonStats.baseTotal.toLocaleString()}</dd>
                                    </div>
                                    <div className="rounded-lg border border-stone-200 bg-white p-2.5">
                                        <dt className="text-[11px] font-medium text-stone-500">{selectedYear} pigs</dt>
                                        <dd className="mt-0.5 text-base font-bold tabular-nums text-stone-800">{comparisonStats.targetTotal.toLocaleString()}</dd>
                                    </div>
                                </dl>
                                <p className={`text-xs font-bold tabular-nums ${comparisonStats.netDiff > 0 ? 'text-green-700' : comparisonStats.netDiff < 0 ? 'text-red-700' : 'text-stone-800'}`}>
                                    {comparisonStats.netDiff === 0
                                        ? 'No change in recorded pigs'
                                        : `${comparisonStats.netDiff > 0 ? '+' : '−'}${Math.abs(comparisonStats.netDiff).toLocaleString()} pigs (${comparisonStats.netDiff > 0 ? 'increase' : 'decrease'})`}
                                    {comparisonStats.baseTotal > 0 && comparisonStats.netDiff !== 0 && ` · ${comparisonStats.netPct}%`}
                                </p>
                                {comparisonStats.baseTotal === 0 && <p className="text-xs text-stone-600">Percentage change unavailable because the baseline is zero.</p>}
                                <p className="text-[11px] leading-relaxed text-stone-500">
                                    Only barangays observed in both years are included. These comparison totals may differ from the municipal total above.
                                </p>
                            </>
                        ) : (
                            <p className="leading-relaxed text-stone-600">No matching census period with observations is available for these years.</p>
                        )}
                    </div>
                )}

                {censusReady && !selectedBarangay && activeMapLayer === 'density' && topHotspots.length > 0 && (
                    <div className="space-y-2 border-t border-stone-200 pt-4">
                        <h3 className="text-sm font-bold tracking-tight text-stone-800">Largest recorded populations</h3>
                        <ol className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white p-1">
                            {topHotspots.map(spot => (
                                <li key={spot.name}>
                                    <button type="button" onClick={() => selectAndFocus(spot.name)}
                                        className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700">
                                        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-stone-100 text-[11px] font-bold tabular-nums text-stone-600">{spot.rank}</span>
                                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-stone-800">{spot.name}</span>
                                        <span className="text-xs font-bold tabular-nums text-stone-800">{spot.totalPigs.toLocaleString()}</span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </div>
                )}

                {censusReady && !selectedBarangay && activeMapLayer === 'spatial_density' && topDensityHotspots.length > 0 && (
                    <div className="space-y-2 border-t border-stone-200 pt-4">
                        <h3 className="text-sm font-bold tracking-tight text-stone-800">Highest pig density (pigs/km²)</h3>
                        <ol className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white p-1">
                            {topDensityHotspots.map(spot => (
                                <li key={spot.name}>
                                    <button type="button" onClick={() => selectAndFocus(spot.name)}
                                        className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700">
                                        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-stone-100 text-[11px] font-bold tabular-nums text-stone-600">{spot.rank}</span>
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-xs font-semibold text-stone-800">{spot.name}</p>
                                            <p className="text-[10px] tabular-nums text-stone-500">
                                                {spot.totalPigs.toLocaleString()} pigs · {spot.areaKm2?.toFixed(2)} km²
                                            </p>
                                        </div>
                                        <span className="shrink-0 text-xs font-bold tabular-nums text-stone-800">{spot.pigsPerKm2.toLocaleString()}/km²</span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </div>
                )}

                {censusReady && !selectedBarangay && activeMapLayer === 'transport' && topOutflows.length > 0 && (
                    <div className="space-y-2 border-t border-stone-200 pt-4">
                        <h3 className="text-sm font-bold tracking-tight text-stone-800">Highest permit outflows</h3>
                        <ol className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white p-1">
                            {topOutflows.map(spot => (
                                <li key={spot.name}>
                                    <button type="button" onClick={() => selectAndFocus(spot.name)}
                                        className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700">
                                        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-stone-100 text-[11px] font-bold tabular-nums text-stone-600">{spot.rank}</span>
                                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-stone-800">{spot.name}</span>
                                        <span className="text-xs font-bold tabular-nums text-sky-700">{spot.totalTransported.toLocaleString()}</span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </div>
                )}

                {censusReady && !selectedBarangay && activeMapLayer === 'growth' && isCompareMode && topShifts.length > 0 && (
                    <div className="space-y-2 border-t border-stone-200 pt-4">
                        <h3 className="text-sm font-bold tracking-tight text-stone-800">Largest population shifts</h3>
                        <ol className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white p-1">
                            {topShifts.map(spot => (
                                <li key={spot.name}>
                                    <button type="button" onClick={() => selectAndFocus(spot.name)}
                                        className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700">
                                        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-stone-100 text-[11px] font-bold tabular-nums text-stone-600">{spot.rank}</span>
                                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-stone-800">{spot.name}</span>
                                        <span className={`text-xs font-bold tabular-nums ${spot.diff > 0 ? 'text-green-700' : 'text-red-700'}`}>
                                            {spot.diff > 0 ? '+' : '−'}{Math.abs(spot.diff).toLocaleString()}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </div>
                )}

                {censusReady && hasObservations && operationalTakeaway && (
                    <div className="space-y-2.5 border-t border-stone-200 pt-4">
                        <h3 className="text-sm font-bold tracking-tight text-stone-800">{selectedBarangay ? 'Census note' : 'Census summary'}</h3>
                        <p className="text-xs leading-relaxed text-stone-600">{operationalTakeaway.insight}</p>
                        {operationalTakeaway.affectedBarangays?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {operationalTakeaway.affectedBarangays.map(name => (
                                    <button key={name} type="button" onClick={() => selectAndFocus(name)}
                                        className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-left text-xs font-medium text-stone-700 transition-colors hover:border-green-700/30 hover:bg-green-50 hover:text-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700">
                                        <span className="min-w-0 wrap-break-word">{name}</span>
                                        <ArrowUpRight size={13} aria-hidden="true" className="shrink-0" />
                                    </button>
                                ))}
                            </div>
                        )}
                        {operationalTakeaway.action && (
                            <div className="rounded-lg border border-green-700/20 bg-green-50/60 p-3 text-xs leading-relaxed text-stone-700">
                                <span className="mb-0.5 block font-bold text-green-800">Suggested action</span>
                                {operationalTakeaway.action}
                            </div>
                        )}
                    </div>
                )}

                {censusReady && secondaryTakeaway && (
                    <div className="space-y-1.5 border-t border-stone-200 pt-4">
                        <h3 className="text-sm font-bold tracking-tight text-stone-800">{secondaryTakeaway.title}</h3>
                        <p className="text-xs leading-relaxed text-stone-600">{secondaryTakeaway.insight}</p>
                    </div>
                )}

                {censusReady && operationalTakeaway?.why && (
                    <details key={`${selectedBarangay || 'municipal'}-${selectedYear}-${baselineYear}-${periodRecord?.census_date}`}
                        className="border-t border-stone-200 pt-3">
                        <summary className="min-h-9 cursor-pointer rounded-lg py-1.5 text-xs font-semibold text-stone-600 marker:text-green-700 hover:text-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700">
                            How this is calculated
                        </summary>
                        <div className="mt-2 space-y-3 text-xs leading-relaxed text-stone-600">
                            <p>{operationalTakeaway.why.summary}</p>
                            {operationalTakeaway.why.formula && <p className="wrap-anywhere">{operationalTakeaway.why.formula}</p>}
                            <dl className="space-y-2">
                                {operationalTakeaway.why.evidence?.map((item, index) => (
                                    <div key={index} className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                                        <dt className="min-w-0 wrap-anywhere">{item.label}</dt>
                                        <dd className="min-w-0 font-medium text-stone-800 tabular-nums wrap-anywhere">{item.value}</dd>
                                    </div>
                                ))}
                            </dl>
                        </div>
                    </details>
                )}
            </div>

            {selectedBarangay && (
                <BarangayDirectorySection
                    key={`${selectedBarangay}-${selectedYear}-${selectedQuarter}`}
                    directory={directory}
                    isLoading={directoryLoading}
                    isError={directoryError}
                    periodLabel={`${PERIOD_LABELS[selectedQuarter] || ''} ${selectedYear || ''}`.trim()}
                />
            )}

            {selectedBarangay && activeMapLayer !== 'transport' && (
                <div className="space-y-2 border-t border-stone-200 pt-4">
                    <h3 className="flex items-start gap-2 text-sm font-semibold text-stone-800">
                        <Truck size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-sky-700" />
                        Permit outflows · {PERIOD_LABELS[selectedQuarter]} {selectedYear}
                    </h3>
                    {transportLoading ? (
                        <p role="status" className="text-xs text-stone-600">Loading transport figures…</p>
                    ) : transportError ? (
                        <p role="alert" className="text-xs leading-relaxed text-red-700">Transport figures could not be loaded. Refresh the page to try again.</p>
                    ) : transportRecord?.total_transported != null ? (
                        <p className="text-xl font-semibold tabular-nums text-stone-800">{Number(transportRecord.total_transported).toLocaleString()} <span className="text-xs font-normal text-stone-600">pigs</span></p>
                    ) : (
                        <p className="text-xs text-stone-600">Transport figures unavailable for this barangay.</p>
                    )}
                    <p className="text-xs leading-relaxed text-stone-600">Uses the same period as the census map.</p>
                    <ReleasedPermitsList permits={directory?.released_permits} isLoading={directoryLoading} />
                </div>
            )}
        </section>
    );
};

export default CensusStatusPanel;
