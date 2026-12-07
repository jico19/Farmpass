import React from 'react';
import Skeleton from 'react-loading-skeleton';
import { useContentLoading } from './loadingContext';

const TONE_STYLES = {
    neutral: {
        icon: 'bg-stone-50 text-stone-600 border-stone-200/80',
        activeCard: 'border-stone-800 ring-1 ring-stone-800/20 bg-stone-50/40',
        subtitle: 'text-stone-600',
    },
    success: {
        icon: 'bg-green-50 text-green-700 border-green-200/70',
        activeCard: 'border-green-700 ring-1 ring-green-600/30 bg-green-50/20',
        subtitle: 'text-green-700',
    },
    warning: {
        icon: 'bg-amber-50 text-amber-700 border-amber-200/70',
        activeCard: 'border-amber-600 ring-1 ring-amber-500/30 bg-amber-50/15',
        subtitle: 'text-amber-700',
    },
    danger: {
        icon: 'bg-red-50 text-red-600 border-red-200/70',
        activeCard: 'border-red-600 ring-1 ring-red-500/30 bg-red-50/15',
        subtitle: 'text-red-700',
    },
    info: {
        icon: 'bg-sky-50 text-sky-700 border-sky-200/70',
        activeCard: 'border-sky-600 ring-1 ring-sky-500/30 bg-sky-50/15',
        subtitle: 'text-sky-700',
    },
};

const GRID_COLS = {
    2: 'grid-cols-1 sm:grid-cols-2',
    3: 'grid-cols-1 sm:grid-cols-3',
    4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
};

/**
 * Responsive grid wrapper for KPICard rows.
 * Reflows across mobile, tablet, and desktop breakpoints.
 */
export const KPIGrid = ({ cols = 4, className = '', children }) => {
    const colClass = GRID_COLS[cols] || GRID_COLS[4];
    return (
        <div className={`grid ${colClass} gap-3.5 sm:gap-4 ${className}`}>
            {children}
        </div>
    );
};

/**
 * Standardized KPI Card for FarmPass dashboards and operational pages.
 * Supports semantic tones, active filter states, prefix/suffix formatting,
 * explicit or context-based loading skeletons, and rich footer subtitles.
 */
export const KPICard = ({
    title,
    value,
    prefix,
    suffix,
    isPercent = false,
    delta,
    deltaLabel,
    invertDelta = false,
    subtitle,
    subtitleTone = 'default',
    icon: Icon,
    tone = 'neutral',
    colorClass,
    active = false,
    loading,
    onClick,
    valueSize = 'default',
    className = '',
}) => {
    const inheritedLoading = useContentLoading();
    const isLoading = loading ?? inheritedLoading;
    const handleClick = isLoading ? undefined : onClick;

    const toneStyle = TONE_STYLES[tone] || TONE_STYLES.neutral;
    const resolvedSuffix = suffix ?? (isPercent ? '%' : undefined);
    const iconClasses = colorClass || toneStyle.icon;
    const cardStateClasses = active ? toneStyle.activeCard : 'border-stone-200';
    const subtitleColorClass = subtitleTone === 'tone' ? toneStyle.subtitle : 'text-stone-500';
    const valueSizeClass =
        valueSize === 'compact'
            ? 'text-lg sm:text-xl font-bold'
            : 'text-2xl sm:text-3xl font-bold tabular-nums';

    return (
        <div
            onClick={handleClick}
            onKeyDown={
                handleClick
                    ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              handleClick(event);
                          }
                      }
                    : undefined
            }
            role={handleClick ? 'button' : undefined}
            tabIndex={handleClick ? 0 : undefined}
            aria-pressed={handleClick ? active : undefined}
            aria-disabled={onClick && isLoading ? true : undefined}
            className={`group h-full bg-white border rounded-xl p-4 sm:p-5 flex flex-col justify-between min-h-[112px] sm:min-h-[126px] shadow-xs relative overflow-hidden transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700 ${cardStateClasses} ${
                handleClick ? 'cursor-pointer ui-card' : 'ui-card-static'
            } ${className}`}
        >
            {/* Header: Label & Icon */}
            <div className="flex items-start justify-between gap-3">
                <p className="text-[10px] font-bold text-stone-600 uppercase tracking-widest leading-snug pt-0.5">
                    {title}
                </p>

                {Icon && (
                    <div
                        aria-hidden="true"
                        className={`ui-card-icon p-2 sm:p-2.5 rounded-lg border flex items-center justify-center shrink-0 ${iconClasses}`}
                    >
                        <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" strokeWidth={2.25} />
                    </div>
                )}
            </div>

            {/* Metric Value & Optional Footer */}
            <div className="mt-2.5 sm:mt-3 space-y-1.5 min-w-0">
                <div className="flex items-baseline gap-1.5 min-w-0">
                    <p
                        title={typeof value === 'string' ? value : undefined}
                        className={`${valueSizeClass} text-stone-900 tracking-tight leading-none truncate`}
                    >
                        {isLoading ? (
                            <Skeleton width="4ch" />
                        ) : (
                            <>
                                {prefix}
                                {value}
                            </>
                        )}
                    </p>
                    {!isLoading && resolvedSuffix && (
                        <span className="text-xs sm:text-sm font-semibold text-stone-500 shrink-0">
                            {resolvedSuffix}
                        </span>
                    )}
                </div>

                {!isLoading && delta && delta.delta_pct !== null && delta.delta_pct !== undefined && (() => {
                    const isUp = delta.direction === 'up';
                    const isDown = delta.direction === 'down';
                    const isGood = invertDelta ? isDown : isUp;
                    const isBad = invertDelta ? isUp : isDown;
                    const badgeClass = isGood
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                        : isBad
                            ? 'bg-red-50 text-red-700 border-red-200/80'
                            : 'bg-stone-100 text-stone-600 border-stone-200';
                    const sign = delta.delta_pct > 0 ? '+' : '';
                    const unit = delta.unit === 'pp' ? ' pp' : '%';
                    return (
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums border ${badgeClass}`}>
                                {`${sign}${delta.delta_pct}${unit}`}
                            </span>
                            {deltaLabel && (
                                <span className="text-[10px] font-medium text-stone-400">
                                    {deltaLabel}
                                </span>
                            )}
                        </div>
                    );
                })()}

                {subtitle && (
                    <div className={`text-[11px] font-medium leading-snug min-w-0 ${subtitleColorClass}`}>
                        {typeof subtitle === 'string' ? (
                            <p className="truncate">{subtitle}</p>
                        ) : (
                            subtitle
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export default KPICard;
