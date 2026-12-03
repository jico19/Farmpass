import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
    ShieldCheck,
    ArrowLeft,
    ArrowRight,
    AlertCircle,
    RefreshCw,
    Send,
    X,
} from 'lucide-react';
import { api } from '../../../lib/api';
import { getErrorMessage } from '../../../lib/utils';
import useAuthStore from '../../../store/authStore';
import FileViewerModal from '../../../components/ui/FileViewerModal';
import ConfirmationModal from '../../../components/ui/ConfirmationModal';
import VerificationStatusBanner from './VerificationStatusBanner';
import DocumentCredentialCard from './DocumentCredentialCard';
import {
    DOC_CONFIG,
    ACCEPTED_MIME_TYPES,
    MAX_FILE_SIZE_BYTES,
    shouldDefaultToEditMode,
} from './verificationConfig';

const DocumentVerificationPage = () => {
    const { user, updateUser, fetchUserProfile } = useAuthStore();
    const queryClient = useQueryClient();

    // Local staged edits
    const [files, setFiles] = useState({});
    const [previews, setPreviews] = useState({});
    const [fileErrors, setFileErrors] = useState({});
    const [expirations, setExpirations] = useState({});
    const [licenseNumbers, setLicenseNumbers] = useState({});
    const [editingTypes, setEditingTypes] = useState({});
    const [viewerDoc, setViewerDoc] = useState(null);
    const [showConfirmModal, setShowConfirmModal] = useState(false);

    // Fetch standing credentials & auto-poll every 3s while OCR is running
    const {
        data: docData,
        isLoading: documentsLoading,
        isError: documentsError,
        refetch: refetchDocuments,
    } = useQuery({
        queryKey: ['farmer-documents'],
        queryFn: async () => {
            const res = await api.get('/user/documents/');
            return res.data;
        },
        refetchInterval: (query) => {
            const docs = query.state.data?.documents || [];
            const hasPendingOCR = docs.some((d) => d.ocr_status === 'PENDING');
            return hasPendingOCR ? 3000 : false;
        },
    });

    useEffect(() => {
        if (
            docData?.verification_status &&
            docData.verification_status !== user?.verification_status
        ) {
            updateUser({
                verification_status: docData.verification_status,
                verification_remarks: docData.verification_remarks,
            });
        }
    }, [docData, updateUser, user?.verification_status]);

    const status = docData
        ? docData.verification_status
        : documentsLoading
        ? null
        : user?.verification_status || 'UNVERIFIED';
    const storedStatus = docData
        ? docData.stored_verification_status
        : documentsLoading
        ? null
        : user?.verification_status;
    const remarks = docData?.verification_remarks || user?.verification_remarks;

    const existingDocsMap = useMemo(() => {
        const map = {};
        if (docData?.documents) {
            docData.documents.forEach((d) => {
                map[d.document_type] = d;
            });
        }
        return map;
    }, [docData]);

    // Determine which document types have submittable changes (new file OR edited metadata on an existing doc)
    const dirtyDocTypes = useMemo(() => {
        return DOC_CONFIG.map((cfg) => cfg.type).filter((type) => {
            const existing = existingDocsMap[type];
            if (files[type]) return true;
            if (!existing) return false;

            const existingLicense = existing.license_number || '';
            const existingExpiry = existing.expiration_date || '';
            const editedLicense =
                licenseNumbers[type] !== undefined
                    ? licenseNumbers[type].trim()
                    : existingLicense;
            const editedExpiry =
                expirations[type] !== undefined ? expirations[type] : existingExpiry;

            const licenseChanged =
                licenseNumbers[type] !== undefined &&
                editedLicense !== '' &&
                editedLicense !== existingLicense;
            const expiryChanged =
                expirations[type] !== undefined &&
                editedExpiry !== '' &&
                editedExpiry !== existingExpiry;

            return licenseChanged || expiryChanged;
        });
    }, [existingDocsMap, files, licenseNumbers, expirations]);

    const hasChanges = dirtyDocTypes.length > 0;

    const needsReverificationConfirm = useMemo(() => {
        if (!hasChanges) return false;
        if (status === 'VERIFIED' || status === 'PENDING_REVIEW') return true;
        return dirtyDocTypes.some((type) => existingDocsMap[type]?.is_verified);
    }, [hasChanges, status, dirtyDocTypes, existingDocsMap]);

    const verifiedCount = DOC_CONFIG.filter(
        (cfg) => existingDocsMap[cfg.type]?.is_verified && existingDocsMap[cfg.type]?.file
    ).length;

    const uploadedCount = DOC_CONFIG.filter(
        (cfg) => Boolean(existingDocsMap[cfg.type]?.file)
    ).length;

    const handleFileSelect = (type, file) => {
        if (!file) return;
        if (!ACCEPTED_MIME_TYPES.includes(file.type) || file.size > MAX_FILE_SIZE_BYTES) {
            const errorMsg = 'Choose a JPG, PNG, or PDF file no larger than 10 MB.';
            setFileErrors((prev) => ({ ...prev, [type]: errorMsg }));
            toast.error(errorMsg);
            return;
        }

        setFileErrors((prev) => {
            const next = { ...prev };
            delete next[type];
            return next;
        });
        setFiles((prev) => ({ ...prev, [type]: file }));

        if (file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onload = () => {
                setPreviews((prev) => ({ ...prev, [type]: reader.result }));
            };
            reader.readAsDataURL(file);
        } else {
            setPreviews((prev) => {
                const next = { ...prev };
                delete next[type];
                return next;
            });
        }
    };

    const handleFileRemove = (type) => {
        setFiles((prev) => {
            const next = { ...prev };
            delete next[type];
            return next;
        });
        setPreviews((prev) => {
            const next = { ...prev };
            delete next[type];
            return next;
        });
        setFileErrors((prev) => {
            const next = { ...prev };
            delete next[type];
            return next;
        });
    };

    const handleLicenseNumberChange = (type, value) => {
        setLicenseNumbers((prev) => ({ ...prev, [type]: value }));
    };

    const handleExpirationDateChange = (type, value) => {
        setExpirations((prev) => ({ ...prev, [type]: value }));
    };

    const handleStartEdit = (type) => {
        setEditingTypes((prev) => ({ ...prev, [type]: true }));
    };

    const handleCancelEdit = (type) => {
        handleFileRemove(type);
        setExpirations((prev) => {
            const next = { ...prev };
            delete next[type];
            return next;
        });
        setLicenseNumbers((prev) => {
            const next = { ...prev };
            delete next[type];
            return next;
        });
        setEditingTypes((prev) => {
            const next = { ...prev };
            delete next[type];
            return next;
        });
    };

    const handleDiscardAll = () => {
        setFiles({});
        setPreviews({});
        setFileErrors({});
        setExpirations({});
        setLicenseNumbers({});
        setEditingTypes({});
    };

    const uploadMutation = useMutation({
        mutationFn: async () => {
            const formData = new FormData();
            dirtyDocTypes.forEach((type) => {
                if (files[type]) {
                    formData.append(type, files[type]);
                }
                const expiryVal = expirations[type];
                if (expiryVal) {
                    formData.append(`${type}_expiry`, expiryVal);
                }
                const licenseVal = licenseNumbers[type]?.trim();
                if (licenseVal) {
                    formData.append(`${type}_license_number`, licenseVal);
                }
            });

            const res = await api.post('/user/documents/', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            return res.data;
        },
        onSuccess: (data) => {
            setShowConfirmModal(false);
            toast.success('Documents submitted', {
                description: 'Your credentials are saved and waiting for MAO review.',
            });
            updateUser({
                verification_status: data.verification_status,
                verification_remarks: data.verification_remarks,
            });
            queryClient.setQueryData(['farmer-documents'], data);
            queryClient.invalidateQueries({ queryKey: ['farmer-documents'] });
            handleDiscardAll();
            fetchUserProfile();
        },
        onError: (err) => {
            setShowConfirmModal(false);
            const msg = getErrorMessage(err, 'Could not submit your documents. Please try again.');
            toast.error('Submission failed', { description: msg });
        },
    });

    const handleSubmitClick = () => {
        if (!hasChanges || uploadMutation.isPending) return;
        if (needsReverificationConfirm) {
            setShowConfirmModal(true);
            return;
        }
        uploadMutation.mutate();
    };

    if (documentsError) {
        return (
            <div className="p-4 sm:p-6 md:p-8 max-w-5xl mx-auto">
                <div
                    role="alert"
                    className="bg-white border border-red-200 rounded-xl shadow-xs p-6 sm:p-8 text-center space-y-4"
                >
                    <div className="w-11 h-11 rounded-lg bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                        <AlertCircle size={20} aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                        <h2 className="text-base font-black text-stone-800">
                            Unable to load your documents
                        </h2>
                        <p className="text-sm text-stone-500">
                            We could not retrieve your verification records right now. Check your connection and try again.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => refetchDocuments()}
                        className="min-h-[44px] px-5 py-2.5 rounded-lg bg-green-700 hover:bg-green-600 text-white text-xs font-black uppercase tracking-widest shadow-xs inline-flex items-center gap-2 transition-colors"
                    >
                        <RefreshCw size={14} aria-hidden="true" />
                        Try Again
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div
            className={`p-4 sm:p-6 md:p-8 max-w-5xl mx-auto space-y-5 sm:space-y-6 ${
                hasChanges ? 'pb-28 sm:pb-24' : ''
            }`}
        >
            {/* Page Header */}
            <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-4 sm:pb-5">
                <div className="space-y-1.5 min-w-0">
                    <Link
                        to="/farmer"
                        className="inline-flex items-center gap-1.5 min-h-[32px] text-xs font-bold text-stone-500 hover:text-stone-800 uppercase tracking-widest transition-colors"
                    >
                        <ArrowLeft size={14} aria-hidden="true" />
                        Back to Dashboard
                    </Link>
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-green-50 border border-green-600/20 text-green-700 flex items-center justify-center shrink-0">
                            <ShieldCheck size={20} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h1 className="text-2xl md:text-3xl font-black text-stone-800 uppercase tracking-tight leading-none">
                                My Documents
                            </h1>
                            <p className="text-xs sm:text-sm text-stone-500 mt-1">
                                Standing credentials for Sariaya Municipal Agriculture Office (MAO)
                            </p>
                        </div>
                    </div>
                </div>

                {status === 'VERIFIED' && !hasChanges && (
                    <Link
                        to="/farmer/application/create"
                        className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2.5 rounded-lg bg-green-700 hover:bg-green-600 active:scale-[0.98] text-white text-xs font-black uppercase tracking-widest shadow-xs inline-flex items-center justify-center gap-2 transition-all shrink-0"
                    >
                        Request New Permit
                        <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                )}
            </header>

            {documentsLoading && (
                <span role="status" className="sr-only">
                    Loading your verification documents...
                </span>
            )}

            {/* Compact Status Banner + 3-Step Verification Progress */}
            <VerificationStatusBanner
                status={status}
                storedStatus={storedStatus}
                remarks={remarks}
                verifiedCount={verifiedCount}
                uploadedCount={uploadedCount}
                totalRequired={DOC_CONFIG.length}
                loading={documentsLoading}
            />

            {/* 2-Column Side-by-Side Credential Cards (Stacked on Mobile) */}
            <section aria-label="Required credentials">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                    {DOC_CONFIG.map((cfg, index) => {
                        const existing = existingDocsMap[cfg.type];
                        const docIssues = docData?.verification_issues?.[cfg.type] || [];
                        const defaultToEdit = shouldDefaultToEditMode({
                            existing,
                            docIssues,
                            accountStatus: status,
                        });
                        const isEditing = defaultToEdit || Boolean(editingTypes[cfg.type]);
                        const canCancelEdit = !defaultToEdit && Boolean(existing?.file);

                        const licenseValue =
                            licenseNumbers[cfg.type] !== undefined
                                ? licenseNumbers[cfg.type]
                                : existing?.license_number || '';
                        const expiryValue =
                            expirations[cfg.type] !== undefined
                                ? expirations[cfg.type]
                                : existing?.expiration_date || '';

                        return (
                            <DocumentCredentialCard
                                key={cfg.type}
                                config={cfg}
                                index={index}
                                total={DOC_CONFIG.length}
                                accountStatus={status}
                                existing={existing}
                                docIssues={docIssues}
                                isEditing={isEditing}
                                canCancelEdit={canCancelEdit}
                                stagedFile={files[cfg.type] || null}
                                stagedPreview={previews[cfg.type] || null}
                                fileError={fileErrors[cfg.type] || null}
                                licenseNumber={licenseValue}
                                expirationDate={expiryValue}
                                isDirty={dirtyDocTypes.includes(cfg.type)}
                                loading={documentsLoading}
                                disabled={uploadMutation.isPending}
                                onStartEdit={() => handleStartEdit(cfg.type)}
                                onCancelEdit={() => handleCancelEdit(cfg.type)}
                                onFileSelect={(file) => handleFileSelect(cfg.type, file)}
                                onFileRemove={() => handleFileRemove(cfg.type)}
                                onLicenseNumberChange={(val) =>
                                    handleLicenseNumberChange(cfg.type, val)
                                }
                                onExpirationDateChange={(val) =>
                                    handleExpirationDateChange(cfg.type, val)
                                }
                                onPreviewFile={setViewerDoc}
                            />
                        );
                    })}
                </div>
            </section>

            {/* Contextual Sticky Submit Bar — appears only when changes are staged */}
            {hasChanges && (
                <div
                    role="region"
                    aria-label="Submit document changes"
                    className="sticky bottom-[76px] lg:bottom-4 z-30 bg-white border border-stone-200 rounded-xl shadow-sm p-3.5 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full bg-green-600 shrink-0"
                        />
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-stone-800">
                                {dirtyDocTypes.length === 1
                                    ? '1 document ready to submit'
                                    : `${dirtyDocTypes.length} documents ready to submit`}
                            </p>
                            <p className="text-xs text-stone-500">
                                {needsReverificationConfirm
                                    ? 'Updating an active document will require MAO re-verification.'
                                    : 'Your files will be sent to MAO for review.'}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 sm:shrink-0">
                        <button
                            type="button"
                            disabled={uploadMutation.isPending}
                            onClick={handleDiscardAll}
                            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 shadow-2xs transition-colors disabled:opacity-50"
                        >
                            <X size={14} aria-hidden="true" />
                            Discard
                        </button>
                        <button
                            type="button"
                            disabled={documentsLoading || uploadMutation.isPending}
                            onClick={handleSubmitClick}
                            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[40px] px-5 py-2 rounded-lg bg-green-700 hover:bg-green-600 active:scale-[0.98] text-white text-xs font-black uppercase tracking-widest shadow-xs inline-flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                        >
                            {uploadMutation.isPending ? (
                                <>
                                    <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
                                    Uploading...
                                </>
                            ) : (
                                <>
                                    <Send size={14} aria-hidden="true" />
                                    {status === 'VERIFIED' ? 'Update Documents' : 'Send for Review'}
                                </>
                            )}
                        </button>
                    </div>
                </div>
            )}

            {/* In-App Confirmation Modal (Only when modifying Verified or Under-Review credentials) */}
            <ConfirmationModal
                isOpen={showConfirmModal}
                onClose={() => setShowConfirmModal(false)}
                onConfirm={() => uploadMutation.mutate()}
                isSubmitting={uploadMutation.isPending}
                type="warning"
                title="Re-verification Required"
                yesText="Yes, Update Documents"
                cancelText="Cancel"
                message={
                    <div className="normal-case tracking-normal text-sm text-stone-600 space-y-2.5">
                        <p>
                            Replacing or editing a document requires a fresh check from the Municipal Agriculture Office.
                        </p>
                        <p className="text-xs text-stone-500">
                            You will not be able to request new transport permits until MAO approves your update. Previously submitted permits keep their original documents.
                        </p>
                    </div>
                }
            />

            {/* In-App Document Preview Modal */}
            <FileViewerModal
                isOpen={!!viewerDoc}
                onClose={() => setViewerDoc(null)}
                fileUrl={viewerDoc?.url}
                title={viewerDoc?.title}
                subtitle={viewerDoc?.subtitle}
            />
        </div>
    );
};

export default DocumentVerificationPage;
