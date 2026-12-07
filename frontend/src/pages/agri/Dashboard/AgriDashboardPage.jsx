import LoadingLayout from '../../../components/ui/LoadingLayout';
import {
    CreditCard,
    AlertCircle,
    Clock,
    CheckCircle2
} from 'lucide-react';
import KPICard from '../../../components/ui/KPICard';
import { useGetAgriDashboard, useGetDashboardInsights } from '../../../hooks/useDashboard';
import LineChartComponent from '../../../components/charts/LineChart';
import PieChartComponent from '../../../components/charts/PieChart';
import BarChartComponent from '../../../components/charts/BarChart';
import ChartTakeaway from '../../../components/ui/ChartTakeaway';


/**
 * Agriculture Officer Dashboard
 * Redesigned for high-signal minimalism and full responsiveness.
 */
const AgriOfficerKPIDashboard = () => {
    const { data: metrics, isLoading, isError, refetch } = useGetAgriDashboard()
    const { data: insightData, isLoading: isInsightLoading } = useGetDashboardInsights('Agri');

    if (isError || (!isLoading && !metrics)) {
        return (
            <div className="p-4 md:p-8">
                <div role="alert" className="bg-red-50 text-red-700 border border-red-200 p-8 rounded-xl flex flex-col items-center text-center shadow-xs gap-3">
                    <AlertCircle size={32} aria-hidden="true" className="text-red-600" />
                    <p className="text-xs font-black uppercase tracking-widest">Could not load Operations Summary.</p>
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

    const { kpis = {}, charts = {} } = metrics || {};

    return (
        <LoadingLayout loading={isLoading}>
        <div className="flex-1 space-y-5 p-4 md:p-6 bg-white min-h-full">
            {/* Header Section */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end border-b border-stone-200 pb-4 gap-3">
                <div className="space-y-0.5">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-400">Management Overview</p>
                    <h1 className="text-2xl font-black text-stone-900 uppercase tracking-tighter">Operations Summary</h1>
                </div>
                <div className="flex items-center gap-3">
                    <div className="bg-stone-50 border border-stone-200 px-3.5 py-1.5 rounded-lg shadow-2xs">
                        <p className="text-[10px] font-black uppercase tracking-widest text-stone-400">System Date</p>
                        <p className="text-xs font-black text-stone-900 uppercase mt-0.5">{new Date().toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' })}</p>
                    </div>
                </div>
            </div>

            {/* KPI Grid with subtle stagger entrance */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                    <KPICard
                        title="Needs Attention"
                        value={kpis.pending_agri_review}
                        subtitle="Requires officer verification"
                        icon={AlertCircle}
                        colorClass="bg-red-50 text-red-600"
                    />
                </div>
                <div>
                    <KPICard
                        title="For OPV Review"
                        value={kpis.currently_at_opv}
                        subtitle="Awaiting health certificate"
                        icon={Clock}
                        colorClass="bg-blue-50 text-blue-600"
                    />
                </div>
                <div>
                    <KPICard
                        title="OPV Approved"
                        value={kpis.opv_validated || kpis.opv_approved || 0}
                        subtitle="Health cleared / Ready to issue"
                        icon={CheckCircle2}
                        colorClass="bg-green-50 text-green-700"
                    />
                </div>
                <div>
                    <KPICard
                        title="Awaiting Payment"
                        value={kpis.awaiting_payment}
                        subtitle="Pending permit fee"
                        icon={CreditCard}
                        colorClass="bg-amber-50 text-amber-600"
                    />
                </div>
            </div>

            {/* Main Visual Data Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                {/* Density Tracking - Spans 2 cols on Large */}
                <div className="xl:col-span-2 bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 border-l-4 border-green-700 pl-3">
                        <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Surveillance Density</p>
                        <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Swine Count by Barangay</h2>
                        <p className="text-xs text-stone-500 mt-0.5">
                            Census: {metrics?.census?.date || 'No data'}. Coverage: {metrics?.census?.coverage?.observed_barangays || 0} of {metrics?.census?.coverage?.total_barangays || 0} barangays.
                        </p>
                    </div>
                    <BarChartComponent
                        data={charts.density_trend}
                        xKey="name"
                        yKey="count"
                        height={240}
                        barColor="#15803d"
                    />
                    <div className="mt-auto pt-2.5">
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.density_trend}
                            isLoading={isInsightLoading}
                            className="mt-0"
                        />
                    </div>
                </div>

                {/* Status Distribution */}
                <div className="bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 border-l-4 border-stone-800 pl-3">
                        <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Application Breakdown</p>
                        <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Status</h2>
                    </div>
                    <PieChartComponent
                        data={charts.status_distribution}
                        nameKey="status"
                        valueKey="count"
                        height={240}
                    />
                    <div className="mt-auto pt-2.5">
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.status_distribution}
                            isLoading={isInsightLoading}
                            className="mt-0"
                        />
                    </div>
                </div>

                {/* Swine Transport Volume (Time series) - Spans 2 cols on XL */}
                <div className="xl:col-span-2 bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 border-l-4 border-sky-600 pl-3">
                        <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Throughput Analysis</p>
                        <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Swine Transport Volume</h2>
                    </div>
                    <LineChartComponent
                        data={charts.submission_trend}
                        xKey="date"
                        yKey="count"
                        height={220}
                        lineColor="#0284c7"
                    />
                    <div className="mt-auto pt-2.5">
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.submission_trend}
                            isLoading={isInsightLoading}
                            className="mt-0"
                        />
                    </div>
                </div>

                {/* Revenue Collection Trend - Spans 1 col on XL */}
                <div className="bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 border-l-4 border-amber-500 pl-3">
                        <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Finance Monitor</p>
                        <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Revenue Collected (PHP)</h2>
                    </div>
                    <LineChartComponent
                        data={charts.revenue_trend}
                        xKey="date"
                        yKey="amount"
                        height={220}
                        lineColor="#f59e0b"
                    />
                    <div className="mt-auto pt-2.5">
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.revenue_trend}
                            isLoading={isInsightLoading}
                            className="mt-0"
                        />
                    </div>
                </div>
            </div>
        </div>
        </LoadingLayout>
    );
};

export default AgriOfficerKPIDashboard;
