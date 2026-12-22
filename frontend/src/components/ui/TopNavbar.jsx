import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
    Bell,
    CheckCheck,
    Inbox,
    LogOut,
    Menu,
    Settings,
    ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import useAuthStore from "../../store/authStore";
import { api } from "../../lib/api";
import {
    useGetNotification,
    useGetUnreadNotificationCount,
} from "../../hooks/useNotifications";
import NotificationBadge from "./NotificationBadge";
import AnimatedPopover from "../motion/AnimatedPopover";
import {
    getRelativeTime,
    getIconInfo,
} from "../../pages/farmer/Notification/notifcationHelper";

const ROLE_SECTION_ROUTES = {
    Farmer: {
        applications: "/farmer/application",
        payments: "/farmer/application",
        farmers: "/farmer/documents/",
        general: "/farmer/",
    },
    Agri: {
        applications: "/agri/application/",
        payments: "/agri/payment/",
        farmers: "/agri/farmers/",
        surveys: "/agri/map/pig-density/",
        general: "/agri/",
    },
    Opv: {
        applications: "/opv/application/",
        general: "/opv/",
    },
    Barangay: {
        surveys: "/barangay/hog-surveys/",
        general: "/barangay",
    },
    Inspector: {
        applications: "/inspector/history/",
        general: "/inspector/",
    },
};

const resolveDestination = (role, section) => {
    const routes = ROLE_SECTION_ROUTES[role];
    if (!routes) return null;
    const key = (section || "general").toLowerCase();
    return routes[key] || routes.general || null;
};

