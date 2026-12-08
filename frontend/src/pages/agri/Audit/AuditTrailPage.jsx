import Skeleton from 'react-loading-skeleton';
import LoadingLayout from '../../../components/ui/LoadingLayout';
import React, { useState } from 'react';
import { useGetAuditTrail, useGetAuditTrailStats } from '../../../hooks/useAudit';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { 
    History, 
    Clock, 
    User, 
    CheckCircle2, 
    FileText, 
    AlertTriangle, 
    SlidersHorizontal, 
    MapPin, 
    Shield, 
    RefreshCw, 
    Calendar,
    ChevronRight,
    Activity,
    Users,
    Layers
} from 'lucide-react';
import Pagination from '../../../components/ui/Pagination';
import AuditDetailModal from '../../../components/ui/AuditDetailModal';
import { KPICard, KPIGrid } from '../../../components/ui/KPICard';
import SearchFilterBar from '../../../components/ui/SearchFilterBar';
import { formatDate, formatRelativeTime } from '../../../lib/utils';
import useAuthStore from '../../../store/authStore';

const CATEGORY_META = {
    releases: {
        id: 'releases',
        label: 'Permits & Releases',
        bg: 'bg-green-50 text-green-800 border-green-200',
        dot: 'bg-green-600',
        icon: CheckCircle2,
    },
    submissions: {
        id: 'submissions',
        label: 'Submissions & Requests',
        bg: 'bg-sky-50 text-sky-800 border-sky-200',
        dot: 'bg-sky-600',
        icon: FileText,
    },
    rejections: {
        id: 'rejections',
        label: 'Rejections & Flags',
        bg: 'bg-red-50 text-red-800 border-red-200',
        dot: 'bg-red-600',
        icon: AlertTriangle,
    },
    overrides: {
        id: 'overrides',
        label: 'Reviews & Overrides',
        bg: 'bg-amber-50 text-amber-800 border-amber-200',
        dot: 'bg-amber-600',
        icon: SlidersHorizontal,
    },
    census: {
        id: 'census',
        label: 'Census & Geospatial',
        bg: 'bg-green-50 text-green-900 border-green-200',
        dot: 'bg-green-700',
        icon: MapPin,
    },
    admin: {
        id: 'admin',
        label: 'User & System Admin',
        bg: 'bg-stone-100 text-stone-800 border-stone-200',
        dot: 'bg-stone-600',
        icon: Shield,
    },
    general: {
        id: 'general',
        label: 'General Event',
        bg: 'bg-stone-50 text-stone-700 border-stone-200',
        dot: 'bg-stone-500',
        icon: Activity,
    },
};

const getCategoryMeta = (category) => CATEGORY_META[category] || CATEGORY_META.general;

/**
 * Highlights alphanumeric references (e.g. LP-2026-X9921)
 */
const formatActivityText = (text = '') => {
    const parts = text.split(/(LP-\d{4}-[A-Z0-9]+)/g);
    return parts.map((part, index) => {
        if (/^LP-\d{4}-[A-Z0-9]+$/.test(part)) {
            return (
                <span 
                    key={index} 
                    className="font-mono font-bold bg-stone-100 text-stone-900 px-1.5 py-0.5 border border-stone-200 text-[11px] rounded-md inline-block mx-0.5"
                >
                    {part}
                </span>
            );
        }
        return part;
    });
};

const formatTime = (dateString) => {
    if (!dateString) return '--:--';
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Manila' });
};



/**
 * Agriculture Audit Trail Activity Hub
 * Redesigned for high-signal visibility, chronological timeline inspection, and interactive filtering.
 */
