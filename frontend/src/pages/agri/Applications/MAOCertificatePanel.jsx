import { useState } from 'react';
import ConfirmationModal from '../../../components/ui/ConfirmationModal';
import FileViewerModal from '../../../components/ui/FileViewerModal';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
    AlertCircle,
    CheckCircle2,
    Download,
    Eye,
    FileCheck2,
    Loader2,
    Lock,
    ShieldCheck,
} from 'lucide-react';
import { api } from '../../../lib/api';
import { getAuthenticatedMediaUrl, getErrorMessage } from '../../../lib/utils';

const STATUS_BADGE = {
    OPV_VALIDATED: {
        ready: { label: 'Ready to Issue', classes: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
        pending: { label: 'Action Required', classes: 'bg-amber-50 text-amber-800 border-amber-200' },
    },
    PAYMENT_PENDING: { label: 'Awaiting Payment', classes: 'bg-amber-50 text-amber-800 border-amber-200' },
    RELEASED: { label: 'Permit Released', classes: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};

function getHeaderBadge(status, confirmed) {
    if (status === 'OPV_VALIDATED') {
        return confirmed ? STATUS_BADGE.OPV_VALIDATED.ready : STATUS_BADGE.OPV_VALIDATED.pending;
    }
    return STATUS_BADGE[status] || STATUS_BADGE.OPV_VALIDATED.pending;
}

function StepBadge({ step, state }) {
    if (state === 'done') {
        return (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
                <CheckCircle2 size={15} />
            </span>
        );
    }
    if (state === 'locked') {
        return (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-stone-100 text-stone-400">
                <Lock size={13} />
            </span>
        );
    }
    return (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone-900 text-xs font-bold text-white">
            {step}
        </span>
    );
}

export default function MAOCertificatePanel({
    application,
    feeConfig,
    isLoadingFees,
    isFeeError,
    onRetryFees,
    onIssuePermit,
    isIssuingPermit,
}) {
    const [prevAppId, setPrevAppId] = useState(application?.id);
    const [confirmedInput, setConfirmedInput] = useState(false);
    const [reference, setReference] = useState('');
    const [showConfirmModal, setShowConfirmModal] = useState(false);
    const [showPdfPreview, setShowPdfPreview] = useState(false);
    const query = useQueryClient();

    if (application?.id !== prevAppId) {
        setPrevAppId(application?.id);
        setConfirmedInput(false);
        setReference('');
        setShowConfirmModal(false);
        setShowPdfPreview(false);
    }

    const generate = useMutation({
        mutationFn: async () => {
            const res = await api.post(`/application/${application.id}/confirm-mao-certificate/`, {
                confirmed: confirmedInput,
                reference,
            });
            return res.data;
        },
        onSuccess: (data) => {
            setShowConfirmModal(false);
            query.setQueryData(['application', String(application.id)], data);
            query.invalidateQueries({ queryKey: ['application'] });
            query.invalidateQueries({ queryKey: ['agri_metrics'] });
            toast.success('MAO Certificate confirmed. Generating PDF…');
        },
        onError: () => {
            setShowConfirmModal(false);
        },
    });

    const confirmed = Boolean(application.mao_confirmed_at);
    const isReleaseStage = ['OPV_VALIDATED', 'PAYMENT_PENDING', 'RELEASED'].includes(application.status);
    if (!isReleaseStage && !confirmed) return null;

    const opv = application.opv_validation;
    const hasOPVDocuments = opv?.status === 'VALIDATED' && opv.veterinary_health_certificate && opv.transportation_pass;
    const badge = getHeaderBadge(application.status, confirmed);
    const pdfUrl = application.mao_certificate_pdf ? getAuthenticatedMediaUrl(application.mao_certificate_pdf) : null;
    const isPermitIssued = ['PAYMENT_PENDING', 'RELEASED'].includes(application.status);
    const step2State = isPermitIssued ? 'done' : confirmed ? 'active' : 'locked';

    return (
        <section
            aria-labelledby="release-issuance-heading"
            className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xs"
        >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-stone-50/70 px-6 py-4">
                <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                        <ShieldCheck size={18} />
                    </div>
                    <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                            MAO Clearance &amp; Permit Issuance
                        </p>
                        <h2 id="release-issuance-heading" className="text-base sm:text-lg font-bold text-stone-900 tracking-tight">
                            Release &amp; Issuance
                        </h2>
                    </div>
                </div>
                <span className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-semibold ${badge.classes}`}>
                    {badge.label}
                </span>
            </div>

            <div className="divide-y divide-stone-200">
                {/* Step 1: Confirm & Generate MAO Certificate */}
                <div className="p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                            <StepBadge step={1} state={confirmed ? 'done' : 'active'} />
                            <div>
                                <h3 className="text-sm font-bold text-stone-900">
                                    Confirm &amp; Generate MAO Certificate
                                </h3>
                                <p className="text-xs text-stone-500 mt-0.5">
                                    {confirmed
                                        ? 'Official records verified and MAO Certificate authorized.'
                                        : 'Verify OPV clearance documents and enter your review reference to generate the MAO Certificate.'}
                                </p>
                            </div>
                        </div>

                        {confirmed && application.mao_certificate_number && (
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-stone-50 px-2.5 py-1 font-mono text-xs font-semibold text-stone-800">
                                <FileCheck2 size={13} className="text-emerald-700" />
                                {application.mao_certificate_number}
                            </span>
                        )}
                    </div>

                    {confirmed ? (
                        <div className="ml-0 sm:ml-10 space-y-4">
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg border border-stone-200 bg-stone-50/70 p-4 text-sm">
                                <div>
                                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">Confirmed by</dt>
                                    <dd className="mt-0.5 font-semibold text-stone-900">{application.mao_confirmed_by?.name || '—'}</dd>
                                </div>
                                <div>
                                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">Confirmation date</dt>
                                    <dd className="mt-0.5 text-stone-700">{new Date(application.mao_confirmed_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}</dd>
                                </div>
                                <div className="sm:col-span-2">
                                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">Document reference / review note</dt>
                                    <dd className="mt-1 whitespace-pre-wrap break-words text-stone-800">{application.mao_confirmation_reference}</dd>
                                </div>
                            </dl>

                            {!pdfUrl ? (
                                <div
                                    role="status"
                                    className="flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800"
                                >
                                    <Loader2 size={15} className="animate-spin shrink-0 text-amber-700" />
                                    <span>Generating MAO Certificate PDF… This will update automatically in a few seconds.</span>
                                </div>
                            ) : (
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setShowPdfPreview(true)}
                                        className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
                                    >
                                        <Eye size={14} className="text-emerald-700" />
                                        Preview PDF
                                    </button>
                                    <a
                                        href={pdfUrl}
                                        download={`MAO_Certificate_${application.application_id || application.id}.pdf`}
                                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-600 transition-colors"
                                    >
                                        <Download size={14} />
                                        Download PDF
                                    </a>
                                </div>
                            )}
                        </div>
                    ) : (
                        <form
                            className="ml-0 sm:ml-10 space-y-4"
                            onSubmit={(event) => {
                                event.preventDefault();
                                if (confirmedInput && reference.trim() && !generate.isPending) {
                                    setShowConfirmModal(true);
                                }
                            }}
                        >
                            {!hasOPVDocuments && (
                                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                                    <AlertCircle size={15} className="mt-0.5 shrink-0 text-amber-700" />
                                    <span>OPV approval and both returned documents (VHC &amp; Transport Pass) are required before confirming.</span>
                                </div>
                            )}

                            <label className="flex items-start gap-3 rounded-lg border border-stone-200 bg-stone-50/50 p-3.5 text-sm leading-relaxed cursor-pointer hover:bg-stone-50 transition-colors">
                                <input
                                    type="checkbox"
                                    required
                                    checked={confirmedInput}
                                    disabled={!hasOPVDocuments || generate.isPending}
                                    onChange={(event) => setConfirmedInput(event.target.checked)}
                                    className="mt-1 h-4 w-4 shrink-0 accent-emerald-700"
                                />
                                <span className="text-stone-700">
                                    I have reviewed the relevant official records and authorize issuance of this MAO Certificate.
                                </span>
                            </label>

                            <div>
                                <div className="mb-1.5 flex items-center justify-between">
                                    <label htmlFor="mao-reference" className="text-xs font-semibold text-stone-700">
                                        Document reference / review note
                                    </label>
                                    <span className="text-[11px] font-mono text-stone-400">{reference.length}/1,000</span>
                                </div>
                                <textarea
                                    id="mao-reference"
                                    required
                                    maxLength={1000}
                                    rows={3}
                                    value={reference}
                                    placeholder="e.g. Verified OPV VHC & Transport Pass; barangay ASF-free clearance confirmed."
                                    disabled={!hasOPVDocuments || generate.isPending}
                                    onChange={(event) => setReference(event.target.value)}
                                    className="w-full rounded-lg border border-stone-200 p-3 text-sm text-stone-800 placeholder:text-stone-400 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700 disabled:bg-stone-50 disabled:text-stone-400"
                                />
                            </div>

                            {generate.isError && (
                                <p role="alert" className="text-xs font-medium text-red-600">
                                    {getErrorMessage(generate.error, 'Could not confirm the certificate. Please try again.')}
                                </p>
                            )}

                            <div className="flex justify-end">
                                <button
                                    type="submit"
                                    disabled={!hasOPVDocuments || !confirmedInput || !reference.trim() || generate.isPending}
                                    className="btn-tactile inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                                >
                                    {generate.isPending && <Loader2 size={14} className="animate-spin" />}
                                    {generate.isPending ? 'Confirming…' : 'Confirm & Generate MAO Certificate'}
                                </button>
                            </div>
                        </form>
                    )}
                </div>

                <ConfirmationModal
                    isOpen={showConfirmModal}
                    onClose={() => !generate.isPending && setShowConfirmModal(false)}
                    onYes={() => generate.mutate()}
                    title="Authorize MAO Certificate?"
                    message="This permanently records your official review note and generates the numbered MAO Health & ASF-Free Certificate. Continue?"
                    yesText="Yes, Confirm & Generate"
                    yesVariant="success"
                    type="success"
                    isSubmitting={generate.isPending}
                />

                {/* Step 2: Review Fees & Issue Permit */}
                <div className={`p-6 space-y-5 ${!confirmed && !isPermitIssued ? 'bg-stone-50/40' : ''}`}>
                    <div className="flex items-start gap-3">
                        <StepBadge step={2} state={step2State} />
                        <div>
                            <h3 className={`text-sm font-bold ${step2State === 'locked' ? 'text-stone-400' : 'text-stone-900'}`}>
                                Review Fees &amp; Issue Permit
                            </h3>
                            <p className="text-xs text-stone-500 mt-0.5">
                                {application.status === 'RELEASED'
                                    ? 'Permit fee has been paid and all official transport documents have been released to the farmer.'
                                    : application.status === 'PAYMENT_PENDING'
                                        ? 'Permit has been issued. Awaiting farmer payment before documents are unlocked for download.'
                                        : confirmed
                                            ? 'MAO confirmation is complete. Review the configured municipal fees and issue the permit.'
                                            : 'Complete Step 1 (Confirm & Generate MAO Certificate) to unlock permit issuance.'}
                            </p>
                        </div>
                    </div>

                    {application.status === 'OPV_VALIDATED' && (
                        <div className="ml-0 sm:ml-10 space-y-4">
                            <div className="max-w-lg space-y-2.5" aria-busy={isLoadingFees}>
                                {isLoadingFees ? (
                                    <p role="status" className="text-xs text-stone-500">Loading municipal fees…</p>
                                ) : isFeeError ? (
                                    <div role="alert" className="text-xs space-y-1.5">
                                        <p className="text-red-600">Could not load municipal fees. Try again before issuing.</p>
                                        <button
                                            type="button"
                                            onClick={onRetryFees}
                                            className="font-semibold text-emerald-700 underline rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                                        >
                                            Retry loading fees
                                        </button>
                                    </div>
                                ) : feeConfig ? (
                                    <>
                                        <dl className={`rounded-lg border border-stone-200 bg-stone-50 px-4 divide-y divide-stone-200 text-xs sm:text-sm ${!confirmed ? 'opacity-65' : ''}`}>
                                            {[
                                                ['Veterinary Health Certificate', feeConfig.vet_health_cert_fee],
                                                ['Transport Pass', feeConfig.transport_pass_fee],
                                                ['Local Transport Permit', feeConfig.local_transport_permit_fee],
                                            ].map(([label, amount]) => (
                                                <div key={label} className="flex items-center justify-between gap-4 py-2.5">
                                                    <dt className="text-stone-600">{label}</dt>
                                                    <dd className="font-mono font-semibold text-stone-900 shrink-0">₱{Number(amount).toFixed(2)}</dd>
                                                </div>
                                            ))}
                                            <div className="flex items-center justify-between gap-4 py-2.5 font-bold">
                                                <dt className="text-stone-900">Total Permit Fee</dt>
                                                <dd className="font-mono text-emerald-700 shrink-0">₱{Number(feeConfig.permit_fee).toFixed(2)}</dd>
                                            </div>
                                        </dl>
                                        <p className="text-[11px] text-stone-400">
                                            Fees are set in municipal settings and cannot be changed during issuance.
                                        </p>
                                    </>
                                ) : null}
                            </div>

                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    className="btn-tactile w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-6 py-2.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                                    disabled={!confirmed || isIssuingPermit || isLoadingFees || isFeeError || !feeConfig}
                                    onClick={() => onIssuePermit(application.id)}
                                >
                                    {isIssuingPermit ? (
                                        <Loader2 size={14} className="animate-spin" />
                                    ) : (
                                        <CheckCircle2 size={15} />
                                    )}
                                    {isIssuingPermit ? 'Issuing Permit…' : 'Issue Permit'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            <FileViewerModal
                isOpen={showPdfPreview && Boolean(application.mao_certificate_pdf)}
                onClose={() => setShowPdfPreview(false)}
                fileUrl={application.mao_certificate_pdf}
                fileName={`MAO_Certificate_${application.application_id || application.id}.pdf`}
                title="MAO Health & ASF-Free Certification"
                subtitle={application.mao_certificate_number ? `Cert No: ${application.mao_certificate_number}` : `Application #${application.application_id || application.id}`}
            />
        </section>
    );
}
