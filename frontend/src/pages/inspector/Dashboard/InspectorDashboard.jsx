import LoadingLayout from '../../../components/ui/LoadingLayout';
import { Link } from "react-router-dom";
import {
    Scan,
    Calendar,
    ShieldCheck,
    QrCode,
    History,
    ArrowRight,
    MapPin,
    Truck,
    Clock
} from "lucide-react";
import { useGetInspectorDashboard, useGetDashboardInsights } from '../../../hooks/useDashboard';
import KPICard from "../../../components/ui/KPICard";
import MultiSeriesBarChart from '../../../components/charts/MultiSeriesBarChart';
import HorizontalBarChart from '../../../components/charts/HorizontalBarChart';
import LineChartComponent from '../../../components/charts/LineChart';
import ChartTakeaway from '../../../components/ui/ChartTakeaway';
import DataTable from '../../../components/ui/DataTable';

const InspectorDashboard = () => {
    const { data: metrics, isLoading, isError, refetch } = useGetInspectorDashboard();
    const { data: insightData, isLoading: isInsightLoading } = useGetDashboardInsights('Inspector');

    if (isError || (!isLoading && !metrics)) {
        return (
            <div role="alert" className="m-4 p-6 text-center bg-red-50 rounded-xl border border-red-200 space-y-3">
                <p className="text-xs font-black text-red-700 uppercase tracking-widest">
                    Could not load Inspector logs.
                </p>
                <p className="text-xs text-stone-600 font-medium">
                    Please check your network connection and try again.
                </p>
                <button
                    type="button"
                    onClick={() => refetch()}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors"
                >
                    Try Again
                </button>
            </div>
        );
    }

    const { kpis = {}, deltas = {}, charts = {} } = metrics || {};
    const recentActivity = metrics?.recent_activity || [];

    return (
        <LoadingLayout loading={isLoading}>
        <div className="mx-auto w-full max-w-5xl p-4 sm:p-6 lg:p-8 space-y-6 sm:space-y-8 bg-stone-50 min-h-screen font-sans">
            {/* Header & Quick Status */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white border border-stone-200 p-4 sm:p-6 rounded-xl shadow-xs">
                <div className="space-y-1">
                    <span className="text-[10px] font-black uppercase tracking-widest text-green-700 bg-green-50 px-2 py-0.5 rounded-md border border-green-200 inline-block">
                        Checkpoint Station
                    </span>
                    <h1 className="text-2xl sm:text-3xl font-black text-stone-900 uppercase tracking-tight">
                        Inspector Portal
                    </h1>
                    <p className="text-xs text-stone-500 font-medium">
                        Live livestock transport verification & cargo checkpoint logs
                    </p>
                </div>
                <div className="flex items-center gap-2 self-stretch sm:self-auto">
                    <div className="bg-stone-50 border border-stone-200 px-3 py-2 rounded-lg text-left sm:text-right flex-1 sm:flex-initial">
                        <span className="text-[9px] font-black uppercase tracking-wider text-stone-500 block">Duty Date</span>
                        <span className="text-xs font-black text-stone-800 font-mono">
                            {new Date().toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })}
                        </span>
                    </div>
                </div>
            </div>

            {/* Field Primary Action: Tap to Scan */}
            <div className="bg-gradient-to-r from-green-800 to-green-700 text-white rounded-xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <QrCode className="w-5 h-5 text-green-300" />
                        <h2 className="text-base sm:text-lg font-black uppercase tracking-tight text-white">
                            Verify Livestock Transport
                        </h2>
                    </div>
                    <p className="text-xs text-green-100 max-w-md">
                        Scan incoming truck QR permit to inspect animal count, origin barangay, and veterinary clearances.
                    </p>
                </div>
                <div className="flex items-center gap-2.5">
                    <Link
                        to="/inspector/scan/"
                        className="flex-1 sm:flex-initial h-12 px-6 bg-white hover:bg-stone-100 text-green-800 font-black text-xs uppercase tracking-widest rounded-lg shadow-sm flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                    >
                        <Scan size={16} /> Open Scanner
                    </Link>
                    <Link
                        to="/inspector/history/"
                        className="h-12 px-4 bg-green-800/80 hover:bg-green-900 text-white border border-green-600/40 font-bold text-xs uppercase tracking-wider rounded-lg flex items-center justify-center gap-1.5 transition-colors"
                        title="View Scan Logs"
                        aria-label="View Scan Logs"
                    >
                        <History size={16} />
                        <span className="hidden sm:inline">Logs</span>
                    </Link>
                </div>
            </div>

            {/* KPI Cards: Responsive Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <KPICard
                    title="Scans (14d)"
                    value={kpis.scans_14d ?? 0}
                    delta={deltas.scans_14d}
                    deltaLabel="vs prior 14d"
                    subtitle={`Today: ${kpis.scans_today ?? 0} · Total: ${kpis.my_total_scans ?? 0}`}
                    icon={Scan}
                    colorClass="bg-sky-50 text-sky-700"
                />
                <KPICard
                    title="Heads Inspected"
                    value={(kpis.swine_heads_inspected_14d ?? 0).toLocaleString()}
                    delta={deltas.swine_heads_inspected_14d}
                    deltaLabel="vs prior 14d"
                    subtitle={`${kpis.unique_permits_scanned_14d ?? 0} unique permit(s) (14d)`}
                    icon={Truck}
                    colorClass="bg-green-50 text-green-700"
                />
                <KPICard
                    title="Checkpoint Coverage"
                    value={kpis.checkpoint_coverage_pct != null ? kpis.checkpoint_coverage_pct : '—'}
                    isPercent={kpis.checkpoint_coverage_pct != null}
                    subtitle="14d released permits checked"
                    icon={Calendar}
                    colorClass="bg-amber-50 text-amber-700"
                />
                <KPICard
                    title="Active on Road"
                    value={kpis.total_active_permits_in_system ?? 0}
                    subtitle="Live permits currently in transit"
                    icon={ShieldCheck}
                    colorClass="bg-stone-100 text-stone-700"
                />
            </div>

            {/* Verification & Coverage Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
                <div className="bg-white border border-stone-200 p-4 sm:p-6 rounded-xl shadow-xs">
                    <div className="mb-4 border-l-3 border-green-700 pl-3">
                        <span className="text-[10px] font-black uppercase tracking-widest text-stone-500 block">Enforcement Gap (14d)</span>
                        <h2 className="text-base sm:text-lg font-black text-stone-900 uppercase tracking-tight">Daily Verified vs. Unverified Permits</h2>
                    </div>
                    <div className="w-full overflow-hidden">
                        <MultiSeriesBarChart
                            data={charts.daily_coverage}
                            xKey="date"
                            stacked={true}
                            height={240}
                            series={[
                                { key: 'verified', label: 'Verified', color: '#15803d' },
                                { key: 'unverified', label: 'Unverified', color: '#f59e0b' },
                            ]}
                        />
                    </div>
                    <ChartTakeaway
                        takeaway={insightData?.chart_insights?.activity_trend}
                        isLoading={isInsightLoading}
                    />
                </div>

                <div className="bg-white border border-stone-200 p-4 sm:p-6 rounded-xl shadow-xs">
                    <div className="mb-4 border-l-3 border-sky-600 pl-3">
                        <span className="text-[10px] font-black uppercase tracking-widest text-stone-500 block">Shift Timing</span>
                        <h2 className="text-base sm:text-lg font-black text-stone-900 uppercase tracking-tight">Peak Hauling Hours (24h)</h2>
                    </div>
                    <div className="w-full overflow-hidden">
                        <LineChartComponent
                            data={charts.peak_activity}
                            xKey="hour"
                            yKey="count"
                            height={240}
                            lineColor="#0284c7"
                        />
                    </div>
                    <ChartTakeaway
                        takeaway={insightData?.chart_insights?.peak_activity}
                        isLoading={isInsightLoading}
                    />
                </div>

                <div className="bg-white border border-stone-200 p-4 sm:p-6 rounded-xl shadow-xs lg:col-span-2">
                    <div className="mb-4 border-l-3 border-amber-500 pl-3">
                        <span className="text-[10px] font-black uppercase tracking-widest text-stone-500 block">Route Volume (14d)</span>
                        <h2 className="text-base sm:text-lg font-black text-stone-900 uppercase tracking-tight">Top Inspected Transit Corridors (Swine Heads)</h2>
                    </div>
                    <div className="w-full overflow-hidden">
                        <HorizontalBarChart
                            data={charts.top_corridors}
                            labelKey="corridor"
                            valueKey="count"
                            height={240}
                            barColor="#15803d"
                            yAxisWidth={190}
                        />
                    </div>
                    <ChartTakeaway
                        takeaway={insightData?.chart_insights?.top_corridors}
                        isLoading={isInsightLoading}
                    />
                </div>
            </div>

            {/* Recent Checkpoint Activity: Mobile Cards on Small Screens, DataTable on md+ */}
            <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-4 sm:p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                    <div className="border-l-3 border-green-700 pl-3">
                        <span className="text-[10px] font-black uppercase tracking-widest text-stone-500 block">Duty Ledger</span>
                        <h2 className="text-base sm:text-lg font-black text-stone-900 uppercase tracking-tight">Recent Cargo Inspections</h2>
                    </div>
                    <Link
                        to="/inspector/history/"
                        className="text-xs font-bold text-green-700 hover:text-green-800 flex items-center gap-1"
                    >
                        All Logs <ArrowRight size={14} />
                    </Link>
                </div>

                {/* Recent Checkpoint Activity via Universal DataTable */}
                <DataTable
                    columns={[
                        {
                            header: "Permit ID",
                            render: (log) => (
                                <span className="text-xs font-mono font-black text-stone-900 bg-stone-100 px-2 py-0.5 rounded-md border border-stone-200">
                                    {log.application_id}
                                </span>
                            ),
                        },
                        {
                            header: "Scan Timestamp",
                            render: (log) => (
                                <span className="text-xs text-stone-500 font-mono">{log.scanned_at}</span>
                            ),
                        },
                        {
                            header: "Destination",
                            render: (log) => (
                                <span className="text-xs font-bold text-stone-800 uppercase">{log.destination}</span>
                            ),
                        },
                        {
                            header: "Cargo Size",
                            align: "right",
                            render: (log) => (
                                <span className="text-xs font-black text-stone-900">{log.total_pigs} pigs</span>
                            ),
                        },
                    ]}
                    data={recentActivity}
                    minWidth="100%"
                    keyField={(log, index) => `${log.application_id}-${index}`}
                    emptyState={{
                        title: "No recent inspections recorded",
                        description: "Logs will appear automatically when permits are scanned at checkpoints."
                    }}
                    mobileRenderer={(rows) => (
                        <div className="divide-y divide-stone-100">
                            {rows.map((log, index) => (
                                <div
                                    key={`${log.application_id}-${index}`}
                                    className="p-3.5 bg-stone-50/30 space-y-2.5"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-mono font-black text-stone-900 bg-white px-2 py-0.5 rounded-md border border-stone-200">
                                            {log.application_id}
                                        </span>
                                        <span className="text-xs font-black bg-green-100 text-green-800 px-2 py-0.5 rounded-md">
                                            {log.total_pigs} pigs
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 text-xs text-stone-700">
                                        <MapPin size={13} className="text-stone-400 shrink-0" />
                                        <span className="font-bold uppercase truncate">{log.destination}</span>
                                    </div>
                                    <div className="flex items-center gap-1.5 text-[10px] font-mono text-stone-500 pt-1 border-t border-stone-200/60">
                                        <Clock size={11} className="text-stone-400 shrink-0" />
                                        <span>{log.scanned_at}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                />
            </div>
        </div>
        </LoadingLayout>
    );
};

export default InspectorDashboard;
