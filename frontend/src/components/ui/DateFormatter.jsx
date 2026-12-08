/**
 * Formats a date string into a readable format.
 * Follows the project's plain language and minimalist design.
 * 
 * Props:
 *   date — the ISO date string to format
 *   showTime — boolean, if true, includes the time (HH:MM AM/PM)
 *   fallback — text to show if date is null/undefined
 */
import { formatDate, parseDateValue } from '../../lib/utils';

const DateFormatter = ({ date, showTime = false, fallback = '—' }) => {
    if (!date || !parseDateValue(date)) {
        return <span className="text-stone-400">{fallback}</span>;
    }

    return (
        <span className="font-medium">
            {formatDate(date, { includeTime: showTime, fallback })}
        </span>
    );
};

export default DateFormatter;
