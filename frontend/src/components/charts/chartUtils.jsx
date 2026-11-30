import React from 'react';
import { BarChart3 } from 'lucide-react';

/**
 * Unified, crisp chart tooltip with tabular numbers and subtle elevation.
 */
export const ChartTooltip = ({ active, payload, label, labelFormatter }) => {
    if (!active || !payload || payload.length === 0) return null;

    const formattedLabel = labelFormatter ? labelFormatter(label) : label;

    return (
        <div className="rounded-lg border border-stone-200 bg-white/95 backdrop-blur-xs px-3 py-2 shadow-md text-xs">
            {formattedLabel !== undefined && formattedLabel !== '' && (
                <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400 mb-1">
                    {formattedLabel}
                </p>
            )}
            <div className="space-y-1">
                {payload.map((entry, idx) => {
                    const dotColor = entry.color || entry.payload?.fill || '#15803d';
                    const rawValue = entry.value;
                    const displayValue =
                        typeof rawValue === 'number' ? rawValue.toLocaleString() : rawValue;
                    return (
                        <div key={`${entry.name}-${idx}`} className="flex items-center justify-between gap-4">
                            <span className="flex items-center gap-1.5 text-stone-600 font-medium capitalize">
                                <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: dotColor }}
                                />
                                {entry.name}
                            </span>
                            <span className="font-bold tabular-nums text-stone-900">
                                {displayValue}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

/**
 * Clean empty state when a chart receives no data points.
 */
export const ChartEmptyState = ({ height = 300, message = 'No data available yet' }) => (
    <div
        className="w-full flex flex-col items-center justify-center rounded-lg border border-dashed border-stone-200 bg-stone-50/60 text-stone-400 gap-2"
        style={{ height }}
    >
        <BarChart3 className="w-5 h-5 text-stone-300" strokeWidth={1.75} />
        <p className="text-xs font-medium text-stone-500">{message}</p>
    </div>
);
