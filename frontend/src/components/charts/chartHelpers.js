import { useEffect, useState } from 'react';
import { PH_TIMEZONE, parseDateValue } from '../../lib/utils';

export const CHART_PALETTE = [
    '#15803d', // FarmPass emerald/green-700
    '#2563eb', // blue-600
    '#d97706', // amber-600
    '#dc2626', // red-600
    '#7c3aed', // violet-600
    '#0891b2', // cyan-600
];

/**
 * Safely formats date-like axis labels while leaving category names untouched.
 */
export const formatChartDate = (dateString) => {
    if (!dateString) return '';

    if (typeof dateString === 'string' && !dateString.includes('-') && !dateString.includes('/')) {
        return dateString;
    }

    const date = parseDateValue(dateString);
    if (!date) return dateString;

    if (typeof dateString === 'string' && dateString.length === 7 && dateString.includes('-')) {
        return date.toLocaleDateString('en-PH', { month: 'short', year: 'numeric', timeZone: PH_TIMEZONE });
    }

    return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: PH_TIMEZONE });
};

/**
 * Compact numeric formatter for chart axes.
 */
export const formatCompactNumber = (num) => {
    if (typeof num !== 'number') return num;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
    return num.toLocaleString();
};

/**
 * Respects OS reduced-motion unless the app explicitly sets data-ui-motion="full".
 */
export const useChartMotion = (duration = 600) => {
    const [shouldAnimate, setShouldAnimate] = useState(() => {
        if (typeof window === 'undefined') return true;
        const fullMotion = document.documentElement?.dataset?.uiMotion === 'full';
        if (fullMotion) return true;
        return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    });

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
        const update = () => {
            const fullMotion = document.documentElement?.dataset?.uiMotion === 'full';
            setShouldAnimate(fullMotion || !mql.matches);
        };
        update();
        mql.addEventListener('change', update);
        return () => mql.removeEventListener('change', update);
    }, []);

    return {
        isAnimationActive: shouldAnimate,
        animationDuration: shouldAnimate ? duration : 0,
        animationEasing: 'ease-out',
    };
};
