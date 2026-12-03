import { Navigate, useLocation } from 'react-router-dom';
import useAuthStore from '../store/authStore';

const RootRedirect = ({ children }) => {
    const { isAuthenticated, user } = useAuthStore();
    const location = useLocation();

    if (!isAuthenticated || !user) {
        return children;
    }

    // Auto-redirect to their specific dashboard if they land on "/" or "/login"
    const rolePaths = {
        Farmer: '/farmer',
        Agri: '/agri',
        Admin: '/agri',
        Opv: '/opv',
        Inspector: '/inspector',
        Barangay: '/barangay',
    };

    const targetPath = rolePaths[user?.role];
    if (!targetPath || location.pathname === targetPath) {
        return children;
    }

    return <Navigate to={targetPath} replace />;
};

export default RootRedirect;