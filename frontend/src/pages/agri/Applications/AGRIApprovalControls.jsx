import { useState } from 'react';
import { CheckCircle, XCircle, MessageSquare, Lock } from 'lucide-react';
import { useForm } from 'react-hook-form';
import RemarksSelector from '../../../components/ui/RemarksSelector';
import { AGRI_PERMIT_REMARKS } from '../../../constants/remarksPresets';

/**
 * Agri Approval Controls
 * Friendly-first design with clear natural language and flat UI.
 *
 * Signatories are not chosen here — the PDFs read the roster configured under
 * Settings > Signatories at render time.
 */
const ApprovalControls = ({ onApprove, onReject, isAllDocsViewed = true, unviewedCount = 0 }) => {
    const { register, handleSubmit, setValue, setError, clearErrors, formState: { errors } } = useForm({
        defaultValues: { remarks: '' },
    });
    const [activeAction, setActiveAction] = useState(null);
    const [hasEmptyOther, setHasEmptyOther] = useState(false);
    const [selectedTone, setSelectedTone] = useState(null);
    const isProcessing = activeAction !== null;

    const handleRemarksChange = (value, meta) => {
        setHasEmptyOther(meta.hasEmptyOther);
        setSelectedTone(meta.selectedTone ?? null);
        setValue("remarks", value, { shouldDirty: true });
        if (meta.hasEmptyOther) {
            setError("remarks", {
                type: "manual",
                message: "Please specify your custom remark for 'Others'.",
            });
        } else if (value.trim()) {
            clearErrors("remarks");
        }
    };

    const validateRemarksBeforeSubmit = (data, action) => {
        if (hasEmptyOther) {
            setError("remarks", {
                type: "manual",
                message: "Please specify your custom remark for 'Others'.",
            });
            return false;
        }
        if (!data.remarks || !data.remarks.trim()) {
            setError("remarks", {
                type: "manual",
                message: "Please select at least one remark before taking action.",
            });
            return false;
        }
        if (action === 'approve' && selectedTone === 'issue') {
            setError("remarks", {
                type: "manual",
                message: "Cannot approve while issue/return remarks are selected.",
            });
            return false;
        }
        if (action === 'reject' && selectedTone === 'positive') {
            setError("remarks", {
                type: "manual",
                message: "Please select an issue reason instead of an approval note to return this request.",
            });
            return false;
        }
        clearErrors("remarks");
        return true;
    };

    const handleReject = async (data) => {
        if (!validateRemarksBeforeSubmit(data, 'reject')) return;
        setActiveAction('reject');
        try {
            await onReject(data);
        } catch (error) {
            console.error("Reject error", error);
        } finally {
            setActiveAction(null);
        }
    };

    const handleApprove = async (data) => {
        if (!validateRemarksBeforeSubmit(data, 'approve')) return;
        setActiveAction('approve');
        try {
            await onApprove(data);
        } catch (error) {
            console.error("Approve error", error);
        } finally {
            setActiveAction(null);
        }
    };

    return (
        <div className="bg-white border border-stone-200 p-6 md:p-10 rounded-xl shadow-xs space-y-8">
            <div className="space-y-1">
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-500">Step 2</p>
                <h2 className="text-2xl font-black text-stone-900 tracking-tight flex items-center gap-3">
                    <MessageSquare size={20} className="text-green-700" />
                    Officer Notes
                </h2>
                <p className="text-sm text-stone-600 font-medium">Please provide a reason if you are returning this request, or any internal notes for approval.</p>
            </div>

            <div className="space-y-4">
                <input type="hidden" {...register('remarks')} />
                <RemarksSelector
                    groups={AGRI_PERMIT_REMARKS}
                    onChange={handleRemarksChange}
                    disabled={isProcessing}
                    error={errors.remarks?.message}
                    idPrefix="agri-remarks"
                    otherPlaceholder="Specify other officer notes or return reason..."
                />
            </div>

            {!isAllDocsViewed && (
                <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2 rounded-lg">
                    <Lock size={15} className="text-amber-700 shrink-0" />
                    <span>Review Checklist: You must click and view all attached documents above before approving. ({unviewedCount} unreviewed {unviewedCount === 1 ? 'document' : 'documents'} remaining)</span>
                </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-4 border-t border-stone-200">
                <button
                    type="button"
                    disabled={isProcessing || selectedTone === 'positive'}
                    onClick={handleSubmit(handleReject)}
                    title={
                        selectedTone === 'positive'
                            ? "Select an issue reason instead of an approval note to return this request"
                            : undefined
                    }
                    className="w-full sm:w-auto border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-6 py-2.5 text-xs font-black uppercase tracking-widest rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                    {activeAction === 'reject' ? (
                        <span className="loading loading-spinner loading-xs"></span>
                    ) : (
                        <XCircle size={16} strokeWidth={2.5} />
                    )}
                    Send Back for Correction
                </button>

                <button
                    type="button"
                    disabled={isProcessing || !isAllDocsViewed || selectedTone === 'issue'}
                    onClick={handleSubmit(handleApprove)}
                    title={
                        !isAllDocsViewed
                            ? "Please view all attached documents above first"
                            : selectedTone === 'issue'
                                ? "Clear issue remarks to approve this request"
                                : undefined
                    }
                    className="w-full sm:w-auto bg-green-700 hover:bg-green-600 text-white px-8 py-2.5 text-xs font-black uppercase tracking-widest rounded-lg shadow-xs transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                    {activeAction === 'approve' ? (
                        <span className="loading loading-spinner loading-xs"></span>
                    ) : (
                        <CheckCircle size={16} strokeWidth={2.5} />
                    )}
                    Approve Request
                </button>
            </div>
        </div>
    );
};

export default ApprovalControls;
