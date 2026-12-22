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
    formatCompactNumber,
    useChartMotion,
} from './chartHelpers';

/**
 * Responsive Horizontal Bar Chart for ranked labels (corridors, stages,
 * rejection causes, destinations, top raisers) so long labels stay readable.
 */
const HorizontalBarChart = ({
    data = [],
    labelKey = 'name',
    valueKey = 'count',
    height = 250,
    minHeight,
    barColor = '#15803d',
    multiColor = false,
    yAxisWidth = 135,
    tickFontSize = 10,
    maxBarSize = 26,
    tooltipContent,
    valueLabel,
}) => {
    const isLoading = useContentLoading();
    const motion = useChartMotion(600);
    const fillAvailable = height === '100%';
    const numericFallbackHeight = typeof minHeight === 'number' ? minHeight : (typeof height === 'number' ? height : 250);
    const containerStyle = fillAvailable
        ? { height: '100%', minHeight: numericFallbackHeight }
        : { height };

    if (isLoading) {
        return (
            <div className="w-full min-w-0 flex-1" style={containerStyle} aria-hidden="true">
                <Skeleton height={numericFallbackHeight} containerClassName="block w-full leading-none" />
            </div>
        );
    }

    if (!data || data.length === 0) {
        return <ChartEmptyState height={numericFallbackHeight} />;
    }

    const truncateLabel = (val) => {
        const str = String(val ?? '');
        return str.length > 24 ? `${str.slice(0, 22)}…` : str;
    };

    return (
        <div className={`w-full min-w-0${fillAvailable ? ' flex-1' : ''}`} style={containerStyle}>
            <ResponsiveContainer width="100%" height="100%">
                <BarChart
                    data={data}
                    layout="vertical"
                    margin={{ top: 6, right: 18, left: 4, bottom: 2 }}
                >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e7e5e4" />
                    <XAxis
                        type="number"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: tickFontSize, fill: '#78716c', fontWeight: 600 }}
                        tickFormatter={formatCompactNumber}
                    />
                    <YAxis
                        type="category"
                        dataKey={labelKey}
                        axisLine={false}
                        tickLine={false}
                        width={yAxisWidth}
                        tick={{ fontSize: tickFontSize, fill: '#44403c', fontWeight: 600 }}
                        tickFormatter={truncateLabel}
                    />
                    <Tooltip
                        cursor={{ fill: 'rgba(120, 113, 108, 0.08)', radius: 4 }}
                        content={tooltipContent || <ChartTooltip />}
                    />
                    <Bar
                        dataKey={valueKey}
                        name={valueLabel || valueKey}
                        fill={barColor}
                        radius={[0, 4, 4, 0]}
                        maxBarSize={maxBarSize}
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

export default HorizontalBarChart;
