import Skeleton from 'react-loading-skeleton';
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
    ArrowLeft,
    ArrowUpRight,
    Truck,
    Filter,
    AlertTriangle,
    CheckCircle2,
    Users,
    UserCheck,
    Phone,
    Search,
    Info,
    TrendingUp,
    TrendingDown,
} from "lucide-react";
import { getActiveTiers, getLayerLabel } from './mapTiers';
import { formatDate } from '../../../../lib/utils';

const STATUS_BADGE = {
    exceeds_stock: { label: 'More shipped than surveyed', shortLabel: 'Exceeds survey', cls: 'border-red-200 bg-red-50 text-red-700', bar: 'bg-red-600' },
    unreported_outflow: { label: 'No survey on file', shortLabel: 'No survey', cls: 'border-amber-200 bg-amber-50 text-amber-800', bar: 'bg-amber-500' },
    high_drawdown: { label: 'Over 50% shipped', shortLabel: 'Over 50% shipped', cls: 'border-amber-200 bg-amber-50 text-amber-800', bar: 'bg-amber-500' },
    aligned: { label: 'Within survey count', shortLabel: 'Within survey', cls: 'border-green-200 bg-green-50 text-green-700', bar: 'bg-sky-600' },
    no_outflows: { label: 'No shipments', shortLabel: 'No shipments', cls: 'border-stone-200 bg-white text-stone-600', bar: 'bg-stone-300' },
};

const PERIOD_LABELS = { 1: 'Jan–Mar', 2: 'Apr–Jun', 3: 'Jul–Sep', 4: 'Oct–Dec' };

const formatPeriodLabel = (quarter, year) => {
    if (quarter === 'all') return `Full Year ${year || ''}`.trim();
    const label = PERIOD_LABELS[quarter];
    return label ? `${label} ${year || ''}`.trim() : `${year || ''}`.trim();
};

