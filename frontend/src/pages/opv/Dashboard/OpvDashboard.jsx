import LoadingLayout from '../../../components/ui/LoadingLayout';
import {
    CheckCircle,
    Clock,
    Truck,
    Percent
} from "lucide-react";
import { useGetOPVDashboard, useGetDashboardInsights } from '../../../hooks/useDashboard';
import KPICard from "../../../components/ui/KPICard";
import BarChartComponent from '../../../components/charts/BarChart';
import MultiSeriesBarChart from '../../../components/charts/MultiSeriesBarChart';
import HorizontalBarChart from '../../../components/charts/HorizontalBarChart';
import ChartTakeaway from '../../../components/ui/ChartTakeaway';
import ScrollToTopButton from '../../../components/ui/ScrollToTopButton';


/**
 * OPV Staff Dashboard Overview (Unified)
 * High-signal overview of the Veterinary Office performance.
 * Merges workload monitoring, biosecurity compliance, and tactical livestock movement analytics.
 */
const OpvDashboard = () => {
    const { data: metrics, isLoading, isError, refetch } = useGetOPVDashboard();
    const { data: insightData, isLoading: isInsightLoading } = useGetDashboardInsights('OPV');

    if (isError || (!isLoading && !metrics)) {
        return (
            <div className="p-4 md:p-8 max-w-3xl mx-auto mt-10">
                <div role="alert" className="p-8 text-center text-red-700 bg-red-50 border border-red-200 rounded-xl shadow-xs space-y-3">
                    <p className="font-black uppercase tracking-widest text-xs">Could not load OPV dashboard metrics.</p>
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

    const { kpis = {}, deltas = {}, charts = {} } = metrics || {};
    const formatHours = (h) => (h == null ? null : h >= 48 ? `${(h / 24).toFixed(1)}d` : `${h}h`);
    const oldestWaiting = formatHours(kpis.oldest_waiting_opv_hours);

    return (
        <LoadingLayout loading={isLoading}>
        <div className="mx-auto p-4 md:p-8 space-y-10 bg-white min-h-screen font-sans">
            {/* Header Section */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6 border-b border-stone-200 pb-8">
                <div className="space-y-1">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-700 leading-none">Provincial Veterinary Office</p>
                    <h1 className="text-2xl md:text-3xl font-black text-stone-800 uppercase tracking-tight leading-none">OPV Dashboard</h1>
                </div>
            </div>

            {/* KPI Cards: Primary Operational Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
                <KPICard
                    title="For Review"
                    value={kpis.waiting_for_opv ?? 0}
                    subtitle={oldestWaiting ? `Oldest waiting: ${oldestWaiting}` : "Validation queue"}
                    icon={Clock}
                    colorClass="bg-amber-50 text-amber-700"
                />
                <KPICard
                    title="Validated (30d)"
                    value={kpis.validations_processed_30d ?? 0}
                    delta={deltas.validations_processed}
                    deltaLabel="vs prior 30d"
                    subtitle={`Validated today: ${kpis.validated_today ?? 0}`}
                    icon={CheckCircle}
                    colorClass="bg-green-50 text-green-700"
                />
                <KPICard
                    title="Pass Rate (30d)"
                    value={kpis.pass_rate ?? 0}
                    delta={deltas.pass_rate}
                    deltaLabel="vs prior 30d"
                    subtitle={`Rejection rate: ${kpis.rejection_rate ?? 0}%`}
                    icon={Percent}
                    colorClass="bg-sky-50 text-sky-700"
                    isPercent={true}
                />
                <KPICard
                    title="Avg Turnaround"
                    value={kpis.avg_turnaround_hours != null ? kpis.avg_turnaround_hours : '—'}
                    suffix={kpis.avg_turnaround_hours != null ? 'h' : undefined}
                    delta={deltas.avg_turnaround_hours}
                    deltaLabel="vs prior 30d"
                    invertDelta={true}
                    subtitle={`Swine validated (30d): ${(kpis.total_volume ?? 0).toLocaleString()}`}
                    icon={Truck}
                    colorClass="bg-stone-50 text-stone-700"
                />
            </div>

            {/* Main Content Area: Workload & Movement */}
            <div className="space-y-8">
                {/* Daily Approved vs Rejected Chart */}
                <div className="bg-stone-50 border border-stone-200 p-6 md:p-8 rounded-xl shadow-xs">
                    <div className="mb-6 border-l-4 border-green-700 pl-4 space-y-1">
                        <p className="text-[10px] font-black uppercase tracking-widest text-stone-500 leading-none">Validation Outcomes (14d)</p>
                        <h2 className="text-xl md:text-2xl font-black text-stone-800 uppercase tracking-tighter leading-tight">Daily Approved vs. Rejected</h2>
                    </div>
                    <div className="bg-white p-5 border border-stone-100 rounded-lg">
                        <MultiSeriesBarChart
                            data={charts.validation_outcome_trend}
                            xKey="date"
                            stacked={true}
                            height={280}
                            series={[
                                { key: 'approved', label: 'Approved', color: '#15803d' },
                                { key: 'rejected', label: 'Rejected', color: '#b91c1c' },
                            ]}
                        />
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.validation_history}
                            isLoading={isInsightLoading}
                        />
                    </div>
                </div>

                {/* SLA Compliance, Rejection Causes & Corridors */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* SLA Turnaround Distribution */}
                    <div className="bg-stone-50 border border-stone-200 p-6 rounded-xl shadow-xs">
                        <div className="mb-6 border-l-4 border-sky-600 pl-4 space-y-1">
                            <p className="text-[10px] font-black uppercase tracking-widest text-stone-500 leading-none">SLA Compliance (30d)</p>
                            <h3 className="text-lg font-black uppercase tracking-tighter text-stone-800">Turnaround Time Buckets</h3>
                        </div>
                        <div className="bg-white p-5 border border-stone-100 rounded-lg">
                            <BarChartComponent
                                data={charts.turnaround_buckets}
                                xKey="bucket"
                                yKey="count"
                                height={240}
                                barColor="#0284c7"
                            />
                            <ChartTakeaway
                                takeaway={insightData?.chart_insights?.turnaround_buckets}
                                isLoading={isInsightLoading}
                            />
                        </div>
                    </div>

                    {/* Rejection Root Causes (Horizontal Ranked) */}
                    <div className="bg-stone-50 border border-stone-200 p-6 rounded-xl shadow-xs">
                        <div className="mb-6 border-l-4 border-red-700 pl-4 space-y-1">
                            <p className="text-[10px] font-black uppercase tracking-widest text-stone-500 leading-none">Failure Analysis (30d)</p>
                            <h3 className="text-lg font-black uppercase tracking-tighter text-stone-800">Rejection Root Causes</h3>
                        </div>
                        <div className="bg-white p-5 border border-stone-100 rounded-lg">
                            <HorizontalBarChart
                                data={charts.rejection_reasons}
                                labelKey="reason"
                                valueKey="count"
                                height={240}
                                barColor="#b91c1c"
                                yAxisWidth={165}
                            />
                            <ChartTakeaway
                                takeaway={insightData?.chart_insights?.rejection_reasons}
                                isLoading={isInsightLoading}
                            />
                        </div>
                    </div>

                    {/* Top Origin -> Destination Corridors */}
                    <div className="bg-stone-50 border border-stone-200 p-6 rounded-xl shadow-xs lg:col-span-2">
                        <div className="mb-6 border-l-4 border-green-700 pl-4 space-y-1">
                            <p className="text-[10px] font-black uppercase tracking-widest text-stone-500 leading-none">Route Traceability (30d)</p>
                            <h3 className="text-lg font-black uppercase tracking-tighter text-stone-800">Top Origin → Destination Corridors (Swine Heads)</h3>
                        </div>
                        <div className="bg-white p-5 border border-stone-100 rounded-lg">
                            <HorizontalBarChart
                                data={charts.top_corridors}
                                labelKey="corridor"
                                valueKey="count"
                                height={260}
                                barColor="#15803d"
                                yAxisWidth={200}
                            />
                            <ChartTakeaway
                                takeaway={insightData?.chart_insights?.top_corridors}
                                isLoading={isInsightLoading}
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <ScrollToTopButton />
        </LoadingLayout>
    );
};

export default OpvDashboard;