const AuditTrailPage = () => {
    const { user } = useAuthStore();
    const isBarangay = user?.role === 'Barangay';

    const [limit] = useState(15);
    const [offset, setOffset] = useState(0);
    const [searchQuery, setSearchQuery] = useState('');
    const debouncedSearch = useDebouncedValue(searchQuery.trim(), 300);
    const [selectedCategory, setSelectedCategory] = useState('all');
    const [selectedDateFilter, setSelectedDateFilter] = useState('all');
    const [selectedLog, setSelectedLog] = useState(null);

    const { data: trails, isLoading, isError, isFetching, refetch } = useGetAuditTrail(limit, offset, {
        search: debouncedSearch,
        category: selectedCategory,
        dateRange: selectedDateFilter,
    });
    const { data: statsData, isLoading: isStatsLoading, refetch: refetchStats } = useGetAuditTrailStats();

    const logs = trails?.results || [];
    const totalCount = trails?.count || 0;

    // Top KPI calculations (server-side across entire scoped dataset)
    const stats = {
        total: statsData?.total ?? totalCount,
        today: statsData?.today ?? 0,
        actors: statsData?.actors ?? 0,
        topCategory: statsData?.top_category || 'None',
    };

    const categories = isBarangay
        ? [
            { id: 'all', label: 'All Activities' },
            { id: 'census', label: 'Hog Census' },
            { id: 'overrides', label: 'Updates & Edits' },
            { id: 'rejections', label: 'Rejections & Flags' },
        ]
        : [
            { id: 'all', label: 'All Activities' },
            { id: 'releases', label: 'Permits & Releases' },
            { id: 'submissions', label: 'Submissions' },
            { id: 'overrides', label: 'Manual Overrides' },
            { id: 'rejections', label: 'Rejections & Flags' },
            { id: 'census', label: 'Hog Census' },
            { id: 'admin', label: 'User Admin' },
        ];

    const dateRangeOptions = [
        { value: 'all', label: 'All Dates' },
        { value: 'today', label: 'Today Only' },
        { value: '7days', label: 'Last 7 Days' },
        { value: 'month', label: 'This Month' },
    ];

    const hasActiveFilters = searchQuery !== '' || selectedCategory !== 'all' || selectedDateFilter !== 'all';

    const handleResetFilters = () => {
        setSearchQuery('');
        setSelectedCategory('all');
        setSelectedDateFilter('all');
        setOffset(0);
    };


    return (
        <LoadingLayout loading={isLoading}>
        <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6 min-h-screen font-sans">
            {/* Header Section */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end pb-6 border-b border-stone-200/80 gap-4">
                <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                        {isBarangay ? `Barangay ${user?.barangay_name || 'Portal'}` : 'Municipal Agriculture Office'}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
                        {isBarangay ? 'My Activity Log' : 'System Activity Trail'}
                    </h1>
                    <p className="text-sm text-stone-500 font-normal">
                        {isBarangay
                            ? 'Chronological record of your barangay hog survey submissions and updates.'
                            : 'Chronological record of user submissions, operational verifications, and regulatory actions.'}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() => { refetch(); refetchStats(); }}
                    disabled={isFetching}
                    className="btn-tactile inline-flex items-center gap-2 rounded-lg bg-white hover:bg-stone-50 border border-stone-200 text-stone-700 px-4 py-2.5 text-xs font-semibold shadow-xs transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
                >
                    <RefreshCw size={14} className={isFetching ? 'animate-spin text-green-700' : ''} />
                    <span>{isFetching ? 'Refreshing...' : 'Refresh'}</span>
                </button>
            </div>

            {isError && (
                <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                    <div className="space-y-0.5">
                        <p className="text-xs font-black uppercase tracking-widest text-red-700">Could not load activity log</p>
                        <p className="text-xs text-stone-600">Please check your connection and try again.</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => { refetch(); refetchStats(); }}
                        className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer shrink-0"
                    >
                        Try Again
                    </button>
                </div>
            )}

            {/* Audit Statistics KPI Row */}
            <KPIGrid cols={isBarangay ? 3 : 4}>
                <KPICard
                    title="Total Records"
                    value={stats.total.toLocaleString()}
                    subtitle={isBarangay ? 'Recorded barangay events' : 'Lifetime system traces'}
                    icon={History}
                    tone="neutral"
                    loading={isStatsLoading}
                />
                <KPICard
                    title="Logged Today"
                    value={stats.today.toLocaleString()}
                    subtitle="Current 24h activity"
                    icon={Activity}
                    tone="success"
                    loading={isStatsLoading}
                />
                {!isBarangay && (
                    <KPICard
                        title="Active Actors"
                        value={stats.actors}
                        subtitle="Distinct user origins"
                        icon={Users}
                        tone="info"
                        loading={isStatsLoading}
                    />
                )}
                <KPICard
                    title="Primary Activity"
                    value={stats.topCategory}
                    subtitle="Most frequent category"
                    icon={Layers}
                    tone="warning"
                    valueSize="compact"
                    loading={isStatsLoading}
                />
            </KPIGrid>

            {/* Filter & Search Toolbar */}
            <SearchFilterBar>
                <SearchFilterBar.Row>
                    <SearchFilterBar.Search
                        value={searchQuery}
                        onChange={(val) => {
                            setSearchQuery(val);
                            setOffset(0);
                        }}
                        isLoading={isFetching}
                        ariaLabel="Search activity logs"
                        placeholder={isBarangay ? 'Search by keyword or survey action...' : 'Search by actor name, user ID, or keyword (e.g., LP-2026, approved)...'}
                    />
                    <SearchFilterBar.Controls>
                        <SearchFilterBar.Select
                            icon={Calendar}
                            ariaLabel="Filter by date range"
                            value={selectedDateFilter}
                            onChange={(val) => {
                                setSelectedDateFilter(val);
                                setOffset(0);
                            }}
                            options={dateRangeOptions}
                        />
                        {hasActiveFilters && (
                            <SearchFilterBar.Reset onClick={handleResetFilters} />
                        )}
                    </SearchFilterBar.Controls>
                </SearchFilterBar.Row>

                <SearchFilterBar.Pills
                    items={categories}
                    value={selectedCategory}
                    ariaLabel="Filter by activity category"
                    onChange={(id) => {
                        setSelectedCategory(id);
                        setOffset(0);
                    }}
                />
            </SearchFilterBar>

            {/* Timeline Activity Feed */}
            <div className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden">
                {isLoading ? (
                    <div aria-hidden="true" className="divide-y divide-stone-100">
                        {[0, 1, 2, 3].map(i => (
                            <div key={i} className="p-5 md:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                                <Skeleton width={120} height={36} /><div className="flex-1 w-full"><Skeleton width="60%" /><Skeleton width="80%" /></div><Skeleton width={100} />
                            </div>
                        ))}
                    </div>
                ) : logs.length > 0 ? (
                    <div className="divide-y divide-stone-100">
                        {logs.map((log) => {
                            const cat = getCategoryMeta(log.category);
                            const IconComp = cat.icon;

                            return (
                                <button
                                    key={log.id}
                                    type="button"
                                    onClick={() => setSelectedLog(log)}
                                    className="w-full text-left p-5 md:p-6 hover:bg-stone-50/80 focus-visible:outline-none focus-visible:bg-stone-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-700/40 transition-colors flex flex-col md:flex-row items-start md:items-center justify-between gap-4 cursor-pointer group"
                                >
                                    {/* Left: Time and Node */}
                                    <div className="flex items-start gap-4 flex-1 min-w-0">
                                        {/* Node Icon */}
                                        <div className={`shrink-0 w-10 h-10 flex items-center justify-center border rounded-lg group-hover:scale-105 transition-transform ${cat.bg}`}>
                                            <IconComp size={18} />
                                        </div>

                                        {/* Content Block */}
                                        <div className="space-y-1.5 flex-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 border text-[9px] font-black uppercase tracking-wider rounded-md ${cat.bg}`}>
                                                    <span className={`w-1.5 h-1.5 rounded-full ${cat.dot}`} />
                                                    {cat.label}
                                                </span>
                                                <span className="text-xs font-black text-stone-900 uppercase tracking-tight">
                                                    {log.who_performed_username || log.who_performed_name || 'System User'}
                                                </span>
                                                <span className="text-[10px] text-stone-500 font-mono">
                                                    (ID: {log.who_performed || 'SYS'})
                                                </span>
                                            </div>

                                            {/* Formatted Description with highlighted IDs */}
                                            <p className="text-xs text-stone-700 leading-relaxed font-medium">
                                                {formatActivityText(log.what_performed)}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Right: Timestamp & Action */}
                                    <div className="flex items-center gap-4 shrink-0 self-end md:self-center border-t md:border-t-0 pt-2 md:pt-0 w-full md:w-auto justify-between md:justify-end">
                                        <div className="text-left md:text-right space-y-0.5">
                                            <div className="flex items-center md:justify-end gap-1 text-[11px] font-bold text-stone-800">
                                                <Clock size={11} className="text-stone-500" />
                                                <span>{formatTime(log.when_performed)}</span>
                                            </div>
                                            <p className="text-[10px] text-stone-500 font-medium">
                                                {formatDate(log.when_performed)} - {formatRelativeTime(log.when_performed)}
                                            </p>
                                        </div>

                                        <span
                                            aria-hidden="true"
                                            className="p-1.5 text-stone-500 group-hover:text-stone-800 group-hover:bg-stone-200/60 transition-colors border border-transparent group-hover:border-stone-300 rounded-lg"
                                        >
                                            <ChevronRight size={16} />
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <div className="py-24 px-4 flex flex-col items-center justify-center text-center space-y-3">
                        <div className="w-14 h-14 bg-stone-50 border border-stone-200 flex items-center justify-center text-stone-500 rounded-xl">
                            <History size={28} />
                        </div>
                        <p className="text-xs font-black uppercase tracking-widest text-stone-800">
                            No matching activity records found
                        </p>
                        <p className="text-xs text-stone-500 max-w-sm">
                            {hasActiveFilters 
                                ? "No audit records matched your active filters. Try broadening your search or resetting filters." 
                                : "No activity has been recorded yet."}
                        </p>
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="mt-2 px-4 py-2 bg-stone-900 text-white text-[10px] font-black uppercase tracking-widest hover:bg-stone-800 transition-colors rounded-lg shadow-xs cursor-pointer"
                            >
                                Reset Search Filters
                            </button>
                        )}
                    </div>
                )}

                {/* Pagination Footer */}
                {totalCount > limit && (
                    <div className="border-t border-stone-200 bg-stone-50/50 p-4">
                        <Pagination 
                            count={totalCount} 
                            limit={limit} 
                            offset={offset} 
                            onPageChange={setOffset} 
                        />
                    </div>
                )}
            </div>

            {/* Inspection Modal */}
            <AuditDetailModal
                isOpen={!!selectedLog}
                onClose={() => setSelectedLog(null)}
                log={selectedLog}
                categoryInfo={selectedLog ? getCategoryMeta(selectedLog.category) : null}
            />
        </div>
        </LoadingLayout>
    );
};

export default AuditTrailPage;
