import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    CheckCheck,
    Inbox,
    CheckCircle2,
} from 'lucide-react';
import { useGetNotification, useGetUnreadNotificationCount } from '../../../hooks/useNotifications';
import { api } from '../../../lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import Pagination from '../../../components/ui/Pagination';
import NotificationItem from './NotificationItem';
import useAuthStore from '../../../store/authStore';

const ROLE_HEADER_COPY = {
    Farmer: {
        eyebrow: 'Livestock Transit Updates',
        title: 'Your Messages & Alerts',
        subtitle: 'Track permit approvals, veterinary reviews, payment confirmations, and checkpoint clearances.',
    },
    Agri: {
        eyebrow: 'Municipal Agriculture Office',
        title: 'MAO Notifications',
        subtitle: 'Monitor incoming permit requests, farmer verification submissions, payments, and census updates.',
    },
    Opv: {
        eyebrow: 'Office of the Provincial Veterinarian',
        title: 'OPV Review Alerts',
        subtitle: 'Track livestock transport permits forwarded for provincial veterinary health validation.',
    },
    Barangay: {
        eyebrow: 'Barangay Operations',
        title: 'Barangay Notifications',
        subtitle: 'Monitor hog survey reminders, census feedback, and municipal notices for your barangay.',
    },
    Inspector: {
        eyebrow: 'Checkpoint Enforcement',
        title: 'Inspector Alerts',
        subtitle: 'Track permit status updates, checkpoint alerts, and municipal advisories.',
    },
};

const ROLE_SECTION_ROUTES = {
    Farmer: {
        applications: '/farmer/application',
        payments: '/farmer/application',
        farmers: '/farmer/documents/',
        general: '/farmer/',
    },
    Agri: {
        applications: '/agri/application/',
        payments: '/agri/payment/',
        farmers: '/agri/farmers/',
        surveys: '/agri/map/pig-density/',
        general: '/agri/',
    },
    Opv: {
        applications: '/opv/application/',
        general: '/opv/',
    },
    Barangay: {
        surveys: '/barangay/hog-surveys/',
        general: '/barangay',
    },
    Inspector: {
        applications: '/inspector/history/',
        general: '/inspector/',
    },
};

const resolveNotificationDestination = (role, section) => {
    const routes = ROLE_SECTION_ROUTES[role];
    if (!routes) return null;
    const key = (section || 'general').toLowerCase();
    return routes[key] || routes.general || null;
};

/**
 * Universal Notification Page — FarmPass Design System 2.1
 * Role-aware message inbox with click-through routing, live unread sync, and retryable error state.
 */
