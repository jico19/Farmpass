import Skeleton from 'react-loading-skeleton';
import { useContentLoading } from '../ui/loadingContext';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    ResponsiveContainer,
} from 'recharts';
import { ChartEmptyState, ChartTooltip } from './chartUtils';
import {
    formatChartDate,
    formatCompactNumber,
    useChartMotion,
} from './chartHelpers';

/**
 * Responsive Grouped or Stacked Multi-Series Bar Chart.
 * series: [{ key: string, label: string, color: string }]
 */
const MultiSeriesBarChart = ({
    data = [],
    xKey = 'date',
    series = [],
    height = 260,
    stacked = false,
    formatX = true,
}) => {
    const isLoading = useContentLoading();
    const motion = useChartMotion(600);

    if (isLoading) {
        return (
            <div className="w-full min-w-0" style={{ height }} aria-hidden="true">
                <Skeleton height={height} containerClassName="block w-full leading-none" />
            </div>
        );
    }

    if (!data || data.length === 0 || !series.length) {
        return <ChartEmptyState height={height} />;
    }

    const tickFmt = formatX ? formatChartDate : (v) => v;

    return (
        <div className="w-full min-w-0" style={{ height }}>
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e7e5e4" />
                    <XAxis
                        dataKey={xKey}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#78716c', fontWeight: 600 }}
                        tickFormatter={tickFmt}
                        height={24}
                        dy={4}
                    />
                    <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#78716c', fontWeight: 600 }}
                        tickFormatter={formatCompactNumber}
                        width={40}
                    />
                    <Tooltip
                        cursor={{ fill: 'rgba(120, 113, 108, 0.08)', radius: 4 }}
                        content={<ChartTooltip labelFormatter={tickFmt} />}
                    />
                    <Legend
                        iconType="circle"
                        iconSize={8}
                        wrapperStyle={{ fontSize: '11px', fontWeight: 600, color: '#57534e', paddingTop: '6px' }}
                    />
                    {series.map((s, idx) => (
                        <Bar
                            key={s.key}
                            dataKey={s.key}
                            name={s.label}
                            fill={s.color}
                            stackId={stacked ? 'stack' : undefined}
                            radius={
                                stacked
                                    ? idx === series.length - 1
                                        ? [4, 4, 0, 0]
                                        : [0, 0, 0, 0]
                                    : [4, 4, 0, 0]
                            }
                            maxBarSize={36}
                            isAnimationActive={motion.isAnimationActive}
                            animationDuration={motion.animationDuration}
                            animationEasing={motion.animationEasing}
                        />
                    ))}
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};

export default MultiSeriesBarChart;