const TopNavbar = ({
    pageTitle = "Dashboard",
    isMobileFirstRole = false,
    drawerOpen = false,
    onOpenDrawer,
    triggerRef,
    onRequestLogout,
}) => {
    const { user } = useAuthStore();
    const location = useLocation();
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const [popoverOpen, setPopoverOpen] = useState(false);
    const [isMarkingAll, setIsMarkingAll] = useState(false);
    const containerRef = useRef(null);

    const roleSlug = (user?.role || "").toLowerCase();
    const notificationsPath = roleSlug ? `/${roleSlug}/notification/` : "/";
    const settingsPath = roleSlug ? `/${roleSlug}/settings/` : "/";
    const isOnNotificationsPage = location.pathname.includes("/notification");

    const { data: unreadTotal = 0 } = useGetUnreadNotificationCount();
    const { data: recentData, isLoading: isRecentLoading } = useGetNotification(5, 0, "ALL");
    const recentNotifications = recentData?.results || [];

    // Close popover on route change
    useEffect(() => {
        setPopoverOpen(false);
    }, [location.pathname]);

    // Close popover on outside click or Escape
    useEffect(() => {
        if (!popoverOpen) return;
        const onPointerDown = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setPopoverOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === "Escape") setPopoverOpen(false);
        };
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [popoverOpen]);

    const handleMarkAllRead = async () => {
        if (isMarkingAll || unreadTotal <= 0) return;
        setIsMarkingAll(true);
        try {
            await api.post("/notification/mark_all_read/");
            queryClient.invalidateQueries({ queryKey: ["notification"] });
        } catch {
            toast.error("Could not mark notifications as read.");
        } finally {
            setIsMarkingAll(false);
        }
    };

    const handleOpenNotification = async (notif) => {
        setPopoverOpen(false);
        if (!notif.is_read) {
            try {
                await api.patch(`/notification/${notif.id}/`, { is_read: true });
                queryClient.invalidateQueries({ queryKey: ["notification"] });
            } catch {
                // Non-blocking: still navigate so user isn't stuck
            }
        }
        const dest = resolveDestination(user?.role, notif.section) || notificationsPath;
        navigate(dest);
    };

    const displayName = user?.first_name
        ? `${user.first_name}${user.last_name ? ` ${user.last_name}` : ""}`
        : user?.username || "";

    return (
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-xs border-b border-stone-200 px-4 sm:px-6 flex items-center justify-between gap-3">
            {/* Left: Mobile drawer/brand + Desktop current section */}
            <div className="flex items-center gap-2.5 min-w-0">
                {!isMobileFirstRole && (
                    <button
                        type="button"
                        ref={triggerRef}
                        onClick={onOpenDrawer}
                        aria-label="Open navigation"
                        aria-expanded={drawerOpen}
                        aria-controls="portal-navigation"
                        className="lg:hidden min-h-10 min-w-10 flex items-center justify-center rounded-lg text-stone-700 hover:bg-stone-100 transition-colors"
                    >
                        <Menu size={22} aria-hidden="true" />
                    </button>
                )}

                <span className="lg:hidden font-black text-stone-900 tracking-tighter text-xl leading-none">
                    Farm<span className="text-green-700">Pass</span>
                </span>

                <div className="hidden lg:flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-black uppercase tracking-widest text-stone-400">
                        {user?.role ? `${user.role} Portal` : "Portal"}
                    </span>
                    <span className="text-stone-300" aria-hidden="true">/</span>
                    <span className="text-sm font-bold text-stone-800 truncate">
                        {pageTitle}
                    </span>
                </div>
            </div>

            {/* Right: Notification Bell Popover + Account / Mobile Logout */}
            <div className="flex items-center gap-1.5 sm:gap-2">
                {user?.role && user.role !== "Admin" && (
                    <div ref={containerRef} className="relative">
                        <button
                            type="button"
                            onClick={() => setPopoverOpen((prev) => !prev)}
                            aria-label={
                                unreadTotal > 0
                                    ? `Notifications (${unreadTotal} unread)`
                                    : "Notifications"
                            }
                            aria-expanded={popoverOpen}
                            aria-haspopup="dialog"
                            className={`relative min-h-10 min-w-10 flex items-center justify-center rounded-lg border transition-colors ${
                                popoverOpen || isOnNotificationsPage
                                    ? "bg-green-50 text-green-700 border-green-200"
                                    : "bg-white text-stone-600 border-transparent hover:bg-stone-100 hover:text-stone-900"
                            }`}
                        >
                            <span className="relative inline-flex">
                                <Bell size={20} aria-hidden="true" />
                                <NotificationBadge count={unreadTotal} />
                            </span>
                        </button>

                        <AnimatedPopover
                            open={popoverOpen}
                            origin="top right"
                            role="dialog"
                            aria-label="Recent notifications"
                            className="absolute right-0 mt-2 w-[calc(100vw-2rem)] sm:w-96 rounded-xl border border-stone-200 bg-white shadow-xl z-50 overflow-hidden"
                        >
                            {/* Popover Header */}
                            <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 bg-stone-50/70">
                                <div className="flex items-center gap-2">
                                    <h2 className="text-xs font-black uppercase tracking-wider text-stone-900">
                                        Notifications
                                    </h2>
                                    {unreadTotal > 0 && (
                                        <span className="px-1.5 py-0.5 text-[10px] font-black rounded-md bg-red-50 text-red-600 border border-red-200 tabular-nums">
                                            {unreadTotal > 99 ? "99+" : unreadTotal} unread
                                        </span>
                                    )}
                                </div>
                                {unreadTotal > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleMarkAllRead}
                                        disabled={isMarkingAll}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-green-700 hover:text-green-800 disabled:opacity-50"
                                    >
                                        <CheckCheck size={14} aria-hidden="true" />
                                        Mark all read
                                    </button>
                                )}
                            </div>

                            {/* Popover Body */}
                            <div className="max-h-80 overflow-y-auto divide-y divide-stone-100">
                                {isRecentLoading ? (
                                    <div className="p-4 space-y-3">
                                        {[0, 1, 2].map((i) => (
                                            <div key={i} className="animate-pulse flex gap-3">
                                                <div className="w-8 h-8 rounded-lg bg-stone-100 shrink-0" />
                                                <div className="flex-1 space-y-1.5">
                                                    <div className="h-3 w-2/3 rounded bg-stone-100" />
                                                    <div className="h-2.5 w-full rounded bg-stone-100" />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : recentNotifications.length === 0 ? (
                                    <div className="py-10 px-4 text-center flex flex-col items-center gap-2 text-stone-400">
                                        <Inbox size={24} aria-hidden="true" className="text-stone-300" />
                                        <p className="text-xs font-semibold text-stone-500">
                                            You&apos;re all caught up
                                        </p>
                                    </div>
                                ) : (
                                    recentNotifications.map((notif) => {
                                        const { icon: TypeIcon, color, bg } = getIconInfo(notif.type);
                                        const isUnread = !notif.is_read;
                                        return (
                                            <button
                                                key={notif.id}
                                                type="button"
                                                onClick={() => handleOpenNotification(notif)}
                                                className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-stone-50 ${
                                                    isUnread ? "bg-green-50/40" : "bg-white"
                                                }`}
                                            >
                                                <div
                                                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${bg} ${color}`}
                                                >
                                                    <TypeIcon size={15} aria-hidden="true" />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <p
                                                            className={`text-xs leading-snug line-clamp-1 ${
                                                                isUnread
                                                                    ? "font-bold text-stone-900"
                                                                    : "font-medium text-stone-700"
                                                            }`}
                                                        >
                                                            {notif.title || "Notification"}
                                                        </p>
                                                        {isUnread && (
                                                            <span
                                                                className="w-2 h-2 rounded-full bg-green-600 shrink-0 mt-1"
                                                                aria-label="Unread"
                                                            />
                                                        )}
                                                    </div>
                                                    {notif.message && (
                                                        <p className="text-[11px] text-stone-500 line-clamp-2 mt-0.5 leading-relaxed">
                                                            {notif.message}
                                                        </p>
                                                    )}
                                                    <p className="text-[10px] font-semibold text-stone-400 mt-1">
                                                        {getRelativeTime(notif.created_at)}
                                                    </p>
                                                </div>
                                            </button>
                                        );
                                    })
                                )}
                            </div>

                            {/* Popover Footer */}
                            <div className="border-t border-stone-100 bg-stone-50/70 px-4 py-2.5">
                                <Link
                                    to={notificationsPath}
                                    onClick={() => setPopoverOpen(false)}
                                    className="flex items-center justify-center gap-1.5 text-xs font-bold text-green-700 hover:text-green-800"
                                >
                                    View all notifications
                                    <ArrowRight size={14} aria-hidden="true" />
                                </Link>
                            </div>
                        </AnimatedPopover>
                    </div>
                )}

                {/* Desktop compact account link */}
                {user?.role && user.role !== "Admin" && (
                    <Link
                        to={settingsPath}
                        title="Account Settings"
                        className="hidden lg:inline-flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg border border-stone-200 bg-stone-50/70 hover:bg-stone-100 transition-colors"
                    >
                        <span className="w-6 h-6 rounded-md bg-green-700 text-white text-[11px] font-black uppercase flex items-center justify-center">
                            {(displayName || user.role || "U").charAt(0)}
                        </span>
                        <span className="text-xs font-semibold text-stone-700 max-w-[140px] truncate">
                            {displayName || user.role}
                        </span>
                        <Settings size={13} aria-hidden="true" className="text-stone-400" />
                    </Link>
                )}

                {/* Mobile-first roles keep quick Log Out in the top bar */}
                {isMobileFirstRole && (
                    <button
                        type="button"
                        onClick={onRequestLogout}
                        className="lg:hidden min-h-10 px-2.5 rounded-lg flex items-center gap-1.5 text-stone-600 hover:text-red-600 hover:bg-red-50 transition-colors"
                        title="Log Out"
                    >
                        <span className="text-[10px] font-black uppercase tracking-widest">Log Out</span>
                        <LogOut size={16} aria-hidden="true" />
                    </button>
                )}
            </div>
        </header>
    );
};

export default TopNavbar;
