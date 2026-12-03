import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
    LayoutDashboard,
    FilesIcon,
    FilePlus2,
    Settings,
    QrCode,
    History,
    FileText,
    FolderCheck,
} from 'lucide-react';
import useAuthStore from '../../store/authStore';
import NotificationBadge from './NotificationBadge';
import { useGetSectionNotificationCounts } from '../../hooks/useNotifications';

const normalizePath = (path) => (path || '/').replace(/\/+$/, '') || '/';

const isRouteActive = (pathname, target, exactOnly = false) => {
    const current = normalizePath(pathname);
    const dest = normalizePath(target);
    if (current === dest) return true;
    if (exactOnly) return false;
    return current.startsWith(`${dest}/`);
};

/**
 * Mobile-first navigation bar for Farmer, Inspector, and Barangay roles.
 * Displays at the bottom of the screen on mobile/tablet devices (< 1024px).
 */
const MobileNavbar = () => {
    const { user, isAuthenticated } = useAuthStore();
    const location = useLocation();
    const { data: sectionCounts = {} } = useGetSectionNotificationCounts();

    if (!isAuthenticated || !user) return null;

    // Define navigation items based on user role
    const getNavItems = () => {
        switch (user.role) {
            case 'Farmer':
                return [
                    { icon: LayoutDashboard, label: 'Home', to: '/farmer/', exact: true },
                    { icon: FilesIcon, label: 'Apps', to: '/farmer/application', exact: false },
                    { icon: FilePlus2, label: 'Apply', to: '/farmer/application/create/', exact: true },
                    { icon: FolderCheck, label: 'Docs', to: '/farmer/documents/', exact: false },
                    { icon: Settings, label: 'Settings', to: '/farmer/settings/', exact: false },
                ];
            case 'Inspector':
                return [
                    { icon: LayoutDashboard, label: 'Home', to: '/inspector/', exact: true },
                    { icon: QrCode, label: 'Scan', to: '/inspector/scan/', exact: false },
                    { icon: History, label: 'Logs', to: '/inspector/history/', exact: false },
                    { icon: Settings, label: 'Settings', to: '/inspector/settings/', exact: false },
                ];
            case 'Barangay':
                return [
                    { icon: LayoutDashboard, label: 'Home', to: '/barangay', exact: true },
                    { icon: FileText, label: 'Surveys', to: '/barangay/hog-surveys/', exact: false },
                    { icon: FilePlus2, label: 'CIS', to: '/barangay/cis-generator/', exact: false },
                    { icon: History, label: 'Logs', to: '/barangay/audit-logs/', exact: false },
                    { icon: Settings, label: 'Settings', to: '/barangay/settings/', exact: false },
                ];
            default:
                return null;
        }
    };

    const navItems = getNavItems();

    // Only render for mobile-first roles on < lg
    if (!navItems) return null;

    return (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-stone-200 pb-[env(safe-area-inset-bottom)]">
            <nav aria-label="Mobile navigation" className="flex justify-around items-center h-16">
                {navItems.map((item) => {
                    const isCreateRoute = normalizePath(location.pathname) === '/farmer/application/create';
                    const isActive =
                        item.to === '/farmer/application' && isCreateRoute
                            ? false
                            : isRouteActive(location.pathname, item.to, item.exact);
                    const Icon = item.icon;

                    return (
                        <Link
                            key={item.to}
                            to={item.to}
                            aria-current={isActive ? 'page' : undefined}
                            className={`ui-nav-link flex flex-col items-center justify-center flex-1 h-full gap-1 transition-[color,background-color] duration-150 ease-smooth motion-reduce:transition-none hover-only:hover:bg-stone-50 relative ${
                                isActive ? 'text-green-700' : 'text-stone-600'
                            }`}
                        >
                            {/* Active Indicator (Top Border) */}
                            <div className="relative flex items-center justify-center w-full">
                                {isActive && (
                                    <div className="absolute -top-[8px] w-full h-1 bg-green-700" />
                                )}
                                <div className="relative">
                                    <Icon 
                                        size={20} 
                                        aria-hidden="true"
                                        className={isActive ? 'text-green-700' : 'text-stone-500'} 
                                        strokeWidth={isActive ? 2.5 : 2} 
                                    />
                                    {/* Section-targeted activity dots for mobile navbar */}
                                    {user.role === 'Farmer' && item.label === 'Apps' && (
                                        <NotificationBadge count={sectionCounts.applications || 0} dotOnly={true} />
                                    )}
                                    {user.role === 'Farmer' && item.label === 'Settings' && (
                                        <NotificationBadge count={sectionCounts.farmers || 0} dotOnly={true} />
                                    )}
                                    {user.role === 'Barangay' && item.label === 'Surveys' && (
                                        <NotificationBadge count={sectionCounts.surveys || 0} dotOnly={true} />
                                    )}
                                </div>
                            </div>
                            
                            {/* Label */}
                            <span className={`text-[10px] font-black uppercase tracking-wider ${
                                isActive ? 'text-green-700' : 'text-stone-600'
                            }`}>
                                {item.label}
                            </span>
                        </Link>
                    );
                })}
            </nav>
        </div>
    );
};

export default MobileNavbar;
