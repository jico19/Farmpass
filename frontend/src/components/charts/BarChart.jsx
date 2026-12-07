import Skeleton from 'react-loading-skeleton';
import { useContentLoading } from '../ui/loadingContext';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Cell,
} from 'recharts';
import { ChartEmptyState, ChartTooltip } from './chartUtils';
import {
    CHART_PALETTE,
    formatChartDate,
    formatCompactNumber,
    useChartMotion,
} from './chartHelpers';

/**
 * Responsive Bar Chart with unified tooltip, subtle top-corner rounding,
 * and reduced-motion-aware entrance animation.
 */
const BarChartComponent = ({
    data = [],
    xKey = 'date',
    yKey = 'count',
    height = 300,
    barColor = '#15803d',
    multiColor = false,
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

    if (!data || data.length === 0) {
        return <ChartEmptyState height={height} />;
    }

    return (
        <div className="w-full min-w-0" style={{ height }}>
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e7e5e4" />
                    <XAxis
                        dataKey={xKey}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#78716c', fontWeight: 600 }}
                        tickFormatter={formatChartDate}
                        height={22}
                        dy={4}
                    />
                    <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#78716c', fontWeight: 600 }}
                        tickFormatter={formatCompactNumber}
                        width={36}
                    />
                    <Tooltip
                        cursor={{ fill: 'rgba(120, 113, 108, 0.08)', radius: 4 }}
                        content={<ChartTooltip labelFormatter={formatChartDate} />}
                    />
                    <Bar
                        dataKey={yKey}
                        fill={barColor}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={48}
                        isAnimationActive={motion.isAnimationActive}
                        animationDuration={motion.animationDuration}
                        animationEasing={motion.animationEasing}
                    >
                        {data.map((entry, index) => (
                            <Cell
                                key={`cell-${index}`}
                                fill={
                                    entry.fill ||
                                    (multiColor ? CHART_PALETTE[index % CHART_PALETTE.length] : barColor)
                                }
                            />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
};

export default BarChartComponent;
