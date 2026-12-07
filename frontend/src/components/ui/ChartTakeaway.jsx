import Skeleton from 'react-loading-skeleton';
import React from 'react';
import { FileBarChart2 } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * ChartTakeaway Component
 * Integrated chart footer displaying a concise diagnostic takeaway and optional next step.
 */
const ChartTakeaway = ({ takeaway, isLoading = false, className = '' }) => {
    if (!takeaway && !isLoading) {
        return null;
    }

    const isObject = typeof takeaway === 'object' && takeaway !== null;
    const category = isObject ? takeaway.category : null;
    const title = isObject ? takeaway.title : null;
    const insight = isObject ? (takeaway.insight || takeaway.text || '') : takeaway;
    const action = isObject ? takeaway.action : null;
    const actionLink = isObject ? takeaway.actionLink : null;

    const hasCustomTopMargin = /(^|\s)!?mt-/.test(className);

    return (
        <div
            className={`${hasCustomTopMargin ? '' : 'mt-5 '}rounded-lg border border-stone-200 bg-stone-50/90 p-3.5 sm:p-4 space-y-3 font-sans ${className}`}
        >
            {isLoading ? (
                <div role="status" aria-label="Loading insight..." className="flex items-start gap-3 py-0.5">
                    <Skeleton width={28} height={28} borderRadius={6} />
                    <div className="flex-1 space-y-2">
                        <Skeleton width="38%" height={14} />
                        <Skeleton height={12} />
                        <Skeleton width="75%" height={12} />
                    </div>
                </div>
            ) : (
                <div className="flex items-start gap-3">
                    <div
                        aria-hidden="true"
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-200/70 bg-emerald-50/80 text-emerald-700"
                    >
                        <FileBarChart2 size={15} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                        {category && (
                            <p className="text-xs font-medium text-stone-500">
                                {category}
                            </p>
                        )}
                        {title && (
                            <p className="text-sm font-semibold text-stone-900 leading-snug">
                                {title}
                            </p>
                        )}
                        {insight && (
                            <p className="text-[13px] text-stone-600 leading-relaxed">
                                {insight}
                            </p>
                        )}
                    </div>
                </div>
            )}

            {action && !isLoading && (
                <div className="pt-2.5 border-t border-stone-200/80 flex flex-wrap items-center justify-between gap-2.5 text-[13px]">
                    <p className="text-stone-700 leading-snug min-w-0">
                        <span className="font-semibold text-stone-900">Next step: </span>
                        {action}
                    </p>
                    {actionLink && (
                        <Link
                            to={actionLink}
                            className="shrink-0 rounded-md border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 shadow-2xs transition-colors hover:border-emerald-300 hover:bg-emerald-50/60 hover:text-emerald-800"
                        >
                            View details
                        </Link>
                    )}
                </div>
            )}
        </div>
    );
};

export default ChartTakeaway;
