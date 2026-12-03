export const DOC_CONFIG = [
    {
        type: 'handlers_license',
        title: "Handler's License",
        subtitle: "Bureau of Animal Industry (BAI) Accreditation",
        description: "Official license permitting livestock handling and transport.",
        placeholder: "e.g. 2025-DARFO-IV-A-...",
    },
    {
        type: 'transport_carrier_reg',
        title: "Transport License / Vehicle Registration",
        subtitle: "Transport Carrier Registration or Vehicle OR/CR",
        description: "Valid certificate of registration and official receipt for the transport vehicle.",
        placeholder: "e.g. TrPASS-...",
    },
];

export const ACCEPTED_MIME_TYPES = [
    'image/jpeg',
    'image/png',
    'application/pdf',
];

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const VERIFICATION_STEPS = [
    { key: 'upload', shortLabel: 'Upload', label: 'Upload Credentials' },
    { key: 'review', shortLabel: 'Review', label: 'MAO Review' },
    { key: 'verified', shortLabel: 'Verified', label: 'Ready for Permits' },
];

export function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getVerificationStepIndex(status) {
    if (status === 'VERIFIED') return 2;
    if (status === 'PENDING_REVIEW') return 1;
    return 0;
}

export function getExpirySeverity(expirationDate, docIssues = [], today = new Date()) {
    if (docIssues.includes('Expired')) return 'danger';
    if (!expirationDate) return 'warning';
    const expiry = new Date(`${String(expirationDate).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(expiry.getTime())) return 'warning';
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const days = Math.round(
        (Date.UTC(expiry.getFullYear(), expiry.getMonth(), expiry.getDate()) -
            Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) /
            86400000
    );
    if (days < 0) return 'danger';
    if (days <= 30) return 'warning';
    return 'normal';
}

export function shouldDefaultToEditMode({ existing, docIssues = [], accountStatus }) {
    if (!existing || !existing.file) return true;
    if (
        docIssues.includes('Expired') ||
        docIssues.includes('Missing file') ||
        docIssues.includes('Missing document')
    ) {
        return true;
    }
    if (accountStatus === 'REJECTED' && !existing.is_verified) {
        return true;
    }
    return false;
}

export function getDocumentStatusMeta({ existing, docIssues = [], hasStagedFile }) {
    const blockingIssues = docIssues.filter((issue) => issue !== 'Not verified by MAO');
    if (hasStagedFile) {
        return {
            label: 'Ready to Submit',
            tone: 'info',
        };
    }
    if (existing && blockingIssues.length > 0) {
        return {
            label: 'Needs Attention',
            tone: 'danger',
        };
    }
    if (existing?.is_verified) {
        return {
            label: 'Verified',
            tone: 'success',
        };
    }
    if (existing?.file) {
        return {
            label: 'Waiting for Review',
            tone: 'warning',
        };
    }
    return {
        label: 'Missing',
        tone: 'neutral',
    };
}
