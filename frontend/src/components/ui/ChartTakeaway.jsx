import Skeleton from 'react-loading-skeleton';
import React from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * ChartTakeaway Component
 * Provides a high-signal, non-obvious diagnostic translation of a chart for operators and farmers.
 */
const ChartTakeaway = ({ takeaway, isLoading = false, className = '' }) => {
    if (!takeaway && !isLoading) {
        return null;
    }

    const isObject = typeof takeaway === 'object' && takeaway !== null;
    const category = isObject ? (takeaway.category || 'OPERATIONAL TAKEAWAY') : 'OPERATIONAL TAKEAWAY';
    const title = isObject ? takeaway.title : null;
    const insight = isObject ? (takeaway.insight || takeaway.text || '') : takeaway;
    const action = isObject ? takeaway.action : null;
    const actionLink = isObject ? takeaway.actionLink : null;

    return (
        <div
            className={`mt-4 p-3.5 sm:p-4 bg-stone-50/80 border border-stone-200 border-l-2 border-l-emerald-600 rounded-lg space-y-2.5 font-sans animate-in fade-in duration-300 ${className}`}
        >
            <div className="flex items-center justify-between gap-2 border-b border-stone-200/60 pb-2">
                <div className="flex items-center gap-1.5 text-emerald-800 min-w-0">
                    <ShieldCheck size={14} className="text-emerald-700 shrink-0" />
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-900 truncate">
                        {category}
                    </span>
                </div>
                <span className="text-[9px] font-semibold uppercase tracking-wider text-stone-400 shrink-0">
                    Operational Takeaway
                </span>
            </div>

            {isLoading ? (
                <div role="status" aria-label="Loading insight..." className="space-y-1.5 py-1">
                    <Skeleton height={10} />
                    <Skeleton width="75%" height={10} />
                </div>
            ) : (
                <div className="space-y-1">
                    {title && (
                        <p className="text-xs font-bold text-stone-900 tracking-tight">
                            {title}
                        </p>
                    )}
                    <p className="text-xs text-stone-600 font-medium leading-relaxed">
                        {insight}
                    </p>
                </div>
            )}

            {action && !isLoading && (
                <div className="pt-2 border-t border-stone-200/80 flex items-start justify-between gap-3 text-[11px] text-stone-600">
                    <div className="flex items-start gap-1.5 min-w-0">
                        <span className="font-bold text-emerald-800 uppercase tracking-wider shrink-0 text-[9px] mt-0.5">
                            Priority Action:
                        </span>
                        <span className="leading-snug font-medium text-stone-700">{action}</span>
                    </div>
                    {actionLink && (
                        <Link
                            to={actionLink}
                            className="text-emerald-700 hover:text-emerald-800 font-bold uppercase text-[10px] tracking-wider shrink-0 hover:underline inline-flex items-center gap-1 transition-colors"
                        >
                            <span>Execute</span>
                            <ArrowRight size={11} />
                        </Link>
                    )}
                </div>
            )}
        </div>
    );
};

export default ChartTakeaway;
