import Skeleton from 'react-loading-skeleton';
import { useContentLoading } from '../ui/loadingContext';
import {
    PieChart,
    Pie,
    Cell,
    Tooltip,
    ResponsiveContainer,
    Legend,
} from 'recharts';
import { ChartEmptyState, ChartTooltip } from './chartUtils';
import { CHART_PALETTE, useChartMotion } from './chartHelpers';

/**
 * Responsive Donut Chart with center total readout, rounded slice corners,
 * bottom legend for mobile compatibility, and reduced-motion-aware animation.
 */
const PieChartComponent = ({
    data = [],
    nameKey = 'status',
    valueKey = 'count',
    height = 400,
    centerLabel = 'Total',
}) => {
    const isLoading = useContentLoading();
    const motion = useChartMotion(650);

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

    const total = data.reduce((sum, item) => sum + (Number(item[valueKey]) || 0), 0);
    const isMediumOrSmall = typeof height === 'number' && height <= 280;

    return (
        <div className="w-full min-w-0 relative" style={{ height: height || 400 }}>
            {/* Center total readout aligned with cy="44%" */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 flex flex-col items-center justify-center"
                style={{ top: isMediumOrSmall ? '42%' : '44%', transform: 'translateY(-50%)' }}
            >
                <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">
                    {centerLabel}
                </span>
                <span className={`${isMediumOrSmall ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'} font-bold tabular-nums text-stone-900 leading-tight mt-0.5`}>
                    {total.toLocaleString()}
                </span>
            </div>

            <ResponsiveContainer width="100%" height="100%">
                <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
                    <Pie
                        data={data}
                        cx="50%"
                        cy={isMediumOrSmall ? '42%' : '44%'}
                        innerRadius={isMediumOrSmall ? 54 : 66}
                        outerRadius={isMediumOrSmall ? 80 : 96}
                        paddingAngle={3}
                        cornerRadius={4}
                        dataKey={valueKey}
                        nameKey={nameKey}
                        stroke="none"
                        isAnimationActive={motion.isAnimationActive}
                        animationDuration={motion.animationDuration}
                        animationEasing={motion.animationEasing}
                    >
                        {data.map((entry, index) => (
                            <Cell
                                key={`cell-${index}`}
                                fill={entry.fill || CHART_PALETTE[index % CHART_PALETTE.length]}
                            />
                        ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                    <Legend
                        layout="horizontal"
                        verticalAlign="bottom"
                        align="center"
                        wrapperStyle={{
                            paddingTop: isMediumOrSmall ? '4px' : '16px',
                            fontSize: '11px',
                            fontWeight: 600,
                            color: '#57534e',
                        }}
                        iconType="circle"
                        iconSize={8}
                    />
                </PieChart>
            </ResponsiveContainer>
        </div>
    );
};

export default PieChartComponent;
