import Skeleton from 'react-loading-skeleton';
import LoadingLayout from '../../../components/ui/LoadingLayout';
import React, { useState, useMemo } from 'react';
import { useGetAuditTrail } from '../../../hooks/useAudit';
import { 
    History, 
    Search, 
    Clock, 
    User, 
    CheckCircle2, 
    FileText, 
    AlertTriangle, 
    SlidersHorizontal, 
    MapPin, 
    Shield, 
    RefreshCw, 
    RotateCcw, 
    Calendar,
    ChevronRight,
    Activity,
    Users,
    Layers
} from 'lucide-react';
import Pagination from '../../../components/ui/Pagination';
import AuditDetailModal from '../../../components/ui/AuditDetailModal';
import { KPICard, KPIGrid } from '../../../components/ui/KPICard';
import { formatDate, formatRelativeTime } from '../../../lib/utils';
import useAuthStore from '../../../store/authStore';

/**
 * Categorizes an activity string into an operational module
 */
const getCategoryInfo = (whatPerformed = '') => {
    const text = whatPerformed.toLowerCase();
    
    if (text.includes('release') || text.includes('approved') || text.includes('issued') || text.includes('confirmed')) {
        return {
            id: 'releases',
            label: 'Permits & Releases',
            bg: 'bg-green-50 text-green-800 border-green-200',
            dot: 'bg-green-600',
            icon: CheckCircle2
        };
    }
    if (text.includes('submit') || text.includes('applied') || text.includes('application') || text.includes('requested')) {
        return {
            id: 'submissions',
            label: 'Submissions & Requests',
            bg: 'bg-sky-50 text-sky-800 border-sky-200',
            dot: 'bg-sky-600',
            icon: FileText
        };
    }
    if (text.includes('reject') || text.includes('flag') || text.includes('denied') || text.includes('cancelled') || text.includes('failed')) {
        return {
            id: 'rejections',
            label: 'Rejections & Flags',
            bg: 'bg-red-50 text-red-800 border-red-200',
            dot: 'bg-red-600',
            icon: AlertTriangle
        };
    }
    if (text.includes('override') || text.includes('manual') || text.includes('ocr') || text.includes('updated') || text.includes('modified')) {
        return {
            id: 'overrides',
            label: 'Reviews & Overrides',
            bg: 'bg-amber-50 text-amber-800 border-amber-200',
            dot: 'bg-amber-600',
            icon: SlidersHorizontal
        };
    }
    if (text.includes('survey') || text.includes('hog') || text.includes('census') || text.includes('barangay') || text.includes('pig')) {
        return {
            id: 'census',
            label: 'Census & Geospatial',
            bg: 'bg-green-50 text-green-900 border-green-200',
            dot: 'bg-green-700',
            icon: MapPin
        };
    }
    if (text.includes('user') || text.includes('account') || text.includes('login') || text.includes('password') || text.includes('role')) {
        return {
            id: 'admin',
            label: 'User & System Admin',
            bg: 'bg-stone-100 text-stone-800 border-stone-200',
            dot: 'bg-stone-600',
            icon: Shield
        };
    }
    
    return {
        id: 'general',
        label: 'General Event',
        bg: 'bg-stone-50 text-stone-700 border-stone-200',
        dot: 'bg-stone-500',
        icon: Activity
    };
};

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
    const [selectedCategory, setSelectedCategory] = useState('all');
    const [selectedDateFilter, setSelectedDateFilter] = useState('all');
    const [selectedLog, setSelectedLog] = useState(null);

    const { data: trails, isLoading, isError, isFetching, refetch } = useGetAuditTrail(limit, offset);

    const rawLogs = useMemo(() => trails?.results || [], [trails]);
    const totalCount = trails?.count || 0;

    // Filter logs client-side by search keyword, category, and date range
    const filteredLogs = useMemo(() => {
        return rawLogs.filter((log) => {
            // Search Query
            if (searchQuery.trim()) {
                const query = searchQuery.toLowerCase();
                const actor = log.who_performed_username || log.who_performed_name || '';
                const matchActor = actor.toLowerCase().includes(query);
                const matchWhat = (log.what_performed || '').toLowerCase().includes(query);
                const matchId = String(log.id).includes(query);
                if (!matchActor && !matchWhat && !matchId) return false;
            }

            // Category Filter
            const cat = getCategoryInfo(log.what_performed);
            if (selectedCategory !== 'all' && cat.id !== selectedCategory) {
                return false;
            }

            // Date Preset Filter
            if (selectedDateFilter !== 'all' && log.when_performed) {
                const logDate = new Date(log.when_performed);
                const now = new Date();
                if (selectedDateFilter === 'today') {
                    if (logDate.toDateString() !== now.toDateString()) return false;
                } else if (selectedDateFilter === '7days') {
                    const sevenDaysAgo = new Date();
                    sevenDaysAgo.setDate(now.getDate() - 7);
                    if (logDate < sevenDaysAgo) return false;
                } else if (selectedDateFilter === 'month') {
                    if (logDate.getMonth() !== now.getMonth() || logDate.getFullYear() !== now.getFullYear()) {
                        return false;
                    }
                }
            }

            return true;
        });
    }, [rawLogs, searchQuery, selectedCategory, selectedDateFilter]);

    // Top KPI calculations
    const stats = useMemo(() => {
        const todayCount = rawLogs.filter(l => {
            if (!l.when_performed) return false;
            return new Date(l.when_performed).toDateString() === new Date().toDateString();
        }).length;

        const uniqueActors = new Set(rawLogs.map(l => l.who_performed_username || l.who_performed_name || 'System')).size;

        // Top Category
        const catFreq = {};
        rawLogs.forEach(l => {
            const cat = getCategoryInfo(l.what_performed);
            catFreq[cat.label] = (catFreq[cat.label] || 0) + 1;
        });
        const topCat = Object.entries(catFreq).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Permits';

        return {
            total: totalCount,
            today: todayCount,
            actors: uniqueActors,
            topCategory: topCat
        };
    }, [rawLogs, totalCount]);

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

    const hasActiveFilters = searchQuery !== '' || selectedCategory !== 'all' || selectedDateFilter !== 'all';

    const handleResetFilters = () => {
        setSearchQuery('');
        setSelectedCategory('all');
        setSelectedDateFilter('all');
    };


    return (
        <LoadingLayout loading={isLoading}>
        <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8 bg-stone-50/40 min-h-screen font-sans">
            {/* Header Section */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 bg-white p-6 border border-stone-200 rounded-xl shadow-xs">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-500">
                        {isBarangay ? `Barangay ${user?.barangay_name || 'Portal'}` : 'Compliance & Operations Log'}
                    </p>
                    <h1 className="text-2xl md:text-3xl font-black text-stone-800 uppercase tracking-tighter mt-1 flex items-center gap-3">
                        <History size={26} className="text-green-700 shrink-0" />
                        {isBarangay ? 'My Activity Log' : 'System Activity Trail'}
                    </h1>
                    <p className="text-stone-600 text-xs mt-1.5 font-medium">
                        {isBarangay
                            ? 'Chronological record of your barangay hog survey submissions and updates.'
                            : 'Chronological record of user submissions, operational verifications, and regulatory actions.'}
                    </p>
                </div>
                
                <button
                    type="button"
                    onClick={() => refetch()}
                    disabled={isFetching}
                    className="flex items-center gap-2 px-4 py-2 bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-700 text-[10px] font-black uppercase tracking-wider transition-colors rounded-lg shadow-xs disabled:opacity-50 cursor-pointer"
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
                        onClick={() => refetch()}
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
                    loading={isLoading}
                />
                <KPICard
                    title="Logged Today"
                    value={stats.today.toLocaleString()}
                    subtitle="Current 24h activity"
                    icon={Activity}
                    tone="success"
                    loading={isLoading}
                />
                {!isBarangay && (
                    <KPICard
                        title="Active Actors"
                        value={stats.actors}
                        subtitle="Distinct user origins"
                        icon={Users}
                        tone="info"
                        loading={isLoading}
                    />
                )}
                <KPICard
                    title="Primary Activity"
                    value={stats.topCategory}
                    subtitle="Most frequent category"
                    icon={Layers}
                    tone="warning"
                    valueSize="compact"
                    loading={isLoading}
                />
            </KPIGrid>

            {/* Filter & Search Toolbar */}
            <div className="bg-white border border-stone-200 p-5 space-y-4 rounded-xl shadow-xs">
                <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
                    {/* Search Input */}
                    <div className="relative flex-1">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                        <input
                            type="text"
                            aria-label="Search activity logs"
                            placeholder={isBarangay ? 'Search by keyword or survey action...' : 'Search by actor name, user ID, or keyword (e.g., LP-2026, approved)...'}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-16 py-2.5 bg-stone-50 border border-stone-200 text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:border-green-700 focus:bg-white transition-colors rounded-lg shadow-2xs"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-600 hover:text-stone-900 text-xs font-bold cursor-pointer"
                            >
                                Clear
                            </button>
                        )}
                    </div>

                    {/* Date Preset Dropdown */}
                    <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1.5 px-3 py-2 bg-stone-50 border border-stone-200 text-stone-600 text-xs font-medium rounded-lg shadow-2xs">
                            <Calendar size={14} className="text-stone-500" />
                            <select
                                aria-label="Filter by date range"
                                value={selectedDateFilter}
                                onChange={(e) => setSelectedDateFilter(e.target.value)}
                                className="bg-transparent text-xs font-bold text-stone-800 focus:outline-none cursor-pointer"
                            >
                                <option value="all">All Dates</option>
                                <option value="today">Today Only</option>
                                <option value="7days">Last 7 Days</option>
                                <option value="month">This Month</option>
                            </select>
                        </div>

                        {/* Reset Filters Button */}
                        {hasActiveFilters && (
                            <button
                                type="button"
                                onClick={handleResetFilters}
                                className="flex items-center gap-1.5 px-3 py-2 bg-red-50 border border-red-200 text-red-800 hover:bg-red-100 text-[10px] font-black uppercase tracking-wider transition-colors rounded-lg shadow-xs cursor-pointer"
                            >
                                <RotateCcw size={12} />
                                Reset
                            </button>
                        )}
                    </div>
                </div>

                {/* Category Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-stone-100 pb-1">
                    {categories.map((cat) => {
                        const isActive = selectedCategory === cat.id;
                        return (
                            <button
                                key={cat.id}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => setSelectedCategory(cat.id)}
                                className={`px-3 py-1 text-[10px] font-black uppercase tracking-wider transition-colors shrink-0 rounded-md shadow-2xs border cursor-pointer ${
                                    isActive
                                        ? 'bg-stone-900 text-white border-stone-900'
                                        : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100 hover:text-stone-900'
                                }`}
                            >
                                {cat.label}
                            </button>
                        );
                    })}
                </div>
            </div>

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
                ) : filteredLogs.length > 0 ? (
                    <div className="divide-y divide-stone-100">
                        {filteredLogs.map((log) => {
                            const cat = getCategoryInfo(log.what_performed);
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
                categoryInfo={selectedLog ? getCategoryInfo(selectedLog.what_performed) : null}
            />
        </div>
        </LoadingLayout>
    );
};

export default AuditTrailPage;
