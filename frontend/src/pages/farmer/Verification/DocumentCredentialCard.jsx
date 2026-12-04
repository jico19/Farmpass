import Skeleton from 'react-loading-skeleton';
import {
    CheckCircle2,
    Clock,
    AlertCircle,
    Eye,
    Download,
    RefreshCw,
    FileCheck,
    Calendar,
    Hash,
} from 'lucide-react';
import { getAuthenticatedMediaUrl } from '../../../lib/utils';
import { expirationLabel } from '../../../lib/licenseExpiry';
import DocumentDropzone from './DocumentDropzone';
import {
    getDocumentStatusMeta,
    getExpirySeverity,
} from './verificationConfig';

const BADGE_TONES = {
    success: 'bg-green-50 text-green-700 border-green-600/30',
    warning: 'bg-amber-50 text-amber-800 border-amber-500/35',
    danger: 'bg-red-50 text-red-700 border-red-500/35',
    info: 'bg-sky-50 text-sky-700 border-sky-600/30',
    neutral: 'bg-stone-100 text-stone-600 border-stone-200',
};

const BADGE_ICONS = {
    success: CheckCircle2,
    warning: Clock,
    danger: AlertCircle,
    info: FileCheck,
    neutral: null,
};

function formatUploadedDate(value) {
    if (!value) return null;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-PH', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'Asia/Manila',
    });
}

