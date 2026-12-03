import { useState } from 'react';
import Skeleton from 'react-loading-skeleton';
import { getRelativeTime, getIconInfo, getSectionInfo } from './notifcationHelper';
import { Check, ArrowRight } from 'lucide-react';

/**
 * NotificationItem Component
 * Tactile notification card with type indicators, section tags, click-through navigation,
 * and accessible mark-read action.
 */
const NotificationItem = ({ notif = {}, onMarkRead, onNavigate, destinationUrl, isLoading = false }) => {
    const [isMarking, setIsMarking] = useState(false);
    const { icon: Icon, color, bg, border } = getIconInfo(notif.type);
    const sectionInfo = getSectionInfo(notif.section);

    const isUnread = !isLoading && !notif.is_read;

    const handleMarkClick = async (e) => {
        e.stopPropagation();
        if (!onMarkRead || isMarking) return;
        setIsMarking(true);
        try {
            await onMarkRead(notif.id);
        } finally {
            setIsMarking(false);
        }
    };

    const handleOpen = async () => {
        if (isLoading || !destinationUrl || !onNavigate) return;
        if (isUnread && onMarkRead) {
            onMarkRead(notif.id);
        }
        onNavigate(destinationUrl);
    };

    return (
        <div
            className={`group rounded-xl border p-4 sm:p-5 flex items-start gap-3.5 sm:gap-4 transition-all duration-150 ${
                isUnread
                    ? 'bg-white border-green-200 shadow-xs ring-1 ring-green-700/10'
                    : 'bg-white/80 border-stone-200 hover:border-stone-300'
            }`}
        >
            {/* Type Icon Container */}
            <div className={`shrink-0 w-10 h-10 rounded-lg border ${border} ${bg} ${color} flex items-center justify-center`}>
                {isLoading ? <Skeleton width={18} height={18} /> : <Icon size={18} strokeWidth={2.2} aria-hidden="true" />}
            </div>

            {/* Notification Body */}
            <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                        {/* Section Chip */}
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${sectionInfo.chipStyle}`}>
                            {isLoading ? <Skeleton width="6ch" /> : sectionInfo.label}
                        </span>

                        {/* Title */}
                        <h2 className={`text-xs font-bold tracking-tight truncate ${isUnread ? 'text-stone-900' : 'text-stone-700'}`}>
                            {isLoading ? <Skeleton width="16ch" /> : notif.title}
                        </h2>

                        {/* Unread Indicator Dot */}
                        {isUnread && (
                            <>
                                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-green-600 shrink-0" />
                                <span className="sr-only">Unread message</span>
                            </>
                        )}
                    </div>

                    {/* Timestamp */}
                    <span className="text-[11px] font-mono text-stone-500 shrink-0">
                        {isLoading ? <Skeleton width="6ch" /> : getRelativeTime(notif.sent_at)}
                    </span>
                </div>

                {/* Message Prose */}
                <p className={`text-xs leading-relaxed ${isUnread ? 'text-stone-700' : 'text-stone-600'}`}>
                    {isLoading ? <Skeleton count={2} /> : notif.message}
                </p>

                {!isLoading && destinationUrl && onNavigate && (
                    <button
                        type="button"
                        onClick={handleOpen}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-green-700 hover:text-green-800 hover:underline pt-0.5 focus-visible:outline-2 focus-visible:outline-green-700 rounded"
                    >
                        <span>Go to {sectionInfo.label}</span>
                        <ArrowRight size={12} aria-hidden="true" />
                    </button>
                )}
            </div>

            {/* Quick Actions */}
            {isUnread && onMarkRead && (
                <button
                    type="button"
                    onClick={handleMarkClick}
                    disabled={isMarking}
                    title="Mark as read"
                    aria-label="Mark message as read"
                    className="btn-tactile shrink-0 min-h-11 min-w-11 flex items-center justify-center rounded-lg text-stone-500 hover:text-green-700 hover:bg-green-50 transition-colors disabled:opacity-40"
                >
                    <Check size={16} aria-hidden="true" />
                </button>
            )}
        </div>
    );
};

export default NotificationItem;