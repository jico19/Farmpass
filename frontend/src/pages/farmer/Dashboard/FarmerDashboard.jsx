import Skeleton from 'react-loading-skeleton';
import LoadingLayout from '../../../components/ui/LoadingLayout';
import {
    FileText,
    CircleCheck,
    Clock,
    Inbox,
    ChevronRight,
    ArrowRight,
    AlertTriangle,
    AlertCircle,
    CheckCircle2,
    ShieldAlert,
    Truck,
    Percent
} from 'lucide-react';
import KPICard from '../../../components/ui/KPICard';
import StatusBadge from '../../../components/ui/StatusBadge';
import { useGetFarmerDashboard, useGetDashboardInsights } from '../../../hooks/useDashboard';
import { Link, useNavigate } from 'react-router-dom';
import useAuthStore from '../../../store/authStore';
import BarChartComponent from '../../../components/charts/BarChart';
import HorizontalBarChart from '../../../components/charts/HorizontalBarChart';
import ChartTakeaway from '../../../components/ui/ChartTakeaway';
import { useState, useEffect } from 'react';
import { formatDate } from '../../../lib/utils';
import AnimatedDialog from '../../../components/motion/AnimatedDialog';

const FarmerDashboard = () => {
    const { data: metrics, isLoading, isError, refetch } = useGetFarmerDashboard();
    const { data: insightData, isLoading: isInsightLoading } = useGetDashboardInsights('Farmer');
    const { user, fetchUserProfile } = useAuthStore();
    const [showGateModal, setShowGateModal] = useState(false);
    const navigate = useNavigate();

    useEffect(() => {
        fetchUserProfile();
    }, [fetchUserProfile]);

    const isVerified = user?.verification_status === 'VERIFIED';

    const handleRequestPermitClick = (e) => {
        if (!isVerified) {
            e.preventDefault();
            setShowGateModal(true);
        }
    };

    if (isError || (!isLoading && !metrics)) {
        return (
            <div className="p-4 md:p-8">
                <div role="alert" className="bg-red-50 text-red-700 border border-red-200 rounded-xl p-8 text-center space-y-3 shadow-xs">
                    <p className="font-black uppercase tracking-widest text-xs">Could not load your dashboard. Check your connection and try again.</p>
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

    const { kpis = {}, deltas = {}, charts = {}, recent_applications = [] } = metrics || {};

    return (
        <LoadingLayout loading={isLoading}>
        <div className="p-3 sm:p-6 md:p-8 space-y-4 sm:space-y-6 bg-stone-50/50 min-h-full">
            {/* Account Verification Status Notification Banner */}
            {user?.verification_status === 'UNVERIFIED' && (
                <div className="bg-amber-50 border border-amber-200 border-l-4 border-l-amber-500 p-3.5 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 rounded-xl shadow-xs">
                    <div className="flex items-start gap-2.5 sm:gap-3">
                        <AlertTriangle className="text-amber-700 mt-0.5 flex-shrink-0" size={18} />
                        <div>
                            <p className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-amber-900">
                                Account Status: Pending Document Verification
                            </p>
                            <p className="text-[11px] sm:text-xs text-amber-800 mt-0.5">
                                You must upload your Handler's License and Transport License to request livestock permits.
                            </p>
                        </div>
                    </div>
                    <Link
                        to="/farmer/verification"
                        className="w-full sm:w-auto text-center px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white text-[10px] font-black uppercase tracking-widest whitespace-nowrap transition-colors rounded-lg"
                    >
                        Upload Documents →
                    </Link>
                </div>
            )}

            {user?.verification_status === 'PENDING_REVIEW' && (
                <div className="bg-sky-50 border border-sky-200 border-l-4 border-l-sky-600 p-3.5 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 rounded-xl shadow-xs">
                    <div className="flex items-start gap-2.5 sm:gap-3">
                        <Clock className="text-sky-700 mt-0.5 flex-shrink-0" size={18} />
                        <div>
                            <p className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-sky-900">
                                Documents Under Review
                            </p>
                            <p className="text-[11px] sm:text-xs text-sky-800 mt-0.5">
                                Your credentials are being reviewed by the Municipal Agriculture Office. You will be able to apply for permits once verified.
                            </p>
                        </div>
                    </div>
                    <Link
                        to="/farmer/verification"
                        className="w-full sm:w-auto text-center px-4 py-2 border border-sky-300 bg-white hover:bg-sky-50 text-sky-800 text-[10px] font-black uppercase tracking-widest whitespace-nowrap transition-colors rounded-lg"
                    >
                        View Submission
                    </Link>
                </div>
            )}

            {user?.verification_status === 'REJECTED' && (
                <div className="bg-red-50 border border-red-200 border-l-4 border-l-red-600 p-3.5 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 rounded-xl shadow-xs">
                    <div className="flex items-start gap-2.5 sm:gap-3">
                        <AlertCircle className="text-red-700 mt-0.5 flex-shrink-0" size={18} />
                        <div>
                            <p className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-red-900">
                                Verification Needs Correction
                            </p>
                            <p className="text-[11px] sm:text-xs text-red-800 mt-0.5">
                                {user?.verification_remarks || "Some documents were rejected. Please upload updated copies."}
                            </p>
                        </div>
                    </div>
                    <Link
                        to="/farmer/verification"
                        className="w-full sm:w-auto text-center px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-[10px] font-black uppercase tracking-widest whitespace-nowrap transition-colors rounded-lg"
                    >
                        Re-upload Documents →
                    </Link>
                </div>
            )}

            {/* Header with Quick Action */}
            <div className="border-b border-stone-200 pb-4 sm:pb-5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
                <div>
                    <div className="flex items-center gap-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-stone-500">Welcome Back</p>
                        {isVerified && (
                            <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase px-2 py-0.5 bg-green-100 text-green-800 rounded-md">
                                <CheckCircle2 size={10} /> Fully Verified
                            </span>
                        )}
                    </div>
                    <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-stone-800 uppercase tracking-tight mt-0.5">
                        Hello, {user?.first_name || 'Farmer'}
                    </h1>
                </div>
                <div className="flex items-center gap-3 w-full sm:w-auto">
                    <Link
                        to="/farmer/application/create"
                        onClick={handleRequestPermitClick}
                        className="w-full sm:w-auto px-4 sm:px-5 py-2.5 bg-green-700 hover:bg-green-600 active:bg-green-800 text-white text-[10px] font-black uppercase tracking-widest transition-colors rounded-lg shadow-xs flex items-center justify-center gap-2"
                    >
                        <FileText size={14} />
                        Request New Permit
                    </Link>
                </div>
            </div>

            {/* Verification Gate Modal */}
            <AnimatedDialog open={showGateModal} onDismiss={() => setShowGateModal(false)}>
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-4"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowGateModal(false);
                    }}
                >
                    <div className="bg-white border border-stone-200 rounded-xl max-w-md w-full p-6 space-y-5 shadow-xl">
                        <div className="flex items-start gap-4">
                            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-amber-800 shrink-0">
                                <ShieldAlert size={24} />
                            </div>
                            <div className="space-y-1">
                                <h3 className="text-lg font-black text-stone-900 uppercase tracking-tight">
                                    Document Verification Required
                                </h3>
                                <p className="text-xs text-stone-600 font-medium leading-relaxed">
                                    Before submitting livestock transport permits, municipal regulations require a verified Handler's License and Transport License on file.
                                </p>
                            </div>
                        </div>

                        <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 space-y-1.5 text-xs text-stone-700">
                            <p className="font-bold text-[10px] uppercase tracking-wider text-stone-600">Required Standing Licenses:</p>
                            <ul className="list-disc list-inside space-y-1 text-xs">
                                <li>Handler's License (BAI)</li>
                                <li>Transport License / Vehicle OR-CR</li>
                            </ul>
                        </div>

                        <div className="flex justify-end gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowGateModal(false)}
                                className="px-4 py-2 border border-stone-200 rounded-lg text-stone-700 text-xs font-black uppercase tracking-widest hover:bg-stone-100 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowGateModal(false);
                                    navigate('/farmer/verification');
                                }}
                                className="px-5 py-2 bg-green-700 hover:bg-green-600 text-white text-xs font-black uppercase tracking-widest rounded-lg shadow-xs cursor-pointer"
                            >
                                Upload Documents Now →
                            </button>
                        </div>
                    </div>
                </div>
            </AnimatedDialog>

            {/* KPI Cards (2 columns on mobile, 4 on desktop) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div>
                    <KPICard
                        title="Ready to Use"
                        value={kpis.active_permits ?? 0}
                        subtitle={`Pending pay: ${kpis.pending_payments ?? 0}`}
                        icon={CircleCheck}
                        colorClass="bg-green-50 text-green-700 border-green-600"
                    />
                </div>
                <div>
                    <KPICard
                        title="Swine Shipped (30d)"
                        value={(kpis.swine_shipped_30d ?? 0).toLocaleString()}
                        delta={deltas.swine_shipped}
                        deltaLabel="vs prior 30d"
                        subtitle={`Submitted (30d): ${kpis.submissions_30d ?? 0}`}
                        icon={Truck}
                        colorClass="bg-white text-stone-800 border-stone-200"
                    />
                </div>
                <div>
                    <KPICard
                        title="Approved First Try"
                        value={kpis.first_pass_rate_30d != null ? kpis.first_pass_rate_30d : '—'}
                        isPercent={kpis.first_pass_rate_30d != null}
                        subtitle={`All permits: ${kpis.total_applications ?? 0}`}
                        icon={Percent}
                        colorClass="bg-sky-50 text-sky-700 border-sky-600"
                    />
                </div>
                <div>
                    <KPICard
                        title="Avg Approval Time"
                        value={kpis.avg_processing_hours != null ? kpis.avg_processing_hours : '—'}
                        suffix={kpis.avg_processing_hours != null ? 'h' : undefined}
                        subtitle={`Fees paid (30d): ₱${Number(kpis.total_fees_paid_30d || 0).toLocaleString()}`}
                        icon={Clock}
                        colorClass="bg-amber-50 text-amber-700 border-amber-600"
                    />
                </div>
            </div>

            {/* Dashboard Visual Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
                {/* Transport History Chart */}
                <div className="lg:col-span-2 bg-white border border-stone-200 rounded-xl shadow-xs p-4 sm:p-6 flex flex-col">
                    <div className="mb-4 sm:mb-6 border-l-4 border-green-700 pl-3 sm:pl-4">
                        <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Pigs Shipped Over Time</h2>
                        <p className="text-xs text-stone-500 font-medium mt-0.5">Monthly count of pigs moved under released permits.</p>
                    </div>
                    <div className="flex-1 min-h-[220px] sm:min-h-[250px] bg-white border border-stone-100 rounded-lg p-2 sm:p-4">
                        <BarChartComponent
                            data={charts.transport_volume}
                            xKey="date"
                            yKey="total_pigs"
                            height={220}
                            barColor="#15803d"
                        />
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.transport_volume}
                            isLoading={isInsightLoading}
                        />
                    </div>
                </div>

                {/* Permit Approval Funnel */}
                <section className="bg-white border border-stone-200 rounded-xl shadow-xs p-4 sm:p-6 flex flex-col">
                    <div className="mb-4 border-l-4 border-stone-800 pl-3 sm:pl-4">
                        <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Application Status Breakdown</h2>
                        <p className="text-xs text-stone-500 font-medium mt-0.5">Shows where your applications are in the review process.</p>
                    </div>
                    <div className="flex-1 flex flex-col">
                        <HorizontalBarChart
                            data={charts.approval_funnel}
                            labelKey="stage"
                            valueKey="count"
                            height={220}
                            yAxisWidth={115}
                        />
                        <div className="mt-auto pt-2.5">
                            <ChartTakeaway
                                takeaway={insightData?.chart_insights?.status_distribution}
                                isLoading={isInsightLoading}
                                className="!mt-0"
                            />
                        </div>
                    </div>
                </section>

                {/* Top Buyer Destinations */}
                <section className="lg:col-span-3 bg-white border border-stone-200 rounded-xl shadow-xs p-4 sm:p-6 flex flex-col">
                    <div className="mb-4 border-l-4 border-sky-600 pl-3 sm:pl-4">
                        <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Top Destinations (Pigs)</h2>
                        <p className="text-xs text-stone-500 font-medium mt-0.5">Places receiving the most pigs from your released permits.</p>
                    </div>
                    <HorizontalBarChart
                        data={charts.top_destinations}
                        labelKey="name"
                        valueKey="count"
                        height={220}
                        barColor="#0284c7"
                        yAxisWidth={160}
                    />
                    <ChartTakeaway
                        takeaway={insightData?.chart_insights?.top_destinations}
                        isLoading={isInsightLoading}
                    />
                </section>
            </div>

            {/* Recent Applications */}
            <section className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden flex flex-col">
                <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-stone-200 bg-stone-50/50 flex justify-between items-center">
                    <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Recent Applications</h2>
                    <Link to="/farmer/application" className="text-[10px] font-black text-green-700 uppercase tracking-widest flex items-center gap-1 hover:underline btn-tactile">
                        View All <ArrowRight size={12} />
                    </Link>
                </div>

                <div className="divide-y divide-stone-100 flex-1 overflow-auto">
                    {isLoading ? (
                        <div aria-hidden="true" className="divide-y divide-stone-100">
                            {[0, 1, 2].map(i => <div key={i} className="p-3.5 sm:p-4"><Skeleton width="55%" /><Skeleton width="35%" height={10} /></div>)}
                        </div>
                    ) : recent_applications?.length > 0 ? (
                        recent_applications.map(app => (
                            <Link key={app.id} to={`/farmer/application/detail/${app.id}`} className="group p-3.5 sm:p-4 flex items-center justify-between gap-2 hover:bg-stone-50/80 transition-colors duration-150">
                                <div className="min-w-0">
                                    <p className="text-xs font-black text-stone-900 truncate uppercase tracking-tight group-hover:text-green-800 transition-colors">{app.application_id}</p>
                                    <p className="text-[10px] font-medium text-stone-500 mt-0.5">{formatDate(app.transport_date)}</p>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                    <StatusBadge status={app.status} />
                                    <ChevronRight size={16} className="text-stone-400 group-hover:text-stone-700 group-hover:translate-x-0.5 transition-all duration-150" />
                                </div>
                            </Link>
                        ))
                    ) : (
                        <div className="py-12 flex flex-col items-center justify-center h-full text-stone-400">
                            <Inbox size={32} />
                            <p className="mt-2 text-[10px] font-black uppercase tracking-widest text-stone-500">No recent applications</p>
                        </div>
                    )}
                </div>
            </section>
        </div>
        </LoadingLayout>
    );
};

export default FarmerDashboard;