const DocumentCredentialCard = ({
    config,
    index,
    total,
    accountStatus,
    existing,
    docIssues = [],
    isEditing,
    canCancelEdit,
    stagedFile,
    stagedPreview,
    fileError,
    licenseNumber,
    expirationDate,
    isDirty,
    loading,
    disabled,
    onStartEdit,
    onCancelEdit,
    onFileSelect,
    onFileRemove,
    onLicenseNumberChange,
    onExpirationDateChange,
    onPreviewFile,
}) => {
    if (loading) {
        return (
            <div className="bg-white border border-stone-200 rounded-xl shadow-xs p-4 sm:p-5 space-y-4">
                <div className="space-y-2 pb-3 border-b border-stone-100">
                    <Skeleton width="35%" height={14} />
                    <Skeleton width="70%" height={22} />
                    <Skeleton width="55%" height={14} />
                </div>
                <Skeleton height={116} borderRadius={8} />
                <div className="flex gap-2">
                    <Skeleton width={96} height={38} borderRadius={8} />
                    <Skeleton width={96} height={38} borderRadius={8} />
                </div>
            </div>
        );
    }

    const statusMeta = getDocumentStatusMeta({
        existing,
        docIssues,
        hasStagedFile: Boolean(stagedFile),
    });
    const BadgeIcon = BADGE_ICONS[statusMeta.tone];

    // Show actionable issue chips without repeating "Not verified by MAO" while simply waiting for review
    const visibleIssues = docIssues.filter((issue) => {
        if (
            issue === 'Not verified by MAO' &&
            accountStatus === 'PENDING_REVIEW' &&
            existing?.file
        ) {
            return false;
        }
        if (issue === 'Missing document' && !existing) {
            return false;
        }
        return true;
    });

    const expirySeverity = getExpirySeverity(existing?.expiration_date, docIssues);
    const expiryColorClass =
        expirySeverity === 'danger'
            ? 'text-red-700 font-bold'
            : expirySeverity === 'warning'
            ? 'text-amber-700 font-semibold'
            : 'text-stone-800 font-semibold';

    const uploadedLabel = formatUploadedDate(existing?.uploaded_at);

    const cardBorderClass = isDirty
        ? 'border-green-700/50 ring-1 ring-green-700/15'
        : statusMeta.tone === 'danger'
        ? 'border-red-300'
        : 'border-stone-200';

    return (
        <article
            className={`bg-white border rounded-xl shadow-xs flex flex-col min-w-0 transition-all ${cardBorderClass}`}
        >
            {/* Card Header */}
            <div className="p-4 sm:p-5 border-b border-stone-100 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-400">
                        Credential {index + 1} of {total}
                    </span>
                    <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-black uppercase tracking-widest ${
                            BADGE_TONES[statusMeta.tone]
                        }`}
                    >
                        {BadgeIcon && <BadgeIcon size={12} aria-hidden="true" />}
                        {statusMeta.label}
                    </span>
                </div>

                <div>
                    <h3 className="text-base sm:text-lg font-black text-stone-800 tracking-tight leading-snug">
                        {config.title}
                    </h3>
                    <p className="text-xs font-medium text-stone-500 mt-0.5">
                        {config.subtitle}
                    </p>
                </div>

                {visibleIssues.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                        {visibleIssues.map((issue) => (
                            <span
                                key={issue}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-[11px] font-semibold"
                            >
                                <AlertCircle size={12} aria-hidden="true" />
                                {issue}
                            </span>
                        ))}
                    </div>
                )}
            </div>

            {/* Card Body: State-Adaptive Read-Only vs Upload/Edit */}
            <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                {!isEditing ? (
                    <>
                        <div className="space-y-3.5">
                            <p className="text-xs text-stone-500 leading-relaxed">
                                {config.description}
                            </p>

                            {/* Structured Credential Metadata */}
                            <dl className="rounded-lg bg-stone-50 border border-stone-200/80 divide-y divide-stone-200/70">
                                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                                    <dt className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-stone-500 pt-0.5 shrink-0">
                                        <Hash size={12} aria-hidden="true" />
                                        License / Reg No.
                                    </dt>
                                    <dd className="text-right min-w-0">
                                        <span className="block text-sm font-mono font-semibold text-stone-800 break-all">
                                            {existing?.license_number || (
                                                <span className="font-sans font-normal text-stone-400">
                                                    {existing?.ocr_status === 'PENDING'
                                                        ? 'Reading file...'
                                                        : 'Not provided'}
                                                </span>
                                            )}
                                        </span>
                                    </dd>
                                </div>

                                <div className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                                    <dt className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-stone-500 pt-0.5 shrink-0">
                                        <Calendar size={12} aria-hidden="true" />
                                        Expiration
                                    </dt>
                                    <dd className="text-right min-w-0">
                                        <span className={`block text-sm ${expiryColorClass}`}>
                                            {expirationLabel(existing?.expiration_date)}
                                        </span>
                                        {existing?.ocr_status === 'PENDING' && (
                                            <span className="inline-block mt-0.5 text-[11px] font-semibold text-amber-700 animate-pulse">
                                                OCR reading file...
                                            </span>
                                        )}
                                    </dd>
                                </div>

                                {uploadedLabel && (
                                    <div className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                                        <dt className="text-[10px] font-black uppercase tracking-widest text-stone-400">
                                            Last Uploaded
                                        </dt>
                                        <dd className="font-medium text-stone-600">
                                            {uploadedLabel}
                                        </dd>
                                    </div>
                                )}
                            </dl>

                            {existing?.ocr_status === 'FAILED' && (
                                <p
                                    role="status"
                                    className="rounded-lg bg-stone-50 border border-stone-200 px-3 py-2 text-xs text-stone-600 leading-relaxed"
                                >
                                    Automatic reading could not extract text. Your file is saved for MAO review, or you can enter the license number and expiration manually.
                                </p>
                            )}
                        </div>

                        {/* Single, Non-Duplicated Action Row */}
                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-stone-100">
                            {existing?.file && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onPreviewFile({
                                                url: existing.file,
                                                title: config.title,
                                                subtitle: existing.license_number
                                                    ? `License / Reg: ${existing.license_number}`
                                                    : undefined,
                                            })
                                        }
                                        className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors"
                                    >
                                        <Eye size={14} aria-hidden="true" />
                                        Preview
                                    </button>
                                    <a
                                        href={getAuthenticatedMediaUrl(existing.file)}
                                        download
                                        target="_blank"
                                        rel="noreferrer"
                                        className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-colors"
                                    >
                                        <Download size={14} aria-hidden="true" />
                                        Download
                                    </a>
                                </>
                            )}

                            <button
                                type="button"
                                disabled={disabled}
                                onClick={onStartEdit}
                                className="sm:ml-auto min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                            >
                                <RefreshCw size={14} aria-hidden="true" />
                                Replace / Renew
                            </button>
                        </div>
                    </>
                ) : (
                    <div className="space-y-4">
                        {/* Existing on-file strip when replacing/updating */}
                        {existing?.file ? (
                            <div className="rounded-lg bg-stone-50 border border-stone-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0 text-xs text-stone-600">
                                    <FileCheck
                                        size={14}
                                        className="text-green-700 shrink-0"
                                        aria-hidden="true"
                                    />
                                    <span className="truncate font-medium">
                                        Current file on record
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onPreviewFile({
                                                url: existing.file,
                                                title: `${config.title} — Current File`,
                                                subtitle: existing.license_number
                                                    ? `License / Reg: ${existing.license_number}`
                                                    : undefined,
                                            })
                                        }
                                        className="font-bold text-green-700 hover:underline shrink-0"
                                    >
                                        Preview
                                    </button>
                                </div>
                                {canCancelEdit && (
                                    <button
                                        type="button"
                                        disabled={disabled}
                                        onClick={onCancelEdit}
                                        className="min-h-[36px] px-2.5 py-1 rounded-md text-xs font-bold text-stone-600 hover:text-stone-900 hover:bg-stone-200/60 transition-colors"
                                    >
                                        Cancel
                                    </button>
                                )}
                            </div>
                        ) : (
                            <p className="text-xs text-stone-500 leading-relaxed">
                                {config.description}
                            </p>
                        )}

                        {/* File Upload Dropzone */}
                        <DocumentDropzone
                            id={`file-input-${config.type}`}
                            label="Document Photo or PDF"
                            file={stagedFile}
                            preview={stagedPreview}
                            hasExistingFile={Boolean(existing?.file)}
                            error={fileError}
                            disabled={disabled}
                            onFileSelect={onFileSelect}
                            onFileRemove={onFileRemove}
                            onPreviewStaged={() =>
                                stagedPreview &&
                                onPreviewFile({
                                    url: stagedPreview,
                                    title: config.title,
                                    subtitle: 'New upload — not submitted yet',
                                })
                            }
                        />

                        {/* Optional Metadata Inputs */}
                        <div className="pt-3 border-t border-stone-100 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                                <span className="text-xs font-bold text-stone-700">
                                    Document Details (Optional)
                                </span>
                                <span className="text-[11px] text-stone-500">
                                    Auto-filled by OCR if left blank
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="min-w-0">
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                        <label
                                            htmlFor={`license-${config.type}`}
                                            className="block text-[10px] font-black uppercase tracking-widest text-stone-600"
                                        >
                                            License / Reg Number
                                        </label>
                                    </div>
                                    <input
                                        id={`license-${config.type}`}
                                        type="text"
                                        disabled={disabled}
                                        value={licenseNumber}
                                        onChange={(e) => onLicenseNumberChange(e.target.value)}
                                        placeholder={config.placeholder}
                                        className="w-full h-11 sm:h-10 px-3 py-2 rounded-lg border border-stone-200 bg-white text-sm font-mono text-stone-800 placeholder:font-sans placeholder:text-stone-400 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs transition-all disabled:bg-stone-50"
                                    />
                                </div>

                                <div className="min-w-0">
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                        <label
                                            htmlFor={`expiry-${config.type}`}
                                            className="block text-[10px] font-black uppercase tracking-widest text-stone-600"
                                        >
                                            Expiration Date
                                        </label>
                                        {existing?.ocr_status === 'PENDING' && !stagedFile && (
                                            <span className="text-[10px] font-bold text-amber-700 animate-pulse">
                                                Reading...
                                            </span>
                                        )}
                                    </div>
                                    <input
                                        id={`expiry-${config.type}`}
                                        type="date"
                                        disabled={disabled}
                                        value={expirationDate}
                                        onChange={(e) => onExpirationDateChange(e.target.value)}
                                        className="w-full h-11 sm:h-10 px-3 py-2 rounded-lg border border-stone-200 bg-white text-sm text-stone-800 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs transition-all disabled:bg-stone-50"
                                    />
                                </div>
                            </div>

                            {existing?.ocr_status === 'FAILED' && !stagedFile && (
                                <p
                                    role="status"
                                    className="rounded-lg bg-stone-50 border border-stone-200 px-3 py-2 text-xs text-stone-600 leading-relaxed"
                                >
                                    Automatic reading failed on your saved file. You can enter the details above or upload a clearer photo.
                                </p>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </article>
    );
};

export default DocumentCredentialCard;
