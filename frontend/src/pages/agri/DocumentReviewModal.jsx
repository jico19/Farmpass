import { useState } from 'react';
import { withAnimatedDialog } from '../../lib/withAnimatedDialog';
import { X, Eye, Check, Lock, AlertCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import FileViewerModal from '../../components/ui/FileViewerModal';
import ConfirmationModal from '../../components/ui/ConfirmationModal';
import RemarksSelector from '../../components/ui/RemarksSelector';
import { KYC_DOCUMENT_REMARKS, getSelectedTone, parseRemarks } from '../../constants/remarksPresets';

const REQUIRED_DOC_TYPES = ['handlers_license', 'transport_carrier_reg'];

const STATUS_LABELS = {
    VERIFIED: 'Verified',
    PENDING_REVIEW: 'Waiting for Review',
    REJECTED: 'Not Approved',
    UNVERIFIED: 'Unverified',
};

/**
 * Standing Document Verification Modal for MAO Officers
 */
const DocumentReviewModal = ({ farmer, onClose, onApprove, onReject, isSubmitting }) => {
    const [remarks, setRemarks] = useState(farmer.verification_remarks || "");
    const [hasEmptyOther, setHasEmptyOther] = useState(false);
    const [selectedTone, setSelectedTone] = useState(() =>
        getSelectedTone(parseRemarks(farmer.verification_remarks || "", KYC_DOCUMENT_REMARKS).selected, KYC_DOCUMENT_REMARKS)
    );
    const [remarksError, setRemarksError] = useState("");
    const [previewDoc, setPreviewDoc] = useState(null);
    const [viewedTypes, setViewedTypes] = useState([]);
    const [pendingAction, setPendingAction] = useState(null); // 'approve' | 'reject' | null
    const docs = farmer.farmer_documents || [];

    const attachedTypes = REQUIRED_DOC_TYPES.filter(dtype => {
        const d = docs.find(doc => doc.document_type === dtype);
        return d && d.file;
    });
    const hasAllRequiredDocs = attachedTypes.length === REQUIRED_DOC_TYPES.length;
    const unviewedCount = attachedTypes.filter(dtype => !viewedTypes.includes(dtype)).length;

    const buildDocEdits = (docList) => {
        const initial = {};
        (docList || []).forEach((d) => {
            initial[d.document_type] = {
                license_number: d.license_number || "",
                expiration_date: d.expiration_date || "",
            };
        });
        return initial;
    };

    const [prevFarmerId, setPrevFarmerId] = useState(farmer.id);
    const [docEdits, setDocEdits] = useState(() => buildDocEdits(docs));

    if (farmer.id !== prevFarmerId) {
        setPrevFarmerId(farmer.id);
        setRemarks(farmer.verification_remarks || "");
        setHasEmptyOther(false);
        setSelectedTone(
            getSelectedTone(parseRemarks(farmer.verification_remarks || "", KYC_DOCUMENT_REMARKS).selected, KYC_DOCUMENT_REMARKS)
        );
        setRemarksError("");
        setViewedTypes([]);
        setPendingAction(null);
        setDocEdits(buildDocEdits(farmer.farmer_documents));
    }

    const handleEditChange = (dtype, field, val) => {
        setDocEdits((prev) => ({
            ...prev,
            [dtype]: {
                ...prev[dtype],
                [field]: val,
            },
        }));
    };

    const docLabels = {
        handlers_license: "Handler's License (BAI)",
        transport_carrier_reg: "Transport License / Vehicle OR-CR",
    };

    const handleRemarksChange = (value, meta) => {
        setRemarks(value);
        setHasEmptyOther(meta.hasEmptyOther);
        setSelectedTone(meta.selectedTone ?? null);
        if (!meta.hasEmptyOther && value.trim()) {
            setRemarksError("");
        } else if (!meta.hasEmptyOther) {
            setRemarksError("");
        }
    };

    const handleRequestApprove = () => {
        if (hasEmptyOther) {
            const msg = "Please specify your custom remark for 'Others'.";
            setRemarksError(msg);
            toast.error('Custom Remark Required', { description: msg });
            return;
        }
        if (selectedTone === 'issue') {
            const msg = 'Cannot approve while not-approved issue remarks are selected.';
            setRemarksError(msg);
            toast.error('Conflicting Remarks', { description: msg });
            return;
        }
        setRemarksError("");
        setPendingAction('approve');
    };

    const handleRequestReject = () => {
        if (hasEmptyOther) {
            const msg = "Please specify your custom remark for 'Others'.";
            setRemarksError(msg);
            toast.error('Custom Remark Required', { description: msg });
            return;
        }
        if (selectedTone === 'positive') {
            const msg = 'Please select a not-approved reason instead of an approval note.';
            setRemarksError(msg);
            toast.error('Conflicting Remarks', { description: msg });
            return;
        }
        if (!remarks.trim()) {
            const msg = 'Please select at least one reason why the documents were not approved.';
            setRemarksError(msg);
            toast.error('Remarks Required', {
                description: 'Please explain why the documents were not approved so the farmer knows what to fix.',
            });
            return;
        }
        setRemarksError("");
        setPendingAction('reject');
    };

    const handleConfirmAction = async () => {
        if (pendingAction === 'approve') {
            await onApprove(remarks, docEdits);
        } else if (pendingAction === 'reject') {
            await onReject(remarks.trim());
        }
        setPendingAction(null);
    };

    const statusLabel = STATUS_LABELS[farmer.verification_status] || farmer.verification_status || 'Unverified';

    return (
        <div
            onClick={(e) => { if (e.target === e.currentTarget && !isSubmitting) onClose(); }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-4"
        >
            <div className="bg-white border border-stone-200 rounded-xl max-w-3xl w-full p-6 space-y-6 shadow-xl max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-start border-b border-stone-200/80 pb-4">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">Account Verification Review</span>
                            <span className="text-xs font-semibold uppercase px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200/60">
                                {statusLabel}
                            </span>
                        </div>
                        <h2 className="text-xl font-bold text-stone-900 tracking-tight mt-1">
                            {farmer.first_name} {farmer.last_name}
                        </h2>
                        <p className="text-xs text-stone-600 font-mono">@{farmer.username} • {farmer.phone_no} • {farmer.barangay_name || 'No Barangay'}</p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSubmitting}
                        aria-label="Close verification review"
                        className="text-stone-500 hover:text-stone-800 p-1.5 rounded-lg hover:bg-stone-100 transition-colors disabled:opacity-50"
                    >
                        <X size={18} aria-hidden="true" />
                    </button>
                </div>

                {/* Document Cards */}
                <div className="space-y-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-stone-600">Submitted Standing Documents &amp; OCR Data</p>
                    
                    {REQUIRED_DOC_TYPES.map((dtype) => {
                        const doc = docs.find((d) => d.document_type === dtype);
                        const edit = docEdits[dtype] || {};
                        const licenseId = `kyc-${dtype}-license`;
                        const expiryId = `kyc-${dtype}-expiry`;

                        return (
                            <div key={dtype} className="p-4 border border-stone-200/80 bg-stone-50/50 rounded-xl space-y-3">
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <h3 className="font-semibold text-stone-800 text-xs">{docLabels[dtype]}</h3>
                                        {doc?.file ? (
                                            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-green-50 text-green-700 border border-green-200/80">
                                                On File
                                            </span>
                                        ) : (
                                            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200/80">
                                                Missing
                                            </span>
                                        )}
                                        {doc?.ocr_status === 'PROCESSED' && (
                                            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200/80">
                                                OCR Processed
                                            </span>
                                        )}
                                    </div>

                                    {doc?.file ? (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (!viewedTypes.includes(dtype)) {
                                                    setViewedTypes(prev => [...prev, dtype]);
                                                }
                                                setPreviewDoc({
                                                    url: doc.file,
                                                    title: `${docLabels[dtype]} - ${farmer.first_name} ${farmer.last_name}`,
                                                    subtitle: edit.license_number ? `Extracted License: ${edit.license_number}` : undefined
                                                });
                                            }}
                                            className={`btn-tactile px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer border rounded-lg shadow-2xs ${
                                                viewedTypes.includes(dtype) 
                                                    ? 'bg-green-50 text-green-800 border-green-300' 
                                                    : 'bg-white text-stone-800 border-stone-200 hover:bg-stone-50'
                                            }`}
                                        >
                                            <Eye size={12} className="text-green-700" aria-hidden="true" /> {viewedTypes.includes(dtype) ? "Viewed" : "View Document"}
                                        </button>
                                    ) : (
                                        <span className="text-xs text-stone-500 italic font-medium">No file attached</span>
                                    )}
                                </div>

                                {doc?.file && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-stone-200/60">
                                        <div>
                                            <label htmlFor={licenseId} className="block text-xs font-semibold text-stone-600 mb-1">
                                                License / Pass / Reg No.
                                            </label>
                                            <input
                                                id={licenseId}
                                                type="text"
                                                value={edit.license_number || ""}
                                                onChange={(e) => handleEditChange(dtype, "license_number", e.target.value)}
                                                placeholder="License number..."
                                                className="h-9 w-full bg-white border border-stone-200 text-stone-800 text-xs px-2.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-green-700 focus:border-green-700 font-mono shadow-2xs transition-colors"
                                            />
                                        </div>

                                        <div>
                                            <label htmlFor={expiryId} className="block text-xs font-semibold text-stone-600 mb-1">
                                                Expiration Date
                                            </label>
                                            <input
                                                id={expiryId}
                                                type="date"
                                                value={edit.expiration_date || ""}
                                                onChange={(e) => handleEditChange(dtype, "expiration_date", e.target.value)}
                                                className="h-9 w-full bg-white border border-stone-200 text-stone-800 text-xs px-2.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-green-700 focus:border-green-700 shadow-2xs transition-colors"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* Remarks / Rejection Reason */}
                <div className="space-y-2 pt-2 border-t border-stone-200/80">
                    <p className="block text-xs font-semibold text-stone-700">
                        Validation Remarks / Reason (Required if Not Approving)
                    </p>
                    <RemarksSelector
                        key={farmer.id}
                        groups={KYC_DOCUMENT_REMARKS}
                        initialValue={farmer.verification_remarks || ""}
                        onChange={handleRemarksChange}
                        disabled={isSubmitting}
                        error={remarksError}
                        idPrefix="kyc-review-remarks"
                        otherPlaceholder="Enter custom feedback or reason for the farmer (sent via SMS/notification)..."
                        compact
                    />
                </div>

                {!hasAllRequiredDocs && (
                    <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-medium rounded-xl flex items-center gap-2">
                        <AlertCircle size={15} className="text-red-600 shrink-0" aria-hidden="true" />
                        <span>Both required standing documents (Handler&apos;s License and Transport License / OR-CR) must be on file before approving.</span>
                    </div>
                )}

                {hasAllRequiredDocs && unviewedCount > 0 && (
                    <div className="p-3 bg-amber-50 border border-amber-200/80 text-amber-900 text-xs font-medium rounded-xl flex items-center gap-2">
                        <Lock size={15} className="text-amber-700 shrink-0" aria-hidden="true" />
                        <span>Action Required: Please click and view all submitted files above before approving. ({unviewedCount} unreviewed {unviewedCount === 1 ? 'document' : 'documents'} remaining)</span>
                    </div>
                )}

                {/* Actions */}
                <div className="flex flex-col sm:flex-row justify-end gap-3 pt-3 border-t border-stone-200/80">
                    <button
                        type="button"
                        onClick={handleRequestReject}
                        disabled={isSubmitting || selectedTone === 'positive'}
                        title={selectedTone === 'positive' ? "Select a not-approved reason instead of an approval note" : undefined}
                        className="btn-tactile px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isSubmitting && pendingAction === 'reject' ? (
                            <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Processing...</>
                        ) : (
                            <><X size={14} aria-hidden="true" /> Mark Not Approved</>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={handleRequestApprove}
                        disabled={isSubmitting || !hasAllRequiredDocs || unviewedCount > 0 || selectedTone === 'issue'}
                        title={
                            !hasAllRequiredDocs
                                ? "Both documents must be uploaded"
                                : unviewedCount > 0
                                    ? "View all attached documents first"
                                    : selectedTone === 'issue'
                                        ? "Clear issue remarks to approve verification"
                                        : undefined
                        }
                        className="btn-tactile px-5 py-2 bg-green-700 hover:bg-green-600 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        {isSubmitting && pendingAction === 'approve' ? (
                            <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</>
                        ) : (
                            <><Check size={14} aria-hidden="true" /> Approve &amp; Save Verification</>
                        )}
                    </button>
                </div>

                {/* Confirmation Modal */}
                <ConfirmationModal
                    isOpen={Boolean(pendingAction)}
                    onClose={() => !isSubmitting && setPendingAction(null)}
                    onYes={handleConfirmAction}
                    title={pendingAction === 'approve' ? 'Approve Farmer Verification?' : 'Mark Documents Not Approved?'}
                    message={
                        pendingAction === 'approve'
                            ? `Verify ${farmer.first_name} ${farmer.last_name}'s standing documents and unlock permit applications?`
                            : `Return ${farmer.first_name} ${farmer.last_name}'s documents as not approved and send your remarks via SMS/notification?`
                    }
                    yesText={pendingAction === 'approve' ? 'Yes, Approve' : 'Yes, Return'}
                    yesVariant={pendingAction === 'approve' ? 'success' : 'danger'}
                    type={pendingAction === 'approve' ? 'success' : 'warning'}
                    isSubmitting={isSubmitting}
                />

                {/* Built-in Document Viewer Modal */}
                <FileViewerModal
                    isOpen={!!previewDoc}
                    onClose={() => setPreviewDoc(null)}
                    fileUrl={previewDoc?.url}
                    title={previewDoc?.title}
                    subtitle={previewDoc?.subtitle}
                />
            </div>
        </div>
    );
};

export default withAnimatedDialog(DocumentReviewModal, { when: (props) => props.isOpen !== false && Boolean(props.farmer) });
