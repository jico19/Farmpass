import LoadingLayout from '../../../components/ui/LoadingLayout';
import useAuthStore from '../../../store/authStore';
import KPICard from '../../../components/ui/KPICard';
import BarChartComponent from '../../../components/charts/BarChart';
import MultiSeriesBarChart from '../../../components/charts/MultiSeriesBarChart';
import HorizontalBarChart from '../../../components/charts/HorizontalBarChart';
import {
    Activity,
    TrendingUp,
    FileText,
    Truck,
    ArrowRight,
    MapPin,
    Shield,
    UploadCloud,
    History
} from 'lucide-react';
import { Link } from 'react-router-dom';
import ChartTakeaway from '../../../components/ui/ChartTakeaway';
import { useGetBarangayDashboard, useGetDashboardInsights } from '../../../hooks/useDashboard';
import DataTable from '../../../components/ui/DataTable';
import { formatDate } from '../../../lib/utils';

const BarangayDashboard = () => {
    const { user } = useAuthStore();
    const { data: metrics, isLoading: isPageLoading, isError: hasLoadError, refetch: handleRetryAll } = useGetBarangayDashboard();
    const { data: insightData, isLoading: isInsightLoading } = useGetDashboardInsights('Barangay');

    const { kpis = {}, deltas = {}, census = {}, charts = {} } = metrics || {};
    const recentSurveys = metrics?.recent_surveys || [];
    const stageChartData = charts.stage_breakdown || [];
    const stockOutflowData = charts.stock_vs_outflow_history || [];
    const topRaisersData = charts.top_raisers || [];

    return (
        <LoadingLayout loading={isPageLoading}>
        <div className="p-4 md:p-8 space-y-8 bg-stone-50/50 min-h-full">
            {hasLoadError && (
                <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs font-bold text-red-700">
                        Could not load barangay census data. Check your internet connection and try again.
                    </p>
                    <button
                        type="button"
                        onClick={handleRetryAll}
                        className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors"
                    >
                        Try Again
                    </button>
                </div>
            )}

            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-stone-200 pb-6 gap-4">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-500">Barangay Official Panel</p>
                    <h1 className="text-2xl md:text-3xl font-black text-stone-800 uppercase tracking-tighter mt-1">Hello, {user?.first_name || 'Official'}</h1>
                </div>
                <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-4 py-2 text-green-800">
                        <MapPin size={16} aria-hidden="true" />
                        <span className="text-xs font-black uppercase tracking-wider">{user?.barangay_name || 'Sariaya Barangay'}</span>
                    </div>
                </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KPICard
                    title="Registered Swine"
                    value={kpis.total_pigs != null ? kpis.total_pigs.toLocaleString() : 'No data'}
                    delta={deltas.total_pigs_qoq}
                    deltaLabel="vs prior qtr"
                    subtitle={
                        census.date
                            ? `Census: ${formatDate(census.date)} · ${census.raiser_count ?? 0} raisers`
                            : 'Awaiting census'
                    }
                    icon={Activity}
                    colorClass="bg-white text-stone-800 border-stone-200"
                />
                <KPICard
                    title="Breeding Herd"
                    value={kpis.breeder_share_pct != null ? kpis.breeder_share_pct : '—'}
                    isPercent={kpis.breeder_share_pct != null}
                    subtitle={`Sows: ${kpis.inahin ?? 0} · Boars: ${kpis.barako ?? 0}`}
                    icon={Shield}
                    colorClass="bg-sky-50 text-sky-700 border-sky-200"
                />
                <KPICard
                    title="Originating Permits (30d)"
                    value={kpis.permits_originating_30d ?? 0}
                    delta={deltas.permits_originating}
                    deltaLabel="vs prior 30d"
                    subtitle={`${(kpis.pigs_shipped_30d ?? 0).toLocaleString()} heads shipped`}
                    icon={Truck}
                    colorClass="bg-green-50 text-green-700 border-green-200"
                />
                <KPICard
                    title="Shipped vs. Registered Pigs (30d)"
                    value={kpis.outflow_to_stock_pct != null ? kpis.outflow_to_stock_pct : '—'}
                    isPercent={kpis.outflow_to_stock_pct != null}
                    subtitle={`Density: ${kpis.density_level || 'No data'}`}
                    icon={TrendingUp}
                    colorClass={`${
                        kpis.density_level === 'Very High' || kpis.density_level === 'High'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                />
            </div>

            {/* Visual Charts Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Distribution Chart */}
                <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-6 flex flex-col">
                    <div className="mb-6 border-l-4 border-green-700 pl-4">
                        <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Pig Types: Breeders vs. Market Pigs</h2>
                        <p className="text-xs text-stone-500 font-medium mt-0.5">Blue = breeding pigs (Inahin, Barako); Green = market pigs in {user?.barangay_name}.</p>
                    </div>
                    <div className="flex-1 min-h-[250px] bg-white border border-stone-100 rounded-lg p-4">
                        {isPageLoading || (kpis.total_pigs || 0) > 0 ? (
                            <>
                                <BarChartComponent
                                    data={stageChartData}
                                    xKey="type"
                                    yKey="count"
                                    height={250}
                                    barColor="#15803d"
                                />
                                <ChartTakeaway
                                    takeaway={insightData?.chart_insights?.density_trend}
                                    isLoading={isInsightLoading}
                                />
                            </>
                        ) : (
                            <div className="flex flex-col items-center justify-center h-full text-stone-500 py-12">
                                <Activity size={48} className="mb-2 text-stone-400" />
                                <p className="text-xs font-black uppercase tracking-wider">{census.has_observations ? 'No pigs recorded in this census' : 'No observations in this census quarter'}</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Quarterly Stock vs Outflow Comparison */}
                <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-6 flex flex-col">
                    <div className="mb-6 border-l-4 border-amber-500 pl-4">
                        <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Quarterly Pigs vs. Shipped Out</h2>
                        <p className="text-xs text-stone-500 font-medium mt-0.5">Compares survey pig counts against shipped pigs each quarter.</p>
                    </div>
                    <div className="flex-1 min-h-[250px] bg-white border border-stone-100 rounded-lg p-4">
                        {isPageLoading || stockOutflowData.length > 0 ? (
                            <>
                                <MultiSeriesBarChart
                                    data={stockOutflowData}
                                    xKey="date"
                                    formatX={false}
                                    height={250}
                                    series={[
                                        { key: 'stock', label: 'Registered Pigs', color: '#15803d' },
                                        { key: 'outflow', label: 'Pigs Shipped', color: '#f59e0b' },
                                    ]}
                                />
                                <ChartTakeaway
                                    takeaway={insightData?.chart_insights?.survey_velocity}
                                    isLoading={isInsightLoading}
                                />
                            </>
                        ) : (
                            <div className="flex flex-col items-center justify-center h-full text-stone-500 py-12">
                                <TrendingUp size={48} className="mb-2 text-stone-400" />
                                <p className="text-xs font-black uppercase tracking-wider">No historical data to display comparison</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Top Local Hog Raisers (Herd Concentration) */}
                <div className="lg:col-span-2 bg-white border border-stone-200 rounded-xl shadow-xs p-6 flex flex-col">
                    <div className="mb-6 border-l-4 border-sky-600 pl-4">
                        <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Top Local Hog Raisers (Current Quarter)</h2>
                        <p className="text-xs text-stone-500 font-medium mt-0.5">Shows which hog raisers hold the most pigs in {user?.barangay_name}.</p>
                    </div>
                    <div className="bg-white border border-stone-100 rounded-lg p-4">
                        <HorizontalBarChart
                            data={topRaisersData}
                            labelKey="name"
                            valueKey="count"
                            height={220}
                            barColor="#0284c7"
                            yAxisWidth={155}
                        />
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.top_raisers}
                            isLoading={isInsightLoading}
                        />
                    </div>
                </div>
            </div>

            {/* Recent Submissions Table & Quick Actions */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Recent Submissions Detailed Table */}
                <div className="lg:col-span-2 bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden flex flex-col">
                    <div className="px-6 py-4 border-b border-stone-200 bg-stone-50/50 flex justify-between items-center">
                        <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight">Recent Detailed Survey Logs</h2>
                        <Link to="/barangay/hog-surveys/" className="text-[10px] font-black text-green-700 uppercase tracking-widest flex items-center gap-1 hover:underline">
                            Manage All <ArrowRight size={12} />
                        </Link>
                    </div>
                    
                    <DataTable
                        columns={[
                            {
                                header: "Survey Date",
                                render: (s) => <span className="font-bold">{formatDate(s.survey_date)}</span>,
                            },
                            {
                                header: "Inahin (Sow)",
                                align: "center",
                                accessor: "inahin",
                            },
                            {
                                header: "Barako (Boar)",
                                align: "center",
                                accessor: "barako",
                            },
                            {
                                header: "Grow-Out Stage",
                                align: "center",
                                render: (s) => (s.starter + s.grower + s.fattener + s.bulaw),
                            },
                            {
                                header: "Total Pigs",
                                align: "center",
                                render: (s) => (
                                    <span className="font-black text-green-700 bg-green-50/50 px-2 py-0.5 rounded-md border border-green-200">
                                        {s.total_pigs}
                                    </span>
                                ),
                            },
                        ]}
                        data={recentSurveys.slice(0, 5)}
                        className="border-0"
                        emptyState={{
                            icon: FileText,
                            title: "No recent surveys submitted",
                            description: "Submit a hog survey to start tracking localized hog inventories."
                        }}
                    />
                </div>

                {/* Quick Management Tasks */}
                <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-6 space-y-4 h-fit">
                    <h2 className="text-sm font-black text-stone-800 uppercase tracking-tight border-b border-stone-100 pb-2">Quick Tasks</h2>
                    <div className="grid grid-cols-1 gap-2">
                        <Link 
                            to="/barangay/hog-surveys/" 
                            className="flex items-center justify-between p-3 border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors font-bold text-xs uppercase text-stone-700"
                        >
                            <span className="flex items-center gap-2"><UploadCloud size={16} className="text-green-700" /> Collect / Add Survey</span>
                            <ArrowRight size={14} />
                        </Link>
                        <Link 
                            to="/barangay/audit-logs/" 
                            className="flex items-center justify-between p-3 border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors font-bold text-xs uppercase text-stone-700"
                        >
                            <span className="flex items-center gap-2"><History size={16} className="text-amber-600" /> View Submission Logs</span>
                            <ArrowRight size={14} />
                        </Link>
                        <Link 
                            to="/barangay/cis-generator/" 
                            className="flex items-center justify-between p-3 border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors font-bold text-xs uppercase text-stone-700"
                        >
                            <span className="flex items-center gap-2"><FileText size={16} className="text-sky-600" /> Generate CIS Form</span>
                            <ArrowRight size={14} />
                        </Link>
                    </div>
                </div>
            </div>
        </div>
        </LoadingLayout>
    );
};

export default BarangayDashboard;
