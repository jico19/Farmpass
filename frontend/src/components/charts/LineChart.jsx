import { useId } from 'react';
import Skeleton from 'react-loading-skeleton';
import { useContentLoading } from '../ui/loadingContext';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';
import { ChartEmptyState, ChartTooltip } from './chartUtils';
import {
    formatChartDate,
    formatCompactNumber,
    useChartMotion,
} from './chartHelpers';

/**
 * Responsive Line/Area Chart with subtle gradient fill, unified tooltip,
 * and reduced-motion-aware draw animation.
 */
const LineChartComponent = ({
    data = [],
    xKey = 'date',
    yKey = 'count',
    height = 350,
    lineColor = '#15803d',
    showGrid = true,
    showArea = true,
}) => {
    const isLoading = useContentLoading();
    const motion = useChartMotion(650);
    const gradientId = useId();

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
        <div className="w-full min-w-0" style={{ height: height || 350 }}>
            <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 8, right: 10, left: -14, bottom: 0 }}>
                    <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={lineColor} stopOpacity={showArea ? 0.16 : 0} />
                            <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
                        </linearGradient>
                    </defs>

                    {showGrid && (
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e7e5e4" />
                    )}

                    <XAxis
                        dataKey={xKey}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#78716c', fontWeight: 600 }}
                        tickFormatter={formatChartDate}
                        minTickGap={40}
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
                        cursor={{ stroke: '#d6d3d1', strokeWidth: 1.5, strokeDasharray: '3 3' }}
                        content={<ChartTooltip labelFormatter={formatChartDate} />}
                    />

                    <Area
                        type="monotone"
                        dataKey={yKey}
                        stroke={lineColor}
                        strokeWidth={2.5}
                        fill={`url(#${gradientId})`}
                        dot={false}
                        activeDot={{ r: 5, fill: lineColor, stroke: '#ffffff', strokeWidth: 2 }}
                        isAnimationActive={motion.isAnimationActive}
                        animationDuration={motion.animationDuration}
                        animationEasing={motion.animationEasing}
                    />
                </AreaChart>
            </ResponsiveContainer>
        </div>
    );
};

export default LineChartComponent;
