import { matchesAccount } from './browserAccount.js';
import { connectionMessage } from './connection.js';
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

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const YEAR_MONTH_REGEX = /^(\d{4})-(\d{2})$/;
const LOCAL_DATETIME_AMPM_REGEX = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i;

/**
 * Safely parses Date objects, date-only ISO strings (YYYY-MM-DD),
 * year-month strings (YYYY-MM), backend local timestamps (YYYY-MM-DD HH:MM AM/PM),
 * and full ISO timestamps without off-by-one-day timezone shifts.
 */
export const parseDateValue = (value) => {
    if (!value) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }
    if (typeof value !== 'string') {
        const d = new Date(value);
        return Number.isNaN(d.getTime()) ? null : d;
    }

    const trimmed = value.trim();
    if (!trimmed) return null;

    const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
    if (dateOnlyMatch) {
        const [, y, m, d] = dateOnlyMatch.map(Number);
        const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    const yearMonthMatch = YEAR_MONTH_REGEX.exec(trimmed);
    if (yearMonthMatch) {
        const [, y, m] = yearMonthMatch.map(Number);
        const date = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    const ampmMatch = LOCAL_DATETIME_AMPM_REGEX.exec(trimmed);
    if (ampmMatch) {
        const y = Number(ampmMatch[1]);
        const m = Number(ampmMatch[2]);
        const d = Number(ampmMatch[3]);
        let hours = Number(ampmMatch[4]);
        const minutes = Number(ampmMatch[5]);
        const seconds = ampmMatch[6] ? Number(ampmMatch[6]) : 0;
        const meridiem = ampmMatch[7].toUpperCase();
        if (meridiem === 'PM' && hours < 12) hours += 12;
        if (meridiem === 'AM' && hours === 12) hours = 0;
        const date = new Date(Date.UTC(y, m - 1, d, hours - 8, minutes, seconds));
        return Number.isNaN(date.getTime()) ? null : date;
    }

    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? null : date;
};

export const formatDate = (dateString, options = {}) => {
    const fallback = options.fallback ?? '—';
    if (!dateString) return fallback;
    const date = parseDateValue(dateString);
    if (!date) return fallback;

    if (options.chartFormat) {
        return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: PH_TIMEZONE });
    }

    const datePart = date.toLocaleDateString('en-PH', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: PH_TIMEZONE,
    });

    if (options.includeTime) {
        const timePart = date.toLocaleTimeString('en-PH', {
            hour: 'numeric',
            minute: '2-digit',
            second: options.showSeconds ? '2-digit' : undefined,
            hour12: true,
            timeZone: PH_TIMEZONE,
        });
        return `${datePart} at ${timePart}`;
    }

    return datePart;
};

export const formatDateRange = (start, end, separator = ' – ') => {
    const startFormatted = formatDate(start, { fallback: '' });
    const endFormatted = formatDate(end, { fallback: '' });
    if (!startFormatted && !endFormatted) return '—';
    if (!endFormatted || startFormatted === endFormatted) return startFormatted || endFormatted;
    if (!startFormatted) return endFormatted;
    return `${startFormatted}${separator}${endFormatted}`;
};

export const formatRelativeTime = (dateString) => {
    if (!dateString) return '';
    const date = parseDateValue(dateString);
    if (!date) return '';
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
    return formatDate(date);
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