const HERD_GROUPS = [
    {
        title: 'Breeding stock',
        barClass: 'bg-green-700',
        stages: [
            { key: 'inahin', label: 'Breeding sows (Inahin)' },
            { key: 'barako', label: 'Breeding boars (Barako)' },
        ],
    },
    {
        title: 'Market & growing stock',
        barClass: 'bg-stone-600',
        stages: [
            { key: 'fattener', label: 'Fatteners' },
            { key: 'grower', label: 'Growers' },
            { key: 'starter', label: 'Starters / piglets' },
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

function ReleasedPermitsList({ permits = [], isLoading = false, periodLabel }) {
    if (isLoading) {
        return (
            <div aria-busy="true" className="space-y-2">
                <Skeleton width={130} height={14} />
                <Skeleton height={52} borderRadius={10} />
            </div>
        );
    }

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                    <Truck size={14} aria-hidden="true" className="text-sky-700" />
                    Released permits
                </h3>
                <span className="text-[11px] font-semibold tabular-nums text-stone-500">
                    {permits.length} {permits.length === 1 ? 'permit' : 'permits'}
                </span>
            </div>

            {permits.length === 0 ? (
                <p className="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs text-stone-600">
                    No released permits recorded for {periodLabel || 'this period'}.
                </p>
            ) : (
                <ul className="max-h-56 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white">
                    {permits.map((permit) => {
                        const formattedDate = permit.transport_date ? formatDate(permit.transport_date, { fallback: null }) : null;
                        return (
                            <li key={permit.id}>
                                <Link
                                    to={`/agri/application/detail/${permit.id}`}
                                    className="group flex items-start justify-between gap-2 px-3 py-2.5 transition-colors hover:bg-sky-50/70 focus-visible:outline-2 focus-visible:outline-green-700"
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
                                    <span className="shrink-0 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold tabular-nums text-sky-800">
                                        {Number(permit.pigs || 0).toLocaleString()} pigs
                                    </span>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

function BarangayDirectorySection({ directory, isLoading, isError, periodLabel }) {
    const [activeTab, setActiveTab] = useState('surveyed');
    const [searchQuery, setSearchQuery] = useState('');

    if (isLoading) {
        return (
            <div aria-busy="true" className="space-y-3">
                <Skeleton width={140} height={14} />
                <Skeleton height={52} borderRadius={10} />
                <Skeleton width={150} height={14} />
                <Skeleton height={84} borderRadius={10} />
            </div>
        );
    }

    if (isError) {
        return (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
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
        <div className="space-y-4">
            {/* Barangay Staff */}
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
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                    <Users size={14} aria-hidden="true" className="text-green-700" />
                    Farmers &amp; hog raisers
                </h3>

                <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1" role="tablist" aria-label="Farmer list view">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'surveyed'}
                        onClick={() => { setActiveTab('surveyed'); setSearchQuery(''); }}
                        className={`min-h-8 rounded-md px-2 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            activeTab === 'surveyed'
                                ? 'bg-white text-green-700 shadow-2xs'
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
                                ? 'bg-white text-green-700 shadow-2xs'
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
                                            {raiser.survey_date && <span>· {formatDate(raiser.survey_date)}</span>}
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

/** Ranked list with proportional horizontal bars for instant visual scanning. */
function RankedBarsList({ title, items = [], onSelect }) {
    if (!items.length) return null;
    const maxVal = Math.max(...items.map(item => Math.abs(item.barValue || 0)), 1);

    return (
        <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">{title}</h3>
            <ol className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white overflow-hidden">
                {items.map((item) => {
                    const pct = Math.max(4, Math.min(100, Math.round((Math.abs(item.barValue || 0) / maxVal) * 100)));
                    return (
                        <li key={item.name}>
                            <button
                                type="button"
                                onClick={() => onSelect(item.name)}
                                className="group w-full px-3 py-2.5 text-left transition-colors hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-green-700"
                            >
                                <div className="flex items-baseline justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-[11px] font-bold tabular-nums text-stone-400 w-3.5 shrink-0">
                                            {item.rank}
                                        </span>
                                        <span className="truncate text-xs font-semibold text-stone-800 group-hover:text-green-800">
                                            {item.name}
                                        </span>
                                    </div>
                                    <span className={`shrink-0 text-xs font-bold tabular-nums ${item.valueClass || 'text-stone-900'}`}>
                                        {item.valueText}
                                    </span>
                                </div>
                                {item.subText && (
                                    <p className="mt-0.5 pl-5.5 text-[10px] tabular-nums text-stone-500">
                                        {item.subText}
                                    </p>
                                )}
                                <div aria-hidden="true" className="mt-1.5 ml-5.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                                    <div
                                        className={`h-full rounded-full transition-all duration-300 ${item.barClass || 'bg-green-700'}`}
                                        style={{ width: `${pct}%` }}
                                    />
                                </div>
                            </button>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

/** Plain-English Shipped vs. Surveyed card with a visual capacity progress bar. */
function ShippedVsSurveyedCard({
    selectedBarangay,
    surveyed,
    shipped,
    pct,
    statusKey,
    flaggedCount = 0,
    onOpenAlerts,
}) {
    const badge = STATUS_BADGE[statusKey] || STATUS_BADGE.no_outflows;
    const isAlert = statusKey === 'exceeds_stock' || statusKey === 'unreported_outflow';
    const barWidth = surveyed > 0
        ? Math.min(100, Math.round((shipped / surveyed) * 100))
        : shipped > 0 ? 100 : 0;

    return (
        <div className={`space-y-2.5 rounded-xl border p-3.5 ${isAlert ? 'border-amber-200 bg-amber-50/40' : 'border-stone-200 bg-stone-50/60'}`}>
            <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-600">
                    {isAlert
                        ? <AlertTriangle size={13} aria-hidden="true" className="text-amber-700" />
                        : <CheckCircle2 size={13} aria-hidden="true" className="text-green-700" />}
                    Shipped vs. Surveyed
                </h3>
                <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                    {selectedBarangay || flaggedCount === 0
                        ? badge.shortLabel
                        : `${flaggedCount} to review`}
                </span>
            </div>

            {/* Visual Progress Bar */}
            <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                    <span className="font-bold text-stone-900">
                        {Number(shipped).toLocaleString()}{' '}
                        <span className="font-normal text-stone-500">
                            of {Number(surveyed).toLocaleString()} pigs shipped
                        </span>
                    </span>
                    <span className="font-black text-stone-700">
                        {pct != null ? `${pct.toFixed(1)}%` : '—'}
                    </span>
                </div>
                <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-stone-200/80">
                    <div
                        className={`h-full rounded-full transition-all duration-300 ${badge.bar}`}
                        style={{ width: `${barWidth}%` }}
                    />
                </div>
            </div>

            {/* Contextual plain-English explanation */}
            {selectedBarangay ? (
                statusKey === 'exceeds_stock' ? (
                    <p className="text-[11px] leading-relaxed text-red-700">
                        More pigs were shipped ({shipped.toLocaleString()}) than recorded in the survey ({surveyed.toLocaleString()}). Check if the barangay survey needs an update.
                    </p>
                ) : statusKey === 'unreported_outflow' ? (
                    <p className="text-[11px] leading-relaxed text-amber-800">
                        {shipped.toLocaleString()} pigs were shipped on released permits, but no hog survey is on file for this period.
                    </p>
                ) : statusKey === 'high_drawdown' ? (
                    <p className="text-[11px] leading-relaxed text-amber-800">
                        Over half ({pct?.toFixed(1)}%) of surveyed pigs have been shipped out in this period.
                    </p>
                ) : null
            ) : flaggedCount > 0 && onOpenAlerts ? (
                <button
                    type="button"
                    onClick={onOpenAlerts}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 hover:text-amber-950 hover:underline focus-visible:outline-2 focus-visible:outline-green-700"
                >
                    Review {flaggedCount} flagged {flaggedCount === 1 ? 'barangay' : 'barangays'}
                    <ArrowUpRight size={12} aria-hidden="true" />
                </button>
            ) : null}
        </div>
    );
}

const CensusStatusPanel = ({
    filters, totalPigs, municipalDensity = null, observedAreaKm2 = 0,
    operationalTakeaway, comparisonStats,
    survey = [], transportVolume = [], isMapDataUpdating = false,
    surveyLoading = false, surveyPlaceholder = false, surveyError = false,
    comparisonLoading = false, comparisonPlaceholder = false, comparisonError = false,
    transportLoading = false, transportError = false,
    comparisonData = null, topHotspots = [], topDensityHotspots = [], topOutflows = [], topShifts = [], unreportedBarangays = [],
    matchingBarangays = [], filteredTotals = null, reconciliation = null,
    directory = null, directoryLoading = false, directoryError = false,
}) => {
    const {
        isCompareMode,
        selectedYear,
        selectedQuarter,
        baselineYear,
        selectedBarangay,
        setSelectedBarangay,
        activeMapLayer,
        isTierFiltered,
        resetTierFilters,
    } = filters;

    // Reset tab automatically whenever switching between municipal view and a specific barangay
    const [tabState, setTabState] = useState({ scope: '__municipal__', tab: 'overview' });
    const currentScope = selectedBarangay || '__municipal__';
    const activePanelTab = tabState.scope === currentScope ? tabState.tab : 'overview';
    const setActivePanelTab = (tab) => setTabState({ scope: currentScope, tab });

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

    const selectedCompRow = selectedBarangay && comparisonData?.barangays
        ? comparisonData.barangays.find(row => row.barangay?.toLowerCase() === selectedBarangay.toLowerCase())
        : null;
    const selectedLayerComp = selectedCompRow?.[activeMapLayer] || null;

    const outflows = selectedBarangay
        ? transportRecord?.total_transported
        : transportVolume.length
            ? transportVolume.reduce((sum, row) => sum + Number(row.total_transported || 0), 0)
            : null;
    const censusDate = periodRecord?.census_date
        ? formatDate(periodRecord.census_date, { fallback: null })
        : null;
    const periodDisplay = formatPeriodLabel(periodRecord?.quarter ?? selectedQuarter, periodRecord?.year || selectedYear);
    const compareUnit = activeMapLayer === 'spatial_density'
        ? 'pigs/km²'
        : activeMapLayer === 'transport'
            ? 'pigs shipped'
            : 'pigs';
    const compareCardTitle = getLayerLabel(activeMapLayer, true);
    const activeTierList = getActiveTiers(activeMapLayer, isCompareMode);

    const flaggedBarangays = reconciliation?.flaggedBarangays || [];
    const alertsCount = flaggedBarangays.length;

    const selectAndFocus = (name) => {
        setSelectedBarangay(name);
        headingRef.current?.focus();
    };

    // Build proportional ranking items for the active view
    const rankedListConfig = (() => {
        if (isCompareMode) {
            const title = activeMapLayer === 'spatial_density'
                ? 'Biggest density shifts'
                : activeMapLayer === 'transport'
                    ? 'Biggest shipment shifts'
                    : 'Biggest population shifts';
            const suffix = activeMapLayer === 'spatial_density' ? '/km²' : '';
            return {
                title,
                items: topShifts.map(spot => ({
                    rank: spot.rank,
                    name: spot.name,
                    barValue: spot.diff,
                    valueText: `${spot.diff > 0 ? '+' : '−'}${Math.abs(spot.diff).toLocaleString()}${suffix}`,
                    subText: `${Number(spot.baseline).toLocaleString()} → ${Number(spot.target).toLocaleString()}${suffix}`,
                    valueClass: spot.diff > 0 ? 'text-green-700' : 'text-red-700',
                    barClass: spot.diff > 0 ? 'bg-green-600' : 'bg-rose-500',
                })),
            };
        }
        if (activeMapLayer === 'spatial_density') {
            return {
                title: 'Highest density barangays',
                items: topDensityHotspots.map(spot => ({
                    rank: spot.rank,
                    name: spot.name,
                    barValue: spot.pigsPerKm2,
                    valueText: `${spot.pigsPerKm2.toLocaleString()}/km²`,
                    subText: `${spot.totalPigs.toLocaleString()} pigs · ${spot.areaKm2?.toFixed(2)} km²`,
                    valueClass: 'text-stone-900',
                    barClass: 'bg-green-700',
                })),
            };
        }
        if (activeMapLayer === 'transport') {
            return {
                title: 'Most pigs shipped',
                items: topOutflows.map(spot => ({
                    rank: spot.rank,
                    name: spot.name,
                    barValue: spot.totalTransported,
                    valueText: `${spot.totalTransported.toLocaleString()} pigs`,
                    valueClass: 'text-sky-800',
                    barClass: 'bg-sky-600',
                })),
            };
        }
        return {
            title: 'Largest pig populations',
            items: topHotspots.map(spot => ({
                rank: spot.rank,
                name: spot.name,
                barValue: spot.totalPigs,
                valueText: `${spot.totalPigs.toLocaleString()} pigs`,
                valueClass: 'text-stone-900',
                barClass: 'bg-green-700',
            })),
        };
    })();

    // Shipped vs. Surveyed metrics
    const reconSummary = (() => {
        if (!reconciliation || transportLoading || transportError) return null;
        const target = selectedBarangay ? reconciliation.selected : null;
        const surveyed = selectedBarangay ? (target?.totalPigs ?? 0) : reconciliation.totalSurveyed;
        const shipped = selectedBarangay ? (target?.transportedPigs ?? 0) : reconciliation.totalOutflows;
        const pct = selectedBarangay ? target?.outflowRate : reconciliation.municipalOutflowPct;
        const statusKey = selectedBarangay
            ? (target?.reconciliationStatus || 'no_outflows')
            : (flaggedBarangays.some(f => f.reconciliationStatus === 'exceeds_stock')
                ? 'exceeds_stock'
                : flaggedBarangays.some(f => f.reconciliationStatus === 'unreported_outflow')
                    ? 'unreported_outflow'
                    : flaggedBarangays.length > 0
                        ? 'high_drawdown'
                        : shipped > 0 ? 'aligned' : 'no_outflows');
        return { surveyed, shipped, pct, statusKey };
    })();

    const coveragePct = coverage?.total_barangays > 0
        ? Math.round((coverage.observed_barangays / coverage.total_barangays) * 100)
        : 0;

    // Render Active Layer Hero Card (always the #1 visual anchor at the top of Overview)
    const renderHeroCard = () => {
        if (censusUpdating) {
            return (
                <div aria-hidden="true" className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
                    <Skeleton width={110} height={12} />
                    <Skeleton width={150} height={32} />
                    <Skeleton width="80%" height={12} />
                </div>
            );
        }

        if (surveyError && activeMapLayer !== 'transport') {
            return (
                <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 leading-relaxed">
                    <p className="font-semibold text-stone-800">Survey data could not be loaded</p>
                    <p className="mt-1 text-stone-600">Refresh the page to try again.</p>
                </div>
            );
        }

        // 1. Compare Mode Hero (works for ALL 3 layers, both municipal and barangay)
        if (isCompareMode) {
            if (comparisonError) {
                return (
                    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700">
                        Year comparison could not be loaded. Refresh to try again.
                    </div>
                );
            }

            if (selectedBarangay) {
                const hasComp = Boolean(selectedLayerComp?.has_comparison && selectedLayerComp.diff !== null);
                const diff = hasComp ? selectedLayerComp.diff : null;
                return (
                    <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                {compareCardTitle}
                            </p>
                            <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-bold text-stone-600">
                                {baselineYear} → {selectedYear}
                            </span>
                        </div>
                        {!hasComp ? (
                            <p className="text-xs leading-relaxed text-stone-600">
                                No survey records in both {baselineYear} and {selectedYear} for this barangay.
                            </p>
                        ) : (
                            <>
                                <div className="flex items-baseline gap-2">
                                    <p className={`text-3xl font-black tracking-tight tabular-nums ${diff > 0 ? 'text-green-700' : diff < 0 ? 'text-red-700' : 'text-stone-900'}`}>
                                        {diff > 0 ? '+' : diff < 0 ? '−' : ''}{Math.abs(diff).toLocaleString()}
                                    </p>
                                    <span className="text-xs font-semibold text-stone-500">{compareUnit}</span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-2">
                                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">{baselineYear}</p>
                                        <p className="mt-0.5 text-sm font-black tabular-nums text-stone-800">
                                            {Number(selectedLayerComp.baseline).toLocaleString()}
                                        </p>
                                    </div>
                                    <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-2">
                                        <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">{selectedYear}</p>
                                        <p className="mt-0.5 text-sm font-black tabular-nums text-stone-800">
                                            {Number(selectedLayerComp.target).toLocaleString()}
                                        </p>
                                    </div>
                                </div>
                                {selectedLayerComp.pct_change != null && (
                                    <p className="text-xs font-semibold text-stone-600">
                                        {selectedLayerComp.pct_change > 0 ? '+' : ''}{selectedLayerComp.pct_change}% vs. {baselineYear}
                                    </p>
                                )}
                            </>
                        )}
                    </div>
                );
            }

            // Municipal Compare Hero
            if (!comparisonStats) {
                return (
                    <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs text-stone-600">
                        No matching records available for {baselineYear} and {selectedYear}.
                    </div>
                );
            }

            const diff = comparisonStats.netDiff;
            return (
                <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                            {compareCardTitle}
                        </p>
                        <span className="rounded-md border border-green-700/20 bg-green-50 px-2 py-0.5 text-[10px] font-bold text-green-800">
                            {baselineYear} → {selectedYear}
                        </span>
                    </div>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <p className={`text-3xl font-black tracking-tight tabular-nums ${diff > 0 ? 'text-green-700' : diff < 0 ? 'text-red-700' : 'text-stone-900'}`}>
                            {diff > 0 ? '+' : diff < 0 ? '−' : ''}{Math.abs(diff).toLocaleString()}
                        </p>
                        <span className="text-xs font-semibold text-stone-500">{compareUnit}</span>
                        {comparisonStats.netPct != null && diff !== 0 && (
                            <span className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${diff > 0 ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>
                                {diff > 0 ? <TrendingUp size={11} aria-hidden="true" /> : <TrendingDown size={11} aria-hidden="true" />}
                                {comparisonStats.netPct > 0 ? '+' : ''}{comparisonStats.netPct}%
                            </span>
                        )}
                    </div>
                    <dl className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-2">
                            <dt className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">{baselineYear}</dt>
                            <dd className="mt-0.5 text-sm font-black tabular-nums text-stone-800">
                                {comparisonStats.baseValue != null ? Number(comparisonStats.baseValue).toLocaleString() : '—'}
                            </dd>
                        </div>
                        <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-2">
                            <dt className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">{selectedYear}</dt>
                            <dd className="mt-0.5 text-sm font-black tabular-nums text-stone-800">
                                {comparisonStats.targetValue != null ? Number(comparisonStats.targetValue).toLocaleString() : '—'}
                            </dd>
                        </div>
                    </dl>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                        <span className="rounded-md border border-green-200 bg-green-50 px-2 py-0.5 text-green-700">
                            {comparisonStats.increased} up
                        </span>
                        <span className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-red-700">
                            {comparisonStats.decreased} down
                        </span>
                        <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 text-stone-600">
                            {comparisonStats.stable} same
                        </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-stone-500">
                        {activeMapLayer === 'transport'
                            ? `Full-year released permits across all ${comparisonStats.comparableBarangays} barangays.`
                            : `Based on ${comparisonStats.comparableBarangays} barangays with surveys in both years.`}
                    </p>
                </div>
            );
        }

        // 2. Normal Mode — Permit Outflows Hero
        if (activeMapLayer === 'transport') {
            return (
                <div className="space-y-2.5 rounded-xl border border-sky-200/80 bg-sky-50/50 p-4">
                    <div className="flex items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-800">
                            <Truck size={13} aria-hidden="true" />
                            Pigs shipped
                        </p>
                        <span className="text-[11px] font-semibold text-sky-800/80">
                            {formatPeriodLabel(selectedQuarter, selectedYear)}
                        </span>
                    </div>
                    {transportLoading ? (
                        <p role="status" className="text-xs text-stone-600">Loading shipment totals…</p>
                    ) : transportError ? (
                        <p role="alert" className="text-xs text-red-700">Could not load shipment figures. Refresh to try again.</p>
                    ) : outflows != null ? (
                        <>
                            <p className="text-3xl font-black tracking-tight tabular-nums text-stone-900">
                                {Number(outflows).toLocaleString()}
                                <span className="ml-1.5 text-xs font-semibold text-stone-500">pigs</span>
                            </p>
                            <p className="text-xs text-stone-600">
                                From released transport permits {selectedBarangay ? `originating in ${selectedBarangay}` : 'across Sariaya'}.
                            </p>
                        </>
                    ) : (
                        <p className="text-xs text-stone-600">No shipment figures available.</p>
                    )}
                </div>
            );
        }

        // 3. Normal Mode — Population or True Density Hero
        if (!hasObservations) {
            return (
                <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50/70 p-4 leading-relaxed">
                    <p className="font-bold text-stone-800">No survey records for this period</p>
                    <p className="text-stone-600">Try another year or period. No record does not mean zero pigs.</p>
                </div>
            );
        }

        const isSpatial = activeMapLayer === 'spatial_density';
        const tierBadge = selectedBarangay
            ? (isSpatial
                ? (selectedRecord.spatial_density_level === 'None' ? 'Zero' : (selectedRecord.spatial_density_level || 'No data'))
                : (selectedRecord.density_level === 'None' ? 'Zero' : selectedRecord.density_level))
            : null;

        return (
            <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
                <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                        {isSpatial ? 'Average pig density' : 'Total surveyed pigs'}
                    </p>
                    {tierBadge && (
                        <span className="rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-bold text-stone-700">
                            {tierBadge}
                        </span>
                    )}
                </div>

                {isSpatial ? (
                    <p className="text-3xl font-black tracking-tight tabular-nums text-stone-900">
                        {selectedBarangay
                            ? (selectedRecord?.pigs_per_km2 != null ? Number(selectedRecord.pigs_per_km2).toLocaleString() : '—')
                            : (municipalDensity != null ? municipalDensity.toLocaleString() : '—')}
                        <span className="ml-1.5 text-xs font-semibold text-stone-500">pigs/km²</span>
                    </p>
                ) : (
                    <p className="text-3xl font-black tracking-tight tabular-nums text-stone-900">
                        {pigs.toLocaleString()}
                        <span className="ml-1.5 text-xs font-semibold text-stone-500">pigs</span>
                    </p>
                )}

                {selectedBarangay ? (
                    <div className="space-y-2">
                        <p className="text-xs text-stone-600">
                            {isSpatial
                                ? `${pigs.toLocaleString()} surveyed pigs`
                                : (share !== null ? `${share}% of town total` : '')}
                            {' · '}
                            {selectedRecord.raiser_count.toLocaleString()} {selectedRecord.raiser_count === 1 ? 'raiser' : 'raisers'}
                        </p>
                        {selectedRecord?.area_km2 != null && (
                            <div className="grid grid-cols-2 gap-2">
                                <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                                    <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">Land area</p>
                                    <p className="mt-0.5 text-xs font-black tabular-nums text-stone-800">
                                        {Number(selectedRecord.area_km2).toFixed(2)} km²
                                    </p>
                                </div>
                                <div className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5">
                                    <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                                        {isSpatial ? 'Share of town' : 'Density'}
                                    </p>
                                    <p className="mt-0.5 text-xs font-black tabular-nums text-stone-800">
                                        {isSpatial
                                            ? (share !== null ? `${share}%` : '—')
                                            : (selectedRecord.pigs_per_km2 != null ? `${Number(selectedRecord.pigs_per_km2).toLocaleString()}/km²` : '—')}
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="space-y-1.5">
                        {isSpatial && (
                            <p className="text-xs text-stone-600">
                                {pigs.toLocaleString()} pigs across {observedAreaKm2.toFixed(1)} km² of reported land
                            </p>
                        )}
                        {coverage && (
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-semibold text-stone-600 tabular-nums">
                                    <span>Survey coverage</span>
                                    <span>{coverage.observed_barangays} of {coverage.total_barangays} barangays ({coveragePct}%)</span>
                                </div>
                                <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                                    <div className="h-full rounded-full bg-green-700" style={{ width: `${coveragePct}%` }} />
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        );
    };

    const permitCount = directory?.released_permits?.length || 0;
    const peopleCount = (directory?.barangay_staff?.length || 0) + (directory?.surveyed_raisers?.length || 0);

    return (
        <section
            aria-label={selectedBarangay ? `${selectedBarangay} census` : 'Sariaya census'}
            className="min-w-0 bg-white p-4 font-sans text-xs text-stone-800"
        >
            {selectedBarangay && (
                <button
                    type="button"
                    onClick={() => selectAndFocus(null)}
                    className="mb-3 flex min-h-9 w-full items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/70 px-2.5 py-1.5 text-left text-xs font-semibold text-stone-700 transition-colors hover:border-green-700/30 hover:bg-green-50 hover:text-green-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
                >
                    <ArrowLeft size={14} aria-hidden="true" className="shrink-0" />
                    Back to Sariaya overview
                </button>
            )}

            {/* Clean Header */}
            <header className="space-y-0.5 pb-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-green-700">
                    {selectedBarangay ? 'Barangay details' : 'Municipal summary'}
                </p>
                <h2
                    ref={headingRef}
                    tabIndex={-1}
                    className="rounded-md text-lg font-black leading-snug tracking-tight text-stone-900 wrap-break-word focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700"
                >
                    {selectedBarangay || 'Sariaya overview'}
                </h2>
                <p className="text-xs text-stone-500">
                    {isCompareMode
                        ? `Full Year ${baselineYear} vs. ${selectedYear}`
                        : censusReady && periodRecord?.quarter
                            ? `${periodDisplay}${periodRecord.quarter !== 'all' && censusDate ? ` · As of ${censusDate}` : ''}`
                            : `Year ${selectedYear}`}
                </p>
            </header>

            {/* Compact Panel Tabs */}
            {selectedBarangay ? (
                <div className="mb-3.5 grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1" role="tablist" aria-label="Barangay sections">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activePanelTab === 'overview'}
                        onClick={() => setActivePanelTab('overview')}
                        className={`min-h-8 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            activePanelTab === 'overview'
                                ? 'bg-white text-stone-900 shadow-2xs'
                                : 'text-stone-600 hover:text-stone-900'
                        }`}
                    >
                        Overview
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activePanelTab === 'people'}
                        onClick={() => setActivePanelTab('people')}
                        className={`min-h-8 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            activePanelTab === 'people'
                                ? 'bg-white text-stone-900 shadow-2xs'
                                : 'text-stone-600 hover:text-stone-900'
                        }`}
                    >
                        People &amp; Permits{(peopleCount + permitCount) > 0 ? ` (${permitCount})` : ''}
                    </button>
                </div>
            ) : (alertsCount > 0 || unreportedBarangays.length > 0) ? (
                <div className="mb-3.5 grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1" role="tablist" aria-label="Municipal sections">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activePanelTab === 'overview'}
                        onClick={() => setActivePanelTab('overview')}
                        className={`min-h-8 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            activePanelTab === 'overview'
                                ? 'bg-white text-stone-900 shadow-2xs'
                                : 'text-stone-600 hover:text-stone-900'
                        }`}
                    >
                        Overview
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activePanelTab === 'alerts'}
                        onClick={() => setActivePanelTab('alerts')}
                        className={`min-h-8 inline-flex items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            activePanelTab === 'alerts'
                                ? 'bg-white text-stone-900 shadow-2xs'
                                : 'text-stone-600 hover:text-stone-900'
                        }`}
                    >
                        <span>Alerts</span>
                        {alertsCount > 0 && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-black tabular-nums text-amber-800">
                                {alertsCount}
                            </span>
                        )}
                    </button>
                </div>
            ) : (
                <div className="mb-3.5 border-b border-stone-100" />
            )}

            {/* TAB: PEOPLE & PERMITS (Barangay view only) */}
            {selectedBarangay && activePanelTab === 'people' ? (
                <div className="space-y-5">
                    <ReleasedPermitsList
                        permits={directory?.released_permits}
                        isLoading={directoryLoading}
                        periodLabel={formatPeriodLabel(selectedQuarter, selectedYear)}
                    />
                    <div className="border-t border-stone-200 pt-4">
                        <BarangayDirectorySection
                            key={`${selectedBarangay}-${selectedYear}-${selectedQuarter}`}
                            directory={directory}
                            isLoading={directoryLoading}
                            isError={directoryError}
                            periodLabel={formatPeriodLabel(selectedQuarter, selectedYear)}
                        />
                    </div>
                </div>
            ) : !selectedBarangay && activePanelTab === 'alerts' ? (
                /* TAB: ALERTS (Municipal view only) */
                <div className="space-y-4">
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                                Shipment discrepancies ({flaggedBarangays.length})
                            </h3>
                        </div>
                        {flaggedBarangays.length === 0 ? (
                            <p className="rounded-xl border border-green-200 bg-green-50/50 p-3 text-xs text-green-800">
                                All barangay shipments are within surveyed pig counts.
                            </p>
                        ) : (
                            <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white overflow-hidden">
                                {flaggedBarangays.map(item => {
                                    const itemBadge = STATUS_BADGE[item.reconciliationStatus] || STATUS_BADGE.high_drawdown;
                                    return (
                                        <li key={item.name}>
                                            <button
                                                type="button"
                                                onClick={() => selectAndFocus(item.name)}
                                                className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-amber-50/60 focus-visible:outline-2 focus-visible:outline-green-700"
                                            >
                                                <div className="min-w-0">
                                                    <p className="truncate text-xs font-semibold text-stone-800">{item.name}</p>
                                                    <p className="text-[11px] tabular-nums text-stone-500">
                                                        {item.transportedPigs.toLocaleString()} shipped · {item.hasObservations ? `${item.totalPigs.toLocaleString()} surveyed` : 'no survey'}
                                                    </p>
                                                </div>
                                                <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${itemBadge.cls}`}>
                                                    {itemBadge.shortLabel}
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>

                    {unreportedBarangays.length > 0 && (
                        <div className="space-y-2 border-t border-stone-200 pt-4">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                                No survey yet ({unreportedBarangays.length})
                            </h3>
                            <p className="text-[11px] leading-relaxed text-stone-500">
                                These barangays have no hog survey submitted for {periodDisplay}.
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                                {unreportedBarangays.map(name => (
                                    <button
                                        key={name}
                                        type="button"
                                        onClick={() => selectAndFocus(name)}
                                        className="rounded-md border border-stone-200 bg-stone-50 px-2 py-1 text-[11px] font-medium text-stone-700 transition-colors hover:border-green-700/30 hover:bg-green-50 hover:text-green-800"
                                    >
                                        {name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                /* TAB: OVERVIEW (Default for both Municipal & Barangay views) */
                <div aria-busy={censusUpdating} className="space-y-4">
                    <p role="status" className={censusUpdating ? 'text-xs text-stone-600' : 'sr-only'}>
                        {censusUpdating ? (surveyLoading ? 'Loading census…' : 'Updating census…') : ''}
                    </p>

                    {/* 1. Active Layer Hero Card (Always first) */}
                    {renderHeroCard()}

                    {/* Compact in-progress pill */}
                    {censusReady && periodRecord?.period_status === 'in_progress' && !isCompareMode && (
                        <div role="status" className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900">
                            <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-sky-700" />
                            <span>
                                {periodRecord.quarter === 'all'
                                    ? `${periodRecord.year} annual survey is still open.`
                                    : `${PERIOD_LABELS[periodRecord.quarter]} survey is still open.`} Numbers update as barangays report.
                            </span>
                        </div>
                    )}

                    {/* 2. Filtered Tiers Subset (only when user actively filters tiers) */}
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
                                <p className="text-xs text-stone-600">No barangays match the selected tiers.</p>
                            ) : (
                                <>
                                    <div className="rounded-lg border border-stone-200 bg-white px-3 py-2">
                                        <p className="text-[11px] font-medium text-stone-500">
                                            {isCompareMode
                                                ? `Filtered ${compareCardTitle.toLowerCase()}`
                                                : activeMapLayer === 'transport'
                                                    ? 'Filtered pigs shipped'
                                                    : activeMapLayer === 'spatial_density'
                                                        ? 'Filtered average density'
                                                        : 'Filtered pigs'}
                                        </p>
                                        <p className="mt-0.5 text-lg font-black tracking-tight tabular-nums text-stone-900">
                                            {isCompareMode
                                                ? `${filteredTotals?.netDiff > 0 ? '+' : filteredTotals?.netDiff < 0 ? '−' : ''}${Math.abs(Number(filteredTotals?.netDiff || 0)).toLocaleString()} ${compareUnit}`
                                                : activeMapLayer === 'transport'
                                                    ? `${Number(filteredTotals?.totalTransported || 0).toLocaleString()} pigs`
                                                    : activeMapLayer === 'spatial_density'
                                                        ? (filteredTotals?.avgDensity != null
                                                            ? `${filteredTotals.avgDensity.toLocaleString()} pigs/km²`
                                                            : 'No data')
                                                        : `${Number(filteredTotals?.totalPigs || 0).toLocaleString()} pigs`}
                                        </p>
                                    </div>

                                    <ol className="max-h-48 divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1">
                                        {matchingBarangays.map(item => {
                                            const tierMeta = activeTierList.find(t => t.key === item.tierKey);
                                            const valueLabel = isCompareMode
                                                ? (item.diff === null
                                                    ? 'No data'
                                                    : `${item.diff > 0 ? '+' : item.diff < 0 ? '−' : ''}${Math.abs(item.diff).toLocaleString()}${activeMapLayer === 'spatial_density' ? '/km²' : ''}`)
                                                : activeMapLayer === 'transport'
                                                    ? `${item.transportedPigs.toLocaleString()}`
                                                    : activeMapLayer === 'spatial_density'
                                                        ? (item.pigsPerKm2 != null ? `${item.pigsPerKm2.toLocaleString()}/km²` : 'No data')
                                                        : (item.hasObservations ? item.totalPigs.toLocaleString() : 'No data');
                                            return (
                                                <li key={item.name}>
                                                    <button
                                                        type="button"
                                                        onClick={() => selectAndFocus(item.name)}
                                                        className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-green-50"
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

                    {/* 3. Shipped vs. Surveyed Visual Bar Card */}
                    {censusReady && reconSummary && (
                        <ShippedVsSurveyedCard
                            selectedBarangay={selectedBarangay}
                            surveyed={reconSummary.surveyed}
                            shipped={reconSummary.shipped}
                            pct={reconSummary.pct}
                            statusKey={reconSummary.statusKey}
                            flaggedCount={alertsCount}
                            onOpenAlerts={() => setActivePanelTab('alerts')}
                        />
                    )}

                    {/* 4a. Barangay Herd Breakdown */}
                    {censusReady && selectedBarangay && hasObservations && (
                        <div className="space-y-3">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">Herd breakdown</h3>
                            {HERD_GROUPS.map(group => {
                                const groupTotal = group.stages.reduce((sum, s) => sum + Number(selectedRecord.breakdown?.[s.key] ?? 0), 0);
                                const groupPct = pigs > 0 ? Math.round(groupTotal / pigs * 100) : null;
                                return (
                                    <div key={group.title} className="space-y-2 rounded-xl border border-stone-200 bg-white p-3">
                                        <div className="flex items-baseline justify-between gap-2 border-b border-stone-100 pb-1.5">
                                            <h4 className="text-xs font-bold text-stone-800">{group.title}</h4>
                                            <span className="text-[11px] font-bold tabular-nums text-stone-600">
                                                {groupTotal.toLocaleString()}{groupPct !== null ? ` (${groupPct}%)` : ''}
                                            </span>
                                        </div>
                                        <dl className="space-y-2">
                                            {group.stages.map(stage => {
                                                const count = Number(selectedRecord.breakdown?.[stage.key] ?? 0);
                                                const percentage = pigs > 0 ? Math.round(count / pigs * 100) : null;
                                                return (
                                                    <div key={stage.key} className="space-y-1">
                                                        <div className="flex items-baseline justify-between gap-2">
                                                            <dt className="text-xs text-stone-600">{stage.label}</dt>
                                                            <dd className="text-xs font-semibold tabular-nums text-stone-900">
                                                                {count.toLocaleString()}
                                                                {percentage !== null && <span className="ml-1.5 font-normal text-stone-400">{percentage}%</span>}
                                                            </dd>
                                                        </div>
                                                        <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-stone-100">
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

                    {/* 4b. Municipal Top 5 / Biggest Shifts with Visual Proportional Bars */}
                    {censusReady && !selectedBarangay && rankedListConfig.items.length > 0 && (
                        <RankedBarsList
                            title={rankedListConfig.title}
                            items={rankedListConfig.items}
                            onSelect={selectAndFocus}
                        />
                    )}

                    {/* 5. Single Concise Action Note */}
                    {censusReady && operationalTakeaway?.action && (
                        <div className="rounded-xl border border-green-700/20 bg-green-50/50 px-3 py-2.5 text-xs leading-relaxed text-stone-700">
                            <span className="font-bold text-green-800">Tip: </span>
                            {operationalTakeaway.action}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
};

export default CensusStatusPanel;
