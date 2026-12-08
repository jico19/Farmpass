import LoadingLayout from '../../../components/ui/LoadingLayout';
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApplication, useApplicationSummary } from '../../../hooks/useApplications';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import {
    Plus,
    MapPin, Inbox, FileText, CheckCircle, AlertCircle,
    HandCoins,
    Eye,
    Download,
    Filter,
    Calendar
} from "lucide-react";
import DateFormatter from "../../../components/ui/DateFormatter";
import StatusBadge from "../../../components/ui/StatusBadge";
import KPICard from "../../../components/ui/KPICard";
import DataTable from "../../../components/ui/DataTable";
import SearchFilterBar from "../../../components/ui/SearchFilterBar";

/**
 * Farmer Application List Dashboard
 * Strictly follows Design.MD: Stone neutrals, flat UI, square edges.
 * Optimized for responsiveness to remove unnecessary scrollbars.
 */
const FarmerApplicationDashboard = () => {
    const [limit] = useState(10);
    const [offset, setOffset] = useState(0);
    const [searchInput, setSearchInput] = useState("");
    const searchQuery = useDebouncedValue(searchInput.trim(), 350);
    const [statusFilter, setStatusFilter] = useState("");


    const isActiveOnly = statusFilter === 'ACTIVE_READY';
    const apiStatusParam = isActiveOnly ? undefined : statusFilter;

    const { data, isLoading, isError, isFetching, refetch } = useApplication(limit, offset, apiStatusParam, searchQuery, {
        activeOnly: isActiveOnly,
        refetchInterval: 15000 // Polling every 15s to update status smoothly
    });
    const { data: summaryData } = useApplicationSummary({
        refetchInterval: 30000
    });
    const navigate = useNavigate();
    const applications = data?.results || [];
    const count = data?.count || 0;

    const summary = {
        total: summaryData?.total ?? 0,
        active: summaryData?.active_permits ?? 0,
        pending: summaryData?.waiting_for_farmer ?? 0,
    };

    const handleStatusFilterChange = (nextStatus) => {
        setStatusFilter(nextStatus);
        setOffset(0);
    };

    const clearFilters = () => {
        setSearchInput("");
        setStatusFilter("");
        setOffset(0);
    };

    if (isError) {
        return (
            <div className="p-4 md:p-8">
                <div role="alert" className="bg-red-50 border border-red-200 p-8 text-center rounded-xl space-y-3 shadow-xs">
                    <AlertCircle size={32} aria-hidden="true" className="text-red-600 mx-auto" />
                    <h2 className="text-sm font-black text-red-700 uppercase tracking-widest">We couldn&apos;t load your list</h2>
                    <p className="text-xs font-medium text-red-700">Please check your internet and try again.</p>
                    <button
                        type="button"
                        onClick={() => refetch()}
                        className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors cursor-pointer"
                    >
                        Try Again
                    </button>
                </div>
            </div>
        );
    }

    const renderMobileCards = (items) => (
        <div className="divide-y divide-stone-100">
            {items.map((app) => (
                <div 
                    key={app.id}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigate(`/farmer/application/detail/${app.id}`);
                        }
                    }}
                    className="p-4 space-y-3 bg-white active:bg-stone-50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-green-700"
                    onClick={() => navigate(`/farmer/application/detail/${app.id}`)}
                >
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-black text-stone-800 bg-stone-100 px-2 py-0.5 rounded-md border border-stone-200">
                            {app.application_id || `#${app.id}`}
                        </span>
                        <StatusBadge status={app.status} />
                    </div>
                    
                    <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                            <MapPin size={13} className="text-stone-400 shrink-0" />
                            <span className="text-xs font-bold text-stone-800 uppercase truncate">
                                {app.destination || "Not specified"}
                            </span>
                        </div>
                        {app.transport_date && (
                            <div className="flex items-center gap-1.5 pl-0.5 text-stone-500">
                                <Calendar size={12} className="text-stone-300 shrink-0" />
                                <span className="text-[10px] font-medium">
                                    <DateFormatter date={app.transport_date} />
                                </span>
                            </div>
                        )}
                    </div>

                    <div onClick={(e) => e.stopPropagation()} className="pt-1">
                        {app.status === 'PAYMENT_PENDING' ? (
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/payment/checkout/${app.id}`)}
                                className="w-full py-2.5 bg-green-700 active:bg-green-800 text-white text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 rounded-lg cursor-pointer"
                            >
                                <HandCoins size={13} /> Pay Fee Now
                            </button>
                        ) : ['PAID', 'RELEASED'].includes(app.status) ? (
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/download/${app.id}`)}
                                className="w-full py-2.5 bg-stone-800 active:bg-stone-900 text-white text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 rounded-lg cursor-pointer"
                            >
                                <Download size={13} /> Get Permit PDF
                            </button>
                        ) : ['RESUBMISSION', 'OPV_REJECTED'].includes(app.status) ? (
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/resubmit/${app.id}`)}
                                className="w-full py-2.5 bg-amber-600 active:bg-amber-700 text-white text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 rounded-lg cursor-pointer"
                            >
                                Fix / Resubmit
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/detail/${app.id}`)}
                                className="w-full py-2.5 bg-stone-50 border border-stone-200 active:bg-stone-100 text-stone-700 text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 rounded-lg cursor-pointer"
                            >
                                <Eye size={13} /> See Details
                            </button>
                        )}
                    </div>
                </div>
            ))}
        </div>
    );

    const columns = [
        {
            header: "Permit Info",
            render: (app) => (
                <div className="flex flex-col gap-2">
                    <span className="text-[10px] w-fit font-mono font-black text-stone-800 bg-stone-100 px-2 py-0.5 rounded-md border border-stone-200">
                        {app.application_id || `#${app.id}`}
                    </span>
                    <div className="flex items-center gap-2">
                        <MapPin size={12} className="text-stone-400 group-hover:text-green-700" />
                        <span className="text-sm font-bold text-stone-800 uppercase tracking-tight">
                            {app.destination || "Not specified"}
                        </span>
                    </div>
                </div>
            ),
        },
        {
            header: "Status",
            align: "center",
            render: (app) => <StatusBadge status={app.status} />,
        },
        {
            header: "Travel Date",
            render: (app) => (
                <div className="flex items-center gap-2">
                    <Calendar size={14} className="text-stone-300" />
                    <span className="text-xs font-medium text-stone-800">
                        <DateFormatter date={app.transport_date} />
                    </span>
                </div>
            ),
        },
        {
            header: "Actions",
            align: "right",
            render: (app) => (
                <div onClick={(e) => e.stopPropagation()} className="flex items-center justify-end gap-2">
                    {app.status === 'PAYMENT_PENDING' ? (
                        <>
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/payment/checkout/${app.id}`)}
                                className="px-3 py-1.5 bg-green-700 hover:bg-green-600 text-white text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <HandCoins size={12} /> Pay Fee
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/detail/${app.id}`)}
                                className="px-3 py-1.5 border border-stone-200 hover:bg-stone-50 text-stone-700 text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Eye size={12} /> See Details
                            </button>
                        </>
                    ) : ['PAID', 'RELEASED'].includes(app.status) ? (
                        <>
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/download/${app.id}`)}
                                className="px-3 py-1.5 bg-stone-800 hover:bg-stone-700 text-white text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Download size={12} /> Get Permit
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/detail/${app.id}`)}
                                className="px-3 py-1.5 border border-stone-200 hover:bg-stone-50 text-stone-700 text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Eye size={12} /> See Details
                            </button>
                        </>
                    ) : ['RESUBMISSION', 'OPV_REJECTED'].includes(app.status) ? (
                        <>
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/resubmit/${app.id}`)}
                                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                Fix / Resubmit
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate(`/farmer/application/detail/${app.id}`)}
                                className="px-3 py-1.5 border border-stone-200 hover:bg-stone-50 text-stone-700 text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                            >
                                <Eye size={12} /> See Details
                            </button>
                        </>
                    ) : (
                        <button
                            type="button"
                            onClick={() => navigate(`/farmer/application/detail/${app.id}`)}
                            className="px-3 py-1.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                            <Eye size={12} /> See Details
                        </button>
                    )}
                </div>
            ),
        },
    ];

    return (
        <LoadingLayout loading={isLoading}>
        <div className="p-3 sm:p-6 md:p-8 space-y-4 sm:space-y-6 bg-stone-50 min-h-full">

            {/* 1. Header Section with Quick Action */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4 border-b border-stone-200 pb-4 sm:pb-6">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-stone-500 mb-0.5">Your Records</p>
                    <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-stone-800 uppercase tracking-tight">Your Permit Requests</h1>
                </div>
                <Link
                    to="/farmer/application/create"
                    className="w-full sm:w-auto px-4 sm:px-5 py-2.5 sm:py-3 bg-green-700 hover:bg-green-600 active:bg-green-800 text-white text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg shadow-xs flex items-center justify-center gap-2"
                >
                    <Plus size={14} />
                    New Request
                </Link>
            </div>

            {/* 2. KPI Metrics (2 columns on mobile) */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-4">
                <KPICard
                    title="Total Requests"
                    value={summary.total}
                    subtitle="Everything you've sent"
                    icon={FileText}
                    tone="neutral"
                    active={statusFilter === ''}
                    onClick={() => handleStatusFilterChange('')}
                />
                <KPICard
                    title="Ready Permits"
                    value={summary.active}
                    subtitle="Approved & active"
                    icon={CheckCircle}
                    tone="success"
                    active={statusFilter === 'ACTIVE_READY'}
                    onClick={() => handleStatusFilterChange(statusFilter === 'ACTIVE_READY' ? '' : 'ACTIVE_READY')}
                />
                <div className="col-span-2 md:col-span-1">
                    <KPICard
                        title="Waiting for You"
                        value={summary.pending}
                        subtitle="Needs action or pay"
                        icon={AlertCircle}
                        tone="warning"
                        active={statusFilter === 'PAYMENT_PENDING,RESUBMISSION,OPV_REJECTED'}
                        onClick={() =>
                            handleStatusFilterChange(
                                statusFilter === 'PAYMENT_PENDING,RESUBMISSION,OPV_REJECTED'
                                    ? ''
                                    : 'PAYMENT_PENDING,RESUBMISSION,OPV_REJECTED'
                            )
                        }
                    />
                </div>
            </div>

            {/* 3. Search & Filter Toolbar */}
            <SearchFilterBar>
                <SearchFilterBar.Row>
                    <SearchFilterBar.Search
                        value={searchInput}
                        onChange={(val) => {
                            setSearchInput(val);
                            setOffset(0);
                        }}
                        isLoading={isFetching}
                        ariaLabel="Search permit requests"
                        placeholder="Search Permit ID..."
                    />
                    <SearchFilterBar.Controls>
                        <SearchFilterBar.Select
                            icon={Filter}
                            ariaLabel="Filter by permit status"
                            value={statusFilter}
                            onChange={handleStatusFilterChange}
                            className="flex-1 sm:flex-none"
                            options={[
                                { value: "", label: "All Permits" },
                                { value: "PAYMENT_PENDING,RESUBMISSION,OPV_REJECTED", label: "Waiting for You" },
                                { value: "DRAFT", label: "Draft (Unsent)" },
                                { value: "SUBMITTED", label: "Sent (Received)" },
                                { value: "RESUBMISSION", label: "Needs Corrections" },
                                { value: "OCR_VALIDATED", label: "Checking Documents" },
                                { value: "MANUAL", label: "Under Office Review" },
                                { value: "FORWARDED_TO_OPV", label: "Under Vet Review" },
                                { value: "OPV_VALIDATED", label: "Approved by Vet" },
                                { value: "OPV_REJECTED", label: "Not Approved by Vet" },
                                { value: "PAYMENT_PENDING", label: "Awaiting Payment" },
                                { value: "ACTIVE_READY", label: "Ready Permits (Active)" },
                                { value: "RELEASED", label: "All Released" },
                                { value: "CANCELLED", label: "Cancelled Requests" },
                            ]}
                        />
                        {(searchInput !== "" || statusFilter !== "") && (
                            <SearchFilterBar.Reset onClick={clearFilters} />
                        )}
                    </SearchFilterBar.Controls>
                </SearchFilterBar.Row>
            </SearchFilterBar>

            {/* 4. Main Content Area */}
            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden shadow-xs">
                <DataTable
                    columns={columns}
                    data={applications}
                    onRowClick={(app) => navigate(`/farmer/application/detail/${app.id}`)}
                    mobileRenderer={renderMobileCards}
                    className="border-t border-b-0 border-x-0"
                    emptyState={{
                        icon: Inbox,
                        title: "No requests found",
                        description: "You have not submitted any permit requests matching this filter."
                    }}
                    pagination={count > limit ? {
                        count,
                        limit,
                        offset,
                        onPageChange: setOffset
                    } : null}
                />
            </div>
        </div>
        </LoadingLayout>
    );
};

export default FarmerApplicationDashboard;
