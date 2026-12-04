import { matchesAccount } from './browserAccount';
import { connectionMessage } from './connection';
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/**
 * Safely stops all active hardware media tracks (camera/microphone)
 * on any video elements in the document.
 */
export const stopAllMediaTracks = () => {
    try {
        const videos = document.querySelectorAll('video');
        videos.forEach((video) => {
            if (video.srcObject && typeof video.srcObject.getTracks === 'function') {
                video.srcObject.getTracks().forEach((track) => {
                    track.stop();
                });
                video.srcObject = null;
            }
        });
    } catch (e) {
        console.warn("Failed to stop media tracks:", e);
    }
};

export const parseValidationError = (err, fallback = "Action failed.") => {
    if (connectionMessage(err)) return connectionMessage(err);
    if (err.response?.data) {
        const data = err.response.data;
        if (typeof data === 'object') {
            if (data.detail) return data.detail;
            const fieldErrors = Object.entries(data)
                .map(([field, errors]) => {
                    const fieldLabel = field.replace('_', ' ');
                    const errorMsg = Array.isArray(errors) ? errors[0] : errors;
                    return `${fieldLabel}: ${errorMsg}`;
                })
                .join(' | ');
            if (fieldErrors) return fieldErrors;
        } else if (typeof data === 'string') {
            return data;
        }
    }
    return err.message || fallback;
};

/**
 * Extracts a user-facing error message from an axios error.
 * Checks userMessage (set by interceptor), then parseValidationError, then fallback.
 */
export const getErrorMessage = (error, fallback = 'Something went wrong.') => {
    if (error?.userMessage) return error.userMessage;
    return parseValidationError(error, fallback);
};

export const downloadBlob = (data, fileName) => {
    const url = window.URL.createObjectURL(new Blob([data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
};

export const isFile = (val) => {
    if (!val) return false;
    if (typeof FileList !== 'undefined' && val instanceof FileList) {
        return val.length > 0;
    }
    if (Array.isArray(val)) {
        return val.length > 0 && val[0] instanceof File;
    }
    if (typeof File !== 'undefined' && val instanceof File) {
        return true;
    }
    if (val.length && val[0] instanceof File) {
        return true;
    }
    return false;
};

export const getFileObject = (val) => {
    if (!val) return null;
    if (typeof FileList !== 'undefined' && val instanceof FileList) {
        return val[0];
    }
    if (Array.isArray(val)) {
        return val[0];
    }
    return val;
};

export const PH_TIMEZONE = 'Asia/Manila';

export const getTodayPHDate = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: PH_TIMEZONE }).format(new Date());

export const formatDate = (dateString, options = {}) => {
    if (!dateString) return 'Unknown Date';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return 'Unknown Date';
    
    if (options.dateOnly) {
        return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: PH_TIMEZONE });
    }
    
    if (options.chartFormat) {
        return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: PH_TIMEZONE });
    }
    
    return date.toLocaleDateString('en-PH', { 
        weekday: 'short',
        month: 'short', 
        day: 'numeric', 
        year: 'numeric',
        timeZone: PH_TIMEZONE,
    }) + ' at ' + date.toLocaleTimeString('en-PH', { 
        hour: '2-digit', 
        minute: '2-digit',
        second: options.showSeconds ? '2-digit' : undefined,
        timeZone: PH_TIMEZONE,
    });
};

export const formatRelativeTime = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now - date) / 1000);
    
    if (diffInSeconds < 60) return 'Just now';
    if (diffInSeconds < 3600) {
        const mins = Math.floor(diffInSeconds / 60);
        return `${mins} min${mins > 1 ? 's' : ''} ago`;
    }
    if (diffInSeconds < 86400) {
        const hrs = Math.floor(diffInSeconds / 3600);
        return `${hrs} hour${hrs > 1 ? 's' : ''} ago`;
    }
    const diffDays = Math.floor(diffInSeconds / 86400);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays} days ago`;
    return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: PH_TIMEZONE });
};

export const formatPeso = (amount) => {
    if (amount === null || amount === undefined || isNaN(amount)) return '₱0.00';
    const num = Number(amount);
    return '₱' + num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/**
 * Resolves a media file path or relative URL to a fully qualified URL
 * and appends the user's JWT access token as a query parameter (?token=...)
 * so native browser tags (<img src>, <a href>, window.open) authenticate against Django's secure media server.
 */
export const getAuthenticatedMediaUrl = (url) => {
    if (!url || typeof url !== 'string') return '';
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;

    const base = (import.meta.env.VITE_BASE_URL || '').replace(/\/$/, '');
    let resolved = url;
    const isRelative = !url.startsWith('http://') && !url.startsWith('https://');

    if (isRelative) {
        resolved = `${base}${url.startsWith('/') ? '' : '/'}${url}`;
    }

    // Attach token if directed to backend media endpoints (avoid third-party CDNs like Cloudinary)
    const isBackendHost = !base || resolved.startsWith(base);
    const isCloudinary = resolved.includes('res.cloudinary.com');
    if ((isBackendHost || resolved.includes('/media/')) && !isCloudinary) {
        try {
            const authStorage = sessionStorage.getItem('auth-context');
            if (authStorage) {
                const parsed = JSON.parse(authStorage);
                const token = matchesAccount(parsed?.state) ? parsed.state.access : null;
                if (token && !resolved.includes('token=')) {
                    const separator = resolved.includes('?') ? '&' : '?';
                    return `${resolved}${separator}token=${encodeURIComponent(token)}`;
                }
            }
        } catch (e) {
            console.warn("Failed to retrieve auth token for media url:", e);
        }
    }

    return resolved;
};

/**
 * Determines whether a file URL or metadata hint represents a PDF document.
 */
export const isPdfFile = (url, { fileName = '', documentType = '' } = {}) => {
    if (documentType === 'aic' || documentType === 'mao_certificate') return true;
    if (typeof fileName === 'string' && fileName.toLowerCase().endsWith('.pdf')) return true;
    if (!url || typeof url !== 'string') return false;
    const lower = url.toLowerCase();
    return (
        lower.endsWith('.pdf') ||
        lower.includes('.pdf?') ||
        lower.includes('application/pdf') ||
        lower.startsWith('data:application/pdf')
    );
};

/**
 * Returns true when a URL points to the backend API/media host rather than
 * a local blob/data URL or a third-party CDN like Cloudinary.
 */
export const isBackendMediaUrl = (url) => {
    if (!url || typeof url !== 'string') return false;
    if (url.startsWith('blob:') || url.startsWith('data:')) return false;
    if (url.includes('res.cloudinary.com')) return false;
    const base = (import.meta.env.VITE_BASE_URL || '').replace(/\/$/, '');
    const isRelative = !url.startsWith('http://') && !url.startsWith('https://');
    if (isRelative) return true;
    return (!base || url.startsWith(base)) && url.includes('/media/');
};

/**
 * Resolves a backend media URL to an absolute URL without any ?token= query
 * parameter, suitable for authenticated Axios requests using Bearer headers.
 */
export const stripMediaQueryToken = (url) => {
    if (!url || typeof url !== 'string') return '';
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;
    const base = (import.meta.env.VITE_BASE_URL || '').replace(/\/$/, '');
    const isRelative = !url.startsWith('http://') && !url.startsWith('https://');
    const resolved = isRelative ? `${base}${url.startsWith('/') ? '' : '/'}${url}` : url;
    try {
        const parsed = new URL(resolved);
        parsed.searchParams.delete('token');
        return parsed.toString();
    } catch {
        return resolved;
    }
};