const NotificationPage = () => {
    const { user } = useAuthStore();
    const navigate = useNavigate();
    const [limit] = useState(10);
    const [offset, setOffset] = useState(0);
    const [filter, setFilter] = useState('ALL'); // ALL, UNREAD, READ
    const [isMarkingAll, setIsMarkingAll] = useState(false);

    const { data, isLoading, isError, refetch } = useGetNotification(limit, offset, filter);
    const { data: unreadTotal = 0 } = useGetUnreadNotificationCount();
    const query = useQueryClient();

    const notifications = data?.results || [];
    const count = data?.count || 0;
    const rangeStart = count > 0 ? offset + 1 : 0;
    const rangeEnd = Math.min(offset + notifications.length, count);

    const handleFilterChange = (newFilter) => {
        setFilter(newFilter);
        setOffset(0);
    };

    const handleMarkSingleRead = async (id) => {
        try {
            await api.patch(`/notification/${id}/`, { is_read: true });
            query.invalidateQueries({ queryKey: ['notification'] });
        } catch {
            toast.error("Could not update message.");
        }
    };

    const markAllAsRead = async () => {
        setIsMarkingAll(true);
        try {
            await api.post('/notification/mark_all_read/');
            query.invalidateQueries({ queryKey: ['notification'] });
            toast.success("Messages Updated", {
                description: "All notifications marked as read."
            });
        } catch {
            toast.error("Action Failed", {
                description: "Could not update messages."
            });
        } finally {
            setIsMarkingAll(false);
        }
    };

    const headerCopy = ROLE_HEADER_COPY[user?.role] || ROLE_HEADER_COPY.Agri;

    return (
        <div className="p-4 md:p-8 space-y-6 bg-stone-50/40 min-h-full">
            {/* Header: Role-Aware Context */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-6">
                <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-green-700 uppercase tracking-wider">
                            {headerCopy.eyebrow}
                        </span>
                        <span className="text-stone-300" aria-hidden="true">•</span>
                        <span className="text-xs text-stone-600">
                            Municipality of Sariaya
                        </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <h1 className="text-2xl md:text-3xl font-black text-stone-900 uppercase tracking-tight">
                            {headerCopy.title}
                        </h1>
                        {unreadTotal > 0 && (
                            <span className="px-2.5 py-0.5 rounded-md bg-green-50 border border-green-200 text-green-700 text-xs font-bold font-mono">
                                {unreadTotal} unread
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-stone-600 max-w-xl leading-relaxed">
                        {headerCopy.subtitle}
                    </p>
                </div>

                {/* Header Action: Mark All Read */}
                {unreadTotal > 0 && (
                    <button
                        type="button"
                        onClick={markAllAsRead}
                        disabled={isMarkingAll}
                        className="btn-tactile self-start sm:self-auto px-4 py-2 border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold rounded-lg shadow-2xs flex items-center gap-2 transition-colors disabled:opacity-50"
                    >
                        {isMarkingAll ? (
                            <span className="loading loading-spinner loading-xs text-green-700"></span>
                        ) : (
                            <CheckCheck size={15} className="text-green-700" aria-hidden="true" />
                        )}
                        Mark All Read
                    </button>
                )}
            </div>

            {/* Controls Bar: Segmented Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-stone-200 rounded-xl p-3 sm:px-4 shadow-xs">
                <div className="flex items-center gap-1.5 bg-stone-100 p-1 rounded-lg border border-stone-200/80">
                    {[
                        { id: 'ALL', label: 'All Messages' },
                        { id: 'UNREAD', label: 'Unread' },
                        { id: 'READ', label: 'Read' },
                    ].map((f) => {
                        const isActive = filter === f.id;
                        return (
                            <button
                                key={f.id}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => handleFilterChange(f.id)}
                                className={`btn-tactile px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                                    isActive
                                        ? 'bg-white text-stone-900 shadow-2xs font-bold'
                                        : 'text-stone-600 hover:text-stone-900'
                                }`}
                            >
                                {f.label}
                            </button>
                        );
                    })}
                </div>

                <div className="text-xs text-stone-600 font-medium">
                    Showing <span className="font-bold text-stone-800 font-mono">{rangeStart}–{rangeEnd}</span> of <span className="font-bold text-stone-800 font-mono">{count}</span> records
                </div>
            </div>

            {/* Notifications Feed */}
            {isLoading ? (
                <div role="status" aria-label="Loading notifications..." className="space-y-3">
                    {[1, 2, 3, 4].map(i => <NotificationItem key={i} isLoading />)}
                </div>
            ) : isError ? (
                <div role="alert" className="bg-red-50 text-red-700 border border-red-200 p-6 rounded-xl text-center text-xs font-medium space-y-3">
                    <p className="font-bold">Failed to load notifications.</p>
                    <p className="text-red-700 text-xs">Check your network connection and try again.</p>
                    <button
                        type="button"
                        onClick={() => refetch()}
                        className="btn-tactile px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors"
                    >
                        Try Again
                    </button>
                </div>
            ) : notifications.length === 0 ? (
                <div className="bg-white border border-stone-200 rounded-xl p-12 text-center flex flex-col items-center justify-center space-y-3">
                    <div className="w-12 h-12 rounded-full bg-stone-50 border border-stone-200 flex items-center justify-center text-stone-500">
                        {filter === 'UNREAD' ? <CheckCircle2 size={24} className="text-green-600" aria-hidden="true" /> : <Inbox size={24} aria-hidden="true" />}
                    </div>
                    <div className="space-y-1">
                        <h2 className="text-sm font-bold text-stone-800">
                            {filter === 'UNREAD' ? "You're all caught up!" : "No messages found"}
                        </h2>
                        <p className="text-xs text-stone-600 max-w-sm">
                            {filter === 'UNREAD'
                                ? "There are no unread notifications in your inbox right now."
                                : "System notices and permit updates will appear here as activity occurs."}
                        </p>
                    </div>
                    {filter !== 'ALL' && (
                        <button
                            type="button"
                            onClick={() => handleFilterChange('ALL')}
                            className="btn-tactile mt-2 px-3 py-1.5 text-xs font-semibold rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700"
                        >
                            View All Messages
                        </button>
                    )}
                </div>
            ) : (
                <div className="space-y-3">
                    {notifications.map((n) => (
                        <NotificationItem
                            key={n.id}
                            notif={n}
                            onMarkRead={handleMarkSingleRead}
                            onNavigate={(url) => navigate(url)}
                            destinationUrl={resolveNotificationDestination(user?.role, n.section)}
                        />
                    ))}
                </div>
            )}

            {/* Pagination Footer */}
            {count > limit && (
                <div className="bg-white border border-stone-200 rounded-xl p-3 shadow-2xs">
                    <Pagination
                        count={count}
                        limit={limit}
                        offset={offset}
                        onPageChange={setOffset}
                    />
                </div>
            )}
        </div>
    );
};

export default NotificationPage;
