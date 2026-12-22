import LoadingLayout from '../../../components/ui/LoadingLayout';
import {
    CreditCard,
    AlertCircle,
    Truck,
    CheckCircle2
} from 'lucide-react';
import KPICard from '../../../components/ui/KPICard';
import { useGetAgriDashboard, useGetDashboardInsights } from '../../../hooks/useDashboard';
import MultiSeriesBarChart from '../../../components/charts/MultiSeriesBarChart';
import HorizontalBarChart from '../../../components/charts/HorizontalBarChart';
import ChartTakeaway from '../../../components/ui/ChartTakeaway';
import { formatDate } from '../../../lib/utils';


/**
 * Custom tooltip for Top Destination Municipalities bar chart.
 * Shows pigs shipped (heads), % share of 30d volume, and permit count.
 */
const DestinationMunicipalityTooltip = ({ active, payload }) => {
    if (!active || !payload || payload.length === 0) return null;
    const item = payload[0]?.payload;
    if (!item) return null;

    const dotColor = item.fill || '#0284c7';
    const scopeLabel = item.is_others
        ? 'Remaining Destinations'
        : item.is_local
            ? 'Inside Sariaya'
            : 'Outside Sariaya';

    return (
        <div className="rounded-lg border border-stone-200 bg-white/95 backdrop-blur-xs px-3 py-2 shadow-md text-xs min-w-[180px]">
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                {scopeLabel}
            </p>
            <p className="text-xs font-black text-stone-900 mb-1.5">{item.name}</p>
            <div className="space-y-1">
                <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-stone-600 font-medium">
                        <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: dotColor }}
                        />
                        Pigs Shipped
                    </span>
                    <span className="font-bold tabular-nums text-stone-900">
                        {Number(item.count || 0).toLocaleString()} heads
                    </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <span className="text-stone-500 font-medium">Share of 30d</span>
                    <span className="font-bold tabular-nums text-stone-800">
                        {item.share_pct ?? 0}%
                    </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <span className="text-stone-500 font-medium">Released Permits</span>
                    <span className="font-bold tabular-nums text-stone-800">
                        {Number(item.permits || 0).toLocaleString()}
                    </span>
                </div>
            </div>
        </div>
    );
};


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

    const { kpis = {}, deltas = {}, charts = {} } = metrics || {};
    const topDestMunicipalities = charts.top_destination_municipalities || [];
    const hasOthersDestination = topDestMunicipalities.some((item) => item.is_others);
    const formatHours = (h) => (h == null ? null : h >= 48 ? `${(h / 24).toFixed(1)}d` : `${h}h`);
    const oldestAgri = formatHours(kpis.oldest_pending_agri_hours);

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
                        <p className="text-xs font-black text-stone-900 uppercase mt-0.5">{formatDate(new Date())}</p>
                    </div>
                </div>
            </div>

            {/* KPI Grid with subtle stagger entrance */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                    <KPICard
                        title="Needs Attention"
                        value={kpis.pending_agri_review ?? 0}
                        subtitle={
                            oldestAgri
                                ? `Oldest: ${oldestAgri} · At OPV: ${kpis.currently_at_opv ?? 0}`
                                : `At OPV: ${kpis.currently_at_opv ?? 0} · Pay: ${kpis.awaiting_payment ?? 0}`
                        }
                        icon={AlertCircle}
                        colorClass="bg-red-50 text-red-600"
                    />
                </div>
                <div>
                    <KPICard
                        title="Permits Released (30d)"
                        value={kpis.permits_released_30d ?? 0}
                        delta={deltas.permits_released}
                        deltaLabel="vs last 30d"
                        subtitle={`OPV cleared: ${kpis.opv_validated ?? 0} · Waiting for pay: ${kpis.awaiting_payment ?? 0}`}
                        icon={CheckCircle2}
                        colorClass="bg-green-50 text-green-700"
                    />
                </div>
                <div>
                    <KPICard
                        title="Pigs Shipped (30d)"
                        value={(kpis.swine_shipped_30d ?? 0).toLocaleString()}
                        delta={deltas.swine_shipped}
                        deltaLabel="vs last 30d"
                        subtitle={`Registered pigs: ${(kpis.total_pigs_registered ?? 0).toLocaleString()}`}
                        icon={Truck}
                        colorClass="bg-blue-50 text-blue-600"
                    />
                </div>
                <div>
                    <KPICard
                        title="Revenue Collected (30d)"
                        value={Number(kpis.revenue_30d || 0).toLocaleString()}
                        prefix="₱"
                        delta={deltas.revenue_php}
                        deltaLabel="vs last 30d"
                        subtitle={`${kpis.digital_payment_share_pct ?? 0}% digital payments`}
                        icon={CreditCard}
                        colorClass="bg-amber-50 text-amber-600"
                    />
                </div>
            </div>

            {/* Main Visual Data Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                {/* Barangay Outflow Pressure: Stock vs 30d Shipped */}
                <div className="xl:col-span-2 bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 border-l-4 border-green-700 pl-3">
                        <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Barangay Pig Supply</p>
                        <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Registered Pigs vs. 30-Day Shipped</h2>
                        <p className="text-xs text-stone-500 mt-0.5">
                            Census: {formatDate(metrics?.census?.date, { fallback: 'No data' })} · Coverage: {metrics?.census?.coverage?.observed_barangays || 0} of {metrics?.census?.coverage?.total_barangays || 0} barangays.
                        </p>
                    </div>
                    <MultiSeriesBarChart
                        data={charts.stock_vs_outflow}
                        xKey="name"
                        formatX={false}
                        height={240}
                        series={[
                            { key: 'stock', label: 'Registered Pigs', color: '#15803d' },
                            { key: 'shipped', label: '30d Shipped', color: '#f59e0b' },
                        ]}
                    />
                    <div className="mt-auto pt-2.5">
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.density_trend}
                            isLoading={isInsightLoading}
                            className="mt-0"
                        />
                    </div>
                </div>

                {/* Workflow Bottlenecks & Wait Time */}
                <div className="bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 border-l-4 border-stone-800 pl-3">
                        <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Waiting Queue</p>
                        <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Pending Applications by Stage</h2>
                        <p className="text-xs text-stone-500 mt-0.5">Active applications waiting per stage with average wait time.</p>
                    </div>
                    <HorizontalBarChart
                        data={charts.stage_bottlenecks}
                        labelKey="stage"
                        valueKey="count"
                        height={240}
                        barColor="#44403c"
                        yAxisWidth={150}
                    />
                    <div className="mt-auto pt-2.5">
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.status_distribution}
                            isLoading={isInsightLoading}
                            className="mt-0"
                        />
                    </div>
                </div>

                {/* Top Destination Municipalities (30d Released Pigs) */}
                <div className="xl:col-span-2 bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                        <div className="border-l-4 border-sky-600 pl-3">
                            <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Shipping Destinations</p>
                            <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Top Destination Municipalities (30d)</h2>
                            <p className="text-xs text-stone-500 mt-0.5">
                                Released pigs shipped in the last 30 days, ranked by destination municipality.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-stone-600 pl-3 sm:pl-0">
                            <span className="inline-flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-xs bg-green-700" aria-hidden="true" />
                                Inside Sariaya
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-xs bg-sky-600" aria-hidden="true" />
                                Outside Sariaya
                            </span>
                            {hasOthersDestination && (
                                <span className="inline-flex items-center gap-1.5">
                                    <span className="w-2.5 h-2.5 rounded-xs bg-stone-400" aria-hidden="true" />
                                    Others
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="flex-1 flex flex-col min-h-[320px]">
                        <HorizontalBarChart
                            data={topDestMunicipalities}
                            labelKey="name"
                            valueKey="count"
                            valueLabel="Pigs Shipped"
                            height="100%"
                            minHeight={320}
                            barColor="#0284c7"
                            yAxisWidth={165}
                            tickFontSize={12}
                            maxBarSize={32}
                            tooltipContent={<DestinationMunicipalityTooltip />}
                        />
                    </div>
                    <div className="pt-2.5">
                        <ChartTakeaway
                            takeaway={insightData?.chart_insights?.top_destination_municipalities}
                            isLoading={isInsightLoading}
                            className="mt-0"
                        />
                    </div>
                </div>

                {/* Revenue by Channel: Digital vs OTC */}
                <div className="bg-white border border-stone-200 p-4 rounded-xl shadow-xs flex flex-col">
                    <div className="mb-2.5 border-l-4 border-amber-500 pl-3">
                        <p className="text-[10px] font-black uppercase text-stone-400 tracking-widest">Payment Type</p>
                        <h2 className="text-base md:text-lg font-black text-stone-900 uppercase">Payments: Online vs. Cash (PHP)</h2>
                    </div>
                    <MultiSeriesBarChart
                        data={charts.revenue_by_channel}
                        xKey="date"
                        stacked={true}
                        height={230}
                        series={[
                            { key: 'digital', label: 'Online Payments', color: '#0284c7' },
                            { key: 'otc', label: 'Cash / Other', color: '#f59e0b' },
                        ]}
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
