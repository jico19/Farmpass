import LoadingLayout from '../../../components/ui/LoadingLayout';
import { useNavigate } from "react-router-dom";
import { Eye, Inbox, AlertCircle, Clock, CheckCircle, Filter } from "lucide-react";
import DateFormatter from "../../../components/ui/DateFormatter";
import ActionGroup from '../../../components/ui/ActionButton';
import StatusBadge from "../../../components/ui/StatusBadge";
import { useApplication, useApplicationSummary } from '../../../hooks/useApplications';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { useState } from "react";
import DataTable from "../../../components/ui/DataTable";
import KPICard, { KPIGrid } from "../../../components/ui/KPICard";
import SearchFilterBar from "../../../components/ui/SearchFilterBar";

const STATUS_FILTER_OPTIONS = [
    { value: 'ALL', label: 'All Permit Statuses' },
    { value: 'NEEDS_REVIEW', label: 'Needs Action (MAO)' },
    { value: 'SUBMITTED', label: 'Submitted (New)' },
    { value: 'MANUAL', label: 'Needs Manual Review' },
    { value: 'RESUBMISSION', label: 'Returned for Resubmission' },
    { value: 'OPV_REVIEW', label: 'At Health Office (OPV)' },
    { value: 'FORWARDED_TO_OPV', label: 'Forwarded to OPV' },
    { value: 'OPV_APPROVED', label: 'OPV Validated' },
    { value: 'OPV_REJECTED', label: 'OPV Rejected' },
    { value: 'PAYMENT_PENDING', label: 'Payment Pending' },
    { value: 'READY', label: 'Permits Ready (Paid/Released)' },
    { value: 'RELEASED', label: 'Released Permits' },
    { value: 'CANCELLED', label: 'Cancelled Requests' },
];

/**
 * Agri Application Dashboard
 * Redesigned for better workflow management and Farmer-Friendly simplicity.
 */
