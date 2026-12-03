import LoadingLayout from '../../../components/ui/LoadingLayout';
import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Eye } from "lucide-react";
import { useApplicationDetail, useOCRUpdate } from '../../../hooks/useApplications';
import DocumentList from "../../../components/ui/DocumentList";
import OCRModal from "./OCRModal";
import { useState } from "react";
import ApprovalControls from "./AGRIApprovalControls";
import { api } from "../../../lib/api";
import DocumentViewModal from "../../../components/ui/DocumentViewModal";
import ApplicationHeader from "../../../components/ui/ApplicationHeader";
import ApplicationTracker from "../../../components/ui/ApplicationTracker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import ConfirmationModal from '../../../components/ui/ConfirmationModal';
import MAOCertificatePanel from './MAOCertificatePanel';

/**
 * Agri Permit Detail View
 * Redesigned for Farmer-Friendly simplicity and Minimalist Design System.
 */
const AgriPermitDetail = () => {
    const [activeModal, setActiveModal] = useState(null)
    const [ocrID, setOcrID] = useState(0)
    const [docID, setDocID] = useState(0)
    const [isIssuingPermit, setIsIssuingPermit] = useState(false)
    const [isConfirming, setIsConfirming] = useState(false)
    const [confirmModal, setConfirmModal] = useState(null)

    const { id } = useParams();
    const navigate = useNavigate();
    const { data: applicationData, isLoading, isError, refetch } = useApplicationDetail(id, {
        refetchInterval: (query) => query.state.data?.mao_confirmed_at && !query.state.data?.mao_certificate_pdf ? 5000 : false,
    });
    const application = applicationData || {};
    const { mutateAsync: updateOCR, isPending: isUpdatingOCR } = useOCRUpdate();
    const query = useQueryClient()
    const reviewableDocs = (application?.all_documents || []).filter(d => d.file && !d.is_generated);
    const reviewedDocIds = reviewableDocs.filter(d => d.is_reviewed).map(d => d.id);
    const unreviewedDocs = reviewableDocs.filter(d => !d.is_reviewed);
    const {
        data: feeConfig,
        isFetching: isLoadingFees,
        isError: isFeeError,
        refetch: refetchFees,
    } = useQuery({
        queryKey: ['municipal-config'],
        queryFn: async () => {
            const res = await api.get('/municipal-config/');
            return res.data;
        },
        enabled: application.status === 'OPV_VALIDATED',
        retry: false,
    });



    if (isError) return (
        <div className="max-w-4xl mx-auto p-8">
            <div role="alert" className="bg-red-50 border border-red-200 rounded-xl shadow-xs p-8 text-red-700 text-center space-y-3">
                <p className="font-black uppercase tracking-widest text-xs">Could not load this permit. Please try again.</p>
                <div className="flex items-center justify-center gap-3">
                    <button
                        type="button"
                        onClick={() => refetch()}
                        className="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors cursor-pointer"
                    >
                        Try Again
                    </button>
                    <button
                        type="button"
                        onClick={() => navigate('/agri/application/')}
                        className="px-4 py-2 bg-stone-800 hover:bg-stone-700 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors cursor-pointer"
                    >
                        Back to List
                    </button>
                </div>
            </div>
        </div>
    );

    const markReviewed = async (doc_id) => {
        const isReviewable = reviewableDocs.some(d => d.id === doc_id);
        if (!doc_id || !isReviewable || reviewedDocIds.includes(doc_id)) return;
        try {
            await api.post(`/document/${doc_id}/review/`);
            query.invalidateQueries({ queryKey: ['application'] });
        } catch (err) {
            const data = err?.response?.data;
            const detail =
                data?.detail ||
                data?.error ||
                (Array.isArray(data) ? data[0] : null);
            toast.error("Review not saved", {
                description: detail || "The document review could not be recorded. Please try again."
            });
        }
    }

    const fixDataHandler = ({ ocr_id, doc_id }) => {
        setOcrID(ocr_id)
        setDocID(doc_id)
        markReviewed(doc_id)
        setActiveModal('ocr')
    }

    const viewDocument = (doc_id) => {
        setDocID(doc_id)
        markReviewed(doc_id)
        setActiveModal('view')
    }

    const closeModal = () => {
        setActiveModal(null)
        setOcrID(null)
        setDocID(null)
    }

    const handleUpdateOCR = async (data) => {
        try {
            await updateOCR({ id: ocrID, data });
            closeModal();
        } catch {
            // Error toast is handled by useOCRUpdate
        }
    }

    const approveHandler = (data) => {
        if (unreviewedDocs.length > 0) {
            toast.error("Document Review Required", {
                description: `Please review all ${reviewableDocs.length} attached documents before approving. (${unreviewedDocs.length} unreviewed ${unreviewedDocs.length === 1 ? 'document' : 'documents'} remaining)`
            });
            return Promise.reject(new Error("Unreviewed documents remaining"));
        }

        return new Promise((resolve, reject) => {
            setConfirmModal({
                title: "Approve Permit Request?",
                message: (
                    <div className="space-y-3 normal-case tracking-normal">
                        <p>
                            Are you sure you want to approve this livestock transport permit application?
                            This will forward it to the Office of the Provincial Veterinarian (OPV) for final
                            health validation.
                        </p>
                    </div>
                ),
                yesText: "Yes, Approve",
                yesVariant: "success",
                type: "success",
                onYes: async () => {
                    setIsConfirming(true);
                    try {
                        await api.post(`/application/${id}/approve/`, data);
                        query.invalidateQueries({ queryKey: ['application'] });
                        query.invalidateQueries({ queryKey: ['agri_metrics'] });
                        query.invalidateQueries({ queryKey: ['opv_metrics'] });
                        toast.success("Application Approved", {
                            description: "Forwarded to health office for final check."
                        });
                        resolve();
                    } catch (error) {
                        const msg = error?.response?.data?.error || error?.response?.data?.detail || "Could not approve the request.";
                        toast.error("Action Failed", {
                            description: msg
                        });
                        reject(error);
                    } finally {
                        setIsConfirming(false);
                        setConfirmModal(null);
                    }
                },
                onClose: () => {
                    resolve();
                    setConfirmModal(null);
                }
            });
        });
    };

    const rejectHandler = (data) => {
        return new Promise((resolve, reject) => {
            setConfirmModal({
                title: "Return Permit Request?",
                message: "Are you sure you want to return this application to the farmer for correction? The farmer will be notified of the remarks.",
                yesText: "Yes, Return",
                yesVariant: "danger",
                type: "warning",
                onYes: async () => {
                    setIsConfirming(true);
                    try {
                        await api.post(`/application/${id}/reject/`, data);
                        query.invalidateQueries({ queryKey: ['application'] });
                        query.invalidateQueries({ queryKey: ['agri_metrics'] });
                        query.invalidateQueries({ queryKey: ['farmer_metrics'] });
                        toast.success("Application Returned", {
                            description: "The farmer has been notified to fix the details."
                        });
                        resolve();
                    } catch (error) {
                        const msg = error?.response?.data?.error || error?.response?.data?.detail || "Could not process the return.";
                        toast.error("Action Failed", {
                            description: msg
                        });
                        reject(error);
                    } finally {
                        setIsConfirming(false);
                        setConfirmModal(null);
                    }
                },
                onClose: () => {
                    resolve();
                    setConfirmModal(null);
                }
            });
        });
    };

    const handleIssuePermit = (id) => {
        if (!application.mao_confirmed_at || !feeConfig || isLoadingFees || isFeeError) return;

        setConfirmModal({
            title: "Issue Official Permit?",
            message: `Issue this permit with the configured municipal fee of ₱${Number(feeConfig.permit_fee).toFixed(2)}? This will notify the farmer and make it ready for payment.`,
            yesText: "Yes, Issue Permit",
            yesVariant: "success",
            type: "success",
            onYes: async () => {
                setIsIssuingPermit(true);
                try {
                    await api.post('/issued-permit/', {
                        application_id: id,
                    });
                    query.invalidateQueries({ queryKey: ['application'] });
                    query.invalidateQueries({ queryKey: ['agri_metrics'] });
                    query.invalidateQueries({ queryKey: ['farmer_metrics'] });
                    toast.success("Permit Issued", {
                        description: "The farmer can now pay the configured municipal fee."
                    });
                } catch (error) {
                    toast.error("Issuance Failed", {
                        description: error.response?.data?.error || "Could not issue the official permit."
                    });
                } finally {
                    setIsIssuingPermit(false);
                    setConfirmModal(null);
                }
            },
            onClose: () => {
                setConfirmModal(null);
            }
        });
    };


    return (
        <LoadingLayout loading={isLoading}>
        <>
                <ConfirmationModal
                    isOpen={!!confirmModal}
                    onClose={confirmModal?.onClose}
                    onYes={confirmModal?.onYes}
                    title={confirmModal?.title}
                    message={confirmModal?.message}
                    yesText={confirmModal?.yesText}
                    yesVariant={confirmModal?.yesVariant}
                    type={confirmModal?.type}
                    isSubmitting={isConfirming || isIssuingPermit}
                />

                <OCRModal
                    isOpen={activeModal === 'ocr'}
                    doc_id={docID}
                    onClose={closeModal}
                    onSubmit={handleUpdateOCR}
                    isSubmitting={isUpdatingOCR}
                />

                <DocumentViewModal
                    isOpen={activeModal === 'view'}
                    doc_id={docID}
                    onClose={closeModal}
                />

            <div className="flex-1 max-w-5xl mx-auto p-4 md:p-12 min-h-full bg-white space-y-12">
                {/* Navigation */}
                <button
                    type="button"
                    onClick={() => navigate('/agri/application/')}
                    className="inline-flex items-center gap-2 text-stone-600 text-xs font-semibold hover:text-green-700 transition-colors w-fit pb-1 cursor-pointer"
                >
                    <ArrowLeft size={16} /> Return to Application List
                </button>

                <div className="space-y-8">
                    <ApplicationHeader data={application} />

                    <ApplicationTracker status={application.status} />

                    {application.origins && application.origins.length > 0 && (
                        <div className="border border-stone-200 bg-white p-6 space-y-4 rounded-xl shadow-xs">
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Origin Traceability</p>
                                <h3 className="text-base font-bold text-stone-800 uppercase tracking-tight">
                                    Swine Source Farms & Locations
                                </h3>
                            </div>
                            <div className="divide-y divide-stone-100 border-t border-stone-100">
                                {application.origins.map((orig, idx) => (
                                    <div key={orig.id || idx} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div className="space-y-0.5">
                                            <span className="text-sm font-semibold text-stone-800 uppercase">
                                                Location #{idx + 1}: Barangay {orig.barangay_name}
                                            </span>
                                            {orig.source_farmer_name ? (
                                                <p className="text-xs font-medium text-stone-600">
                                                    Source Farmer / Farm: <span className="font-semibold text-stone-800">{orig.source_farmer_name}</span>
                                                    {orig.source_phone_no ? ` • Contact: ${orig.source_phone_no}` : ''}
                                                </p>
                                            ) : (
                                                <p className="text-xs text-stone-500 italic">Source farmer not specified</p>
                                            )}
                                        </div>
                                        <span className="text-xs font-bold font-mono text-stone-800 bg-stone-50 px-3 py-1.5 border border-stone-200 rounded-md">
                                            {orig.number_of_pigs} pigs
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <section className="space-y-6">
                        <div className="flex items-center gap-6">
                            <div className="space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">Step 1</p>
                                <h2 className="text-xl sm:text-2xl font-bold text-stone-900 tracking-tight">Check Documents</h2>
                            </div>
                            <div className="h-[1px] flex-1 bg-stone-200"></div>
                        </div>

                        {/* Document Verification Checklist Banner */}
                        <div className="bg-stone-50 border border-stone-200 p-4 sm:p-5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                            <div className="space-y-0.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600 block">MAO Document Review Checklist</span>
                                <span className="text-xs font-semibold text-stone-800">
                                    {reviewedDocIds.length} of {reviewableDocs.length} attached documents reviewed
                                </span>
                            </div>
                            {reviewedDocIds.length === reviewableDocs.length && reviewableDocs.length > 0 ? (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-green-50 border border-green-200/80 text-green-800 text-xs font-semibold rounded-md w-fit">
                                    <CheckCircle2 size={14} aria-hidden="true" />
                                    All Documents Reviewed
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 border border-amber-200/80 text-amber-800 text-xs font-semibold rounded-md w-fit">
                                    <Eye size={14} aria-hidden="true" />
                                    Review All Attached Documents to Enable Approval Actions
                                </span>
                            )}
                        </div>

                        <DocumentList documents={application?.all_documents} fixData={fixDataHandler} documentView={viewDocument} viewedDocIds={reviewedDocIds} />
                    </section>

                    {['SUBMITTED', 'MANUAL', 'OCR_VALIDATED'].includes(application.status) ? (
                        <ApprovalControls
                            onApprove={approveHandler}
                            onReject={rejectHandler}
                            isAllDocsViewed={unreviewedDocs.length === 0}
                            unviewedCount={unreviewedDocs.length}
                        />
                    ) : null}

                    <MAOCertificatePanel
                        application={application}
                        feeConfig={feeConfig}
                        isLoadingFees={isLoadingFees}
                        isFeeError={isFeeError}
                        onRetryFees={refetchFees}
                        onIssuePermit={handleIssuePermit}
                        isIssuingPermit={isIssuingPermit}
                    />

                </div>

            </div>
        </>
        </LoadingLayout>
    );
};

export default AgriPermitDetail;