const ApplicationDashboard = () => {
    const [limit] = useState(10);
    const [offset, setOffset] = useState(0);
    const [searchInput, setSearchInput] = useState("");
    const searchQuery = useDebouncedValue(searchInput.trim(), 350);

    const [activeFilter, setActiveFilter] = useState('ALL');

    const FILTER_STATUS_MAP = {
        NEEDS_REVIEW: 'SUBMITTED,MANUAL,OCR_VALIDATED',
        OPV_REVIEW: 'FORWARDED_TO_OPV',
        OPV_APPROVED: 'OPV_VALIDATED',
        READY: 'RELEASED',
    };

    const apiStatusParam = activeFilter === 'ALL'
        ? undefined
        : (FILTER_STATUS_MAP[activeFilter] || activeFilter);

    const { data, isLoading, isError, isFetching, refetch } = useApplication(limit, offset, apiStatusParam, searchQuery, {
        refetchInterval: 15000 // Automatically refresh review queue every 15s
    });
    const { data: summaryData } = useApplicationSummary({
        refetchInterval: 30000
    });
    const navigate = useNavigate();

    const handleFilterChange = (nextFilter) => {
        setActiveFilter(nextFilter);
        setOffset(0);
    };

    const applications = data?.results || [];
    const count = data?.count ?? applications.length;

    // Server-side workflow summary counts
    const summary = {
        needsReview: summaryData?.needs_review ?? 0,
        atHealthOffice: summaryData?.at_opv ?? 0,
        opvApproved: summaryData?.opv_approved ?? 0,
        readyForPermit: summaryData?.ready_for_permit ?? 0,
    };

    const isOverdue = (createdAt, status) => {
        if (!['SUBMITTED', 'MANUAL', 'OCR_VALIDATED'].includes(status)) return false;
        if (!createdAt) return false;
        const diffHours = (new Date() - new Date(createdAt)) / (1000 * 60 * 60);
        return diffHours >= 48;
    };

    if (isError) {
        return (
            <div className="p-4 md:p-8">
                <div role="alert" className="bg-red-50 text-red-700 border border-red-200 p-8 rounded-xl flex flex-col items-center justify-center text-center gap-3">
                    <p className="font-black uppercase tracking-widest text-xs">Failed to load permit requests. Please try again.</p>
                    <button
                        type="button"
                        onClick={() => refetch()}
                        className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors"
                    >
                        Try Again
                    </button>
                </div>
            </div>
        );
    }

    const columns = [
        {
            header: "ID Number",
            render: (data) => (
                <div className="flex items-center gap-2">
                    <span className="text-[11px] font-black text-stone-900 font-mono tracking-tight bg-stone-100 px-2 py-1 rounded-md border border-stone-200">
                        {data.application_id}
                    </span>
                    {isOverdue(data.created_at, data.status) && (
                        <span className="text-[9px] font-black uppercase tracking-wider text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded-md animate-pulse">
                            OVERDUE
                        </span>
                    )}
                </div>
            )
        },
        {
            header: "Farmer Name",
            render: (data) => (
                <span className="text-sm font-black text-stone-800 uppercase leading-none">{data.farmer_name}</span>
            )
        },
        {
            header: "Permit Status",
            align: "center",
            render: (data) => <StatusBadge status={data.status} />
        },
        {
            header: "Travel Date",
            render: (data) => (
                <span className="text-xs font-black text-stone-800 uppercase tracking-tight">
                    <DateFormatter date={data.transport_date} />
                </span>
            )
        },
        {
            header: "Actions",
            align: "right",
            headerClassName: "pr-8",
            className: "pr-8",
            render: (data) => (
                <ActionGroup
                    buttons={[
                        {
                            icon: Eye,
                            label: "See Details",
                            onClick: () => navigate(`detail/${data.id}`),
                            disabled: false
                        },
                    ]}
                />
            )
        }
    ];

    return (
        <LoadingLayout loading={isLoading}>
        <div className="flex-1 p-4 md:p-8 space-y-8 bg-white min-h-full font-sans">
            
            {/* 1. Header Section */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6 border-b border-stone-200 pb-8">
                <div className="space-y-1">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-500">Official Registry</p>
                    <h1 className="text-3xl font-black text-stone-900 tracking-tight">Permit Management</h1>
                    <p className="text-sm text-stone-600 font-medium">Review and process livestock transport requests</p>
                </div>
            </div>

            {/* 2. Workflow Summary Cards (Clickable Filter Controls) */}
            <KPIGrid cols={4} className="md:gap-6">
                <KPICard
                    title="Needs Action"
                    value={summary.needsReview}
                    subtitle="Click to view unreviewed requests"
                    icon={AlertCircle}
                    tone="danger"
                    active={activeFilter === 'NEEDS_REVIEW'}
                    onClick={() => handleFilterChange(activeFilter === 'NEEDS_REVIEW' ? 'ALL' : 'NEEDS_REVIEW')}
                />
                <KPICard
                    title="At Health Office"
                    value={summary.atHealthOffice}
                    subtitle="Click to view OPV waiting for review"
                    icon={Clock}
                    tone="info"
                    active={activeFilter === 'OPV_REVIEW'}
                    onClick={() => handleFilterChange(activeFilter === 'OPV_REVIEW' ? 'ALL' : 'OPV_REVIEW')}
                />
                <KPICard
                    title="OPV Approved"
                    value={summary.opvApproved}
                    subtitle="Click to review fees & issue permit"
                    icon={CheckCircle}
                    tone="warning"
                    active={activeFilter === 'OPV_APPROVED'}
                    onClick={() => handleFilterChange(activeFilter === 'OPV_APPROVED' ? 'ALL' : 'OPV_APPROVED')}
                />
                <KPICard
                    title="Permits Ready"
                    value={summary.readyForPermit}
                    subtitle="Click to view finalized permits"
                    icon={CheckCircle}
                    tone="success"
                    active={activeFilter === 'READY'}
                    onClick={() => handleFilterChange(activeFilter === 'READY' ? 'ALL' : 'READY')}
                />
            </KPIGrid>

            {/* Search & Permit Status Filter Bar */}
            <SearchFilterBar>
                <SearchFilterBar.Row>
                    <SearchFilterBar.Search
                        value={searchInput}
                        onChange={(val) => {
                            setSearchInput(val);
                            setOffset(0);
                        }}
                        isLoading={isFetching}
                        ariaLabel="Search permit applications"
                        placeholder="Search ID, Farmer name..."
                    />
                    <SearchFilterBar.Controls>
                        <SearchFilterBar.Select
                            icon={Filter}
                            ariaLabel="Filter by permit status"
                            value={activeFilter}
                            onChange={handleFilterChange}
                            options={STATUS_FILTER_OPTIONS}
                        />
                        {(searchInput !== '' || activeFilter !== 'ALL') && (
                            <SearchFilterBar.Reset
                                onClick={() => {
                                    setSearchInput('');
                                    handleFilterChange('ALL');
                                }}
                            />
                        )}
                    </SearchFilterBar.Controls>
                </SearchFilterBar.Row>
            </SearchFilterBar>

            {/* 3. Table Container */}
            <DataTable
                columns={columns}
                data={applications}
                minWidth="800px"
                emptyState={{
                    icon: Inbox,
                    title: "Registry is empty",
                    description: "No permit applications match your selected status and search filters."
                }}
                pagination={count > limit ? {
                    count,
                    limit,
                    offset,
                    onPageChange: setOffset
                } : null}
            />
        </div>
        </LoadingLayout>
    );
};

export default ApplicationDashboard;
