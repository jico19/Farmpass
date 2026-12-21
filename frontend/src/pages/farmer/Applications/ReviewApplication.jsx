import { useState, useEffect } from "react";
import { CheckCircle, Eye, Pencil, ArrowLeft, Check } from "lucide-react";
import { useGetMaps } from '../../../hooks/useMaps';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import useAuthStore from '../../../store/authStore';
import FileViewerModal from '../../../components/ui/FileViewerModal';
import { formatDate } from '../../../lib/utils';
import DocumentMismatchAlert from './DocumentMismatchAlert';

const DetailRow = ({ label, value }) => (
    <div className="flex flex-col sm:flex-row justify-between py-3 border-b border-stone-200 last:border-0 gap-1 sm:gap-4">
        <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">{label}</span>
        <span className="text-sm font-bold text-stone-800 sm:text-right break-words">{value || "—"}</span>
    </div>
);

const SectionEditButton = ({ onClick, disabled, label }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 hover:border-green-700/40 text-green-800 text-[11px] font-bold transition-colors disabled:opacity-50 btn-tactile"
    >
        <Pencil size={12} />
        Edit
    </button>
);

const DocRow = ({ label, field, watch, docData, user, setViewerDoc, optional = false }) => {
    const fileVal = watch(field);

    const isExisting = Boolean(fileVal && fileVal.isExisting);
    const isNewUpload = Boolean(fileVal && (
        (typeof FileList !== "undefined" && fileVal instanceof FileList && fileVal.length > 0) ||
        (Array.isArray(fileVal) && fileVal.length > 0)
    ));
    const uploadedFile = isNewUpload ? fileVal[0] : null;

    const isStandingDoc = ['handlers_license', 'transport_carrier_reg'].includes(field);
    const onFileDoc = docData?.documents?.find((d) => d.document_type === field);
    const isAutoAttached = isStandingDoc && !isNewUpload && !isExisting && (
        user?.verification_status === 'VERIFIED' || !!onFileDoc?.file
    );

    const [blobEntry, setBlobEntry] = useState(null);

    useEffect(() => {
        if (!uploadedFile) return;
        let url = null;
        try {
            url = URL.createObjectURL(uploadedFile);
        } catch {
            return;
        }
        const timer = setTimeout(() => {
            setBlobEntry({ file: uploadedFile, url });
        }, 0);
        return () => {
            clearTimeout(timer);
            URL.revokeObjectURL(url);
        };
    }, [uploadedFile]);

    const previewUrl = uploadedFile
        ? (blobEntry?.file === uploadedFile ? blobEntry.url : null)
        : isExisting
            ? (fileVal?.url || null)
            : isAutoAttached
                ? (onFileDoc?.file || null)
                : null;

    let fileName = "MISSING";
    let isMissing = false;

    if (isNewUpload) {
        fileName = uploadedFile.name;
    } else if (isExisting) {
        fileName = fileVal.name;
    } else if (isAutoAttached) {
        const rawFile = onFileDoc?.file ? onFileDoc.file.split('/').pop() : null;
        fileName = rawFile ? `Auto-Attached (${rawFile})` : "Auto-Attached (On File)";
    } else if (optional) {
        fileName = "Not Required (Within Sariaya)";
        isMissing = false;
    } else {
        fileName = "MISSING";
        isMissing = true;
    }

    return (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between py-3.5 border-b border-stone-200 last:border-0 gap-2.5">
            <div className="flex items-center flex-wrap gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-stone-600">{label}</span>
                {isAutoAttached && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 bg-green-50 text-green-800 border border-green-600/30 rounded-md tracking-wider">
                        Auto-Attached
                    </span>
                )}
                {isNewUpload && isStandingDoc && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 bg-sky-50 text-sky-800 border border-sky-600/30 rounded-md tracking-wider">
                        Replaced
                    </span>
                )}
                {optional && !isNewUpload && !isExisting && (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 bg-stone-100 text-stone-600 border border-stone-200 rounded-md tracking-wider">
                        Optional
                    </span>
                )}
            </div>
            <div className="flex items-center flex-wrap gap-2 max-w-full">
                <span
                    className={`text-xs font-semibold truncate max-w-[190px] sm:max-w-[240px] ${
                        isMissing
                            ? 'text-red-600 font-black uppercase'
                            : (optional && !isNewUpload && !isExisting)
                                ? 'text-stone-400 font-medium'
                                : isAutoAttached
                                    ? 'text-green-800'
                                    : 'text-stone-800'
                    }`}
                    title={fileName}
                >
                    {fileName}
                </span>
                {previewUrl && (
                    <button
                        type="button"
                        onClick={() => setViewerDoc({ url: previewUrl, title: label, subtitle: fileName })}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-[11px] font-bold shadow-2xs transition-colors"
                        title={`Preview ${label}`}
                    >
                        <Eye size={13} />
                        Preview
                    </button>
                )}
                <CheckCircle
                    size={16}
                    className={!isMissing ? (optional && !isNewUpload && !isExisting ? "text-stone-300" : "text-green-700") : "text-stone-200"}
                    strokeWidth={2.5}
                />
            </div>
        </div>
    );
};

const ReviewApplication = ({
    watch,
    prevStep,
    onEditStep,
    isSubmitting,
    isValidating = false,
    validationRejection = null,
    origins,
    isEndorsementRequired = true
}) => {
    const isBusy = isSubmitting || isValidating;
    const { data: map } = useGetMaps();
    const { user } = useAuthStore();
    const formData = watch();
    const [viewerDoc, setViewerDoc] = useState(null);

    const { data: docData } = useQuery({
        queryKey: ['farmer-documents'],
        queryFn: async () => {
            const res = await api.get('/user/documents/');
            return res.data;
        },
        enabled: !!user,
    });

    const displayPurpose = formData.purpose === 'Other' && formData.other_purpose?.trim()
        ? `Other — ${formData.other_purpose.trim()}`
        : formData.purpose;

    const grandTotal = origins.reduce((acc, o) => {
        const count =
            parseInt(formData[`inahin_${o.id}`] || 0, 10) +
            parseInt(formData[`barako_${o.id}`] || 0, 10) +
            parseInt(formData[`fattener_${o.id}`] || 0, 10) +
            parseInt(formData[`grower_${o.id}`] || 0, 10) +
            parseInt(formData[`bulaw_${o.id}`] || 0, 10) +
            parseInt(formData[`starter_${o.id}`] || 0, 10);
        return acc + (isNaN(count) ? 0 : count);
    }, 0);

    return (
        <div className="space-y-6 sm:space-y-8 pb-24 sm:pb-0">
            <div className="border-b border-stone-200 pb-4">
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-400">Step 3</p>
                <h2 className="text-base sm:text-lg font-black text-stone-800 uppercase tracking-tight">Review &amp; Send Request</h2>
                <p className="text-xs text-stone-500 mt-1">Please check your details below. Make sure all your answers and photos are correct before sending.</p>
            </div>

            {isValidating && (
                <div
                    role="status"
                    className="bg-stone-50 border border-stone-200 rounded-xl p-4 flex items-center gap-3"
                >
                    <span className="w-4 h-4 border-2 border-t-transparent border-green-700 rounded-full animate-spin shrink-0" />
                    <div className="space-y-0.5">
                        <p className="text-xs font-black uppercase tracking-wider text-stone-800">
                            Checking your documents...
                        </p>
                        <p className="text-xs text-stone-600 font-medium">
                            Verifying your uploaded photos against your form entries before submitting.
                        </p>
                    </div>
                </div>
            )}

            <DocumentMismatchAlert rejection={validationRejection} onEditStep={onEditStep} />

            {/* Transport Details Card */}
            <div className="bg-white p-4 sm:p-5 border border-stone-200 rounded-xl shadow-xs space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3">
                    <h3 className="text-xs font-black tracking-[0.18em] text-stone-800 uppercase">Transport Information</h3>
                    {onEditStep && (
                        <SectionEditButton
                            onClick={() => onEditStep(1)}
                            disabled={isBusy}
                            label="Edit transport information"
                        />
                    )}
                </div>

                <DetailRow label="Where are the pigs going? (Destination)" value={formData.destination} />
                <DetailRow label="When will you travel? (Date)" value={formatDate(formData.transport_date)} />
                <DetailRow label="Why are you transporting? (Purpose)" value={displayPurpose} />
            </div>

            {/* Swine Details Card */}
            <div className="bg-white p-4 sm:p-5 border border-stone-200 rounded-xl shadow-xs space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3">
                    <div className="flex items-center flex-wrap gap-2">
                        <h3 className="text-xs font-black tracking-[0.18em] text-stone-800 uppercase">Swine Quantities &amp; Locations</h3>
                        <span className="text-[10px] font-black uppercase tracking-wider bg-green-50 text-green-800 border border-green-600/30 px-2 py-0.5 rounded-md">
                            {grandTotal} {grandTotal === 1 ? 'Pig' : 'Pigs'} Total
                        </span>
                    </div>
                    {onEditStep && (
                        <SectionEditButton
                            onClick={() => onEditStep(1)}
                            disabled={isBusy}
                            label="Edit swine quantities and locations"
                        />
                    )}
                </div>

                {origins.map((o, index) => {
                    const barangayName = map?.find(m => String(m.id) === String(formData[`barangay_${o.id}`]))?.name || formData[`barangay_${o.id}`];
                    const inahin = parseInt(formData[`inahin_${o.id}`] || 0, 10);
                    const barako = parseInt(formData[`barako_${o.id}`] || 0, 10);
                    const fattener = parseInt(formData[`fattener_${o.id}`] || 0, 10);
                    const grower = parseInt(formData[`grower_${o.id}`] || 0, 10);
                    const bulaw = parseInt(formData[`bulaw_${o.id}`] || 0, 10);
                    const starter = parseInt(formData[`starter_${o.id}`] || 0, 10);
                    const total = inahin + barako + fattener + grower + bulaw + starter;

                    const sourceFarmer = formData[`source_farmer_name_${o.id}`];
                    const sourcePhone = formData[`source_phone_no_${o.id}`];

                    return (
                        <div key={o.id} className="pb-4 border-b border-stone-200 last:border-0 last:pb-0 space-y-2.5">
                            <p className="text-xs font-black uppercase tracking-wider text-green-700">
                                Origin #{index + 1}: Barangay {barangayName}
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs py-2.5 px-3.5 bg-stone-50 border border-stone-200/80 rounded-lg">
                                <div>
                                    <span className="text-[10px] font-black uppercase text-stone-400 tracking-wider block">Source Farmer / Farm</span>
                                    <span className="font-bold text-stone-800">{sourceFarmer || "—"}</span>
                                </div>
                                <div>
                                    <span className="text-[10px] font-black uppercase text-stone-400 tracking-wider block">Farmer Mobile (SMS Alerts)</span>
                                    <span className="font-bold text-stone-800">{sourcePhone || "—"}</span>
                                </div>
                            </div>

                            <DetailRow label="Total Swine" value={`${total} ${total === 1 ? 'Pig' : 'Pigs'}`} />
                            {total > 0 && (
                                <div className="pl-3.5 py-2 border-l-2 border-green-700 text-xs font-semibold text-stone-600 space-y-1 bg-stone-50 p-3 rounded-r-lg">
                                    {inahin > 0 && <div>• Sow (Inahin): <span className="font-bold text-stone-800">{inahin}</span></div>}
                                    {barako > 0 && <div>• Boar (Barako): <span className="font-bold text-stone-800">{barako}</span></div>}
                                    {fattener > 0 && <div>• Fattener (Pampataba): <span className="font-bold text-stone-800">{fattener}</span></div>}
                                    {grower > 0 && <div>• Grower (Lumalaki): <span className="font-bold text-stone-800">{grower}</span></div>}
                                    {bulaw > 0 && <div>• Bulaw (Dumalaga): <span className="font-bold text-stone-800">{bulaw}</span></div>}
                                    {starter > 0 && <div>• Starter (Biik): <span className="font-bold text-stone-800">{starter}</span></div>}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Attached Photos Card */}
            <div className="bg-white p-4 sm:p-5 border border-stone-200 rounded-xl shadow-xs space-y-2">
                <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3">
                    <h3 className="text-xs font-black tracking-[0.18em] text-stone-800 uppercase">Attached Documents (Photos)</h3>
                    {onEditStep && (
                        <SectionEditButton
                            onClick={() => onEditStep(2)}
                            disabled={isBusy}
                            label="Edit attached documents"
                        />
                    )}
                </div>

                <DocRow label="Handler's License" field="handlers_license" watch={watch} docData={docData} user={user} setViewerDoc={setViewerDoc} />
                <DocRow label="Carrier Registration" field="transport_carrier_reg" watch={watch} docData={docData} user={user} setViewerDoc={setViewerDoc} />
                {origins.map((o, index) => {
                    const barangayName = map?.find(m => String(m.id) === String(formData[`barangay_${o.id}`]))?.name;
                    const locationLabel = barangayName ? `Brgy. ${barangayName}` : `Location #${index + 1}`;
                    return (
                        <div key={o.id}>
                            <DocRow
                                label={`CIS (${locationLabel})`}
                                field={`origin_${o.id}_cis`}
                                watch={watch}
                                docData={docData}
                                user={user}
                                setViewerDoc={setViewerDoc}
                            />
                            <DocRow
                                label={`Endorsement (${locationLabel})`}
                                field={`origin_${o.id}_endorsement_cert`}
                                watch={watch}
                                docData={docData}
                                user={user}
                                setViewerDoc={setViewerDoc}
                                optional={!isEndorsementRequired}
                            />
                        </div>
                    );
                })}
            </div>

            {/* Desktop Navigation Buttons */}
            <div className="hidden sm:flex justify-between pt-6 border-t border-stone-200 gap-4 mt-8">
                <button
                    type="button"
                    className="border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 px-6 py-3 text-xs font-bold uppercase tracking-wider rounded-lg shadow-2xs inline-flex items-center gap-2 transition-colors disabled:opacity-50 btn-tactile"
                    onClick={prevStep}
                    disabled={isBusy}
                >
                    <ArrowLeft size={15} />
                    Back
                </button>
                <button
                    type="submit"
                    className="bg-green-700 hover:bg-green-600 text-white px-7 py-3 text-xs font-black uppercase tracking-widest rounded-lg shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 btn-tactile"
                    disabled={isBusy}
                >
                    {isBusy ? (
                        <span className="w-3.5 h-3.5 border-2 border-t-transparent border-white rounded-full animate-spin" />
                    ) : (
                        <Check size={15} strokeWidth={3} />
                    )}
                    {isValidating ? "CHECKING DOCUMENTS..." : isSubmitting ? "SENDING..." : "SEND PERMIT REQUEST"}
                </button>
            </div>

            {/* Sticky Mobile Navigation Bar — sits above MobileNavbar (h-16) */}
            <div className="sm:hidden fixed bottom-16 left-0 right-0 bg-white border-t border-stone-200 px-4 py-3 flex items-center justify-between gap-3 z-40 shadow-sm">
                <button
                    type="button"
                    onClick={prevStep}
                    disabled={isBusy}
                    className="border border-stone-200 bg-white active:bg-stone-100 text-stone-700 text-xs font-bold uppercase tracking-wider px-4 min-h-[44px] rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                    <ArrowLeft size={14} />
                    Back
                </button>
                <button
                    type="submit"
                    disabled={isBusy}
                    className="bg-green-700 active:bg-green-800 hover:bg-green-600 text-white font-black uppercase tracking-widest text-xs px-5 min-h-[44px] rounded-lg transition-colors inline-flex items-center gap-2 shadow-xs disabled:opacity-50 btn-tactile"
                >
                    {isBusy ? (
                        <span className="w-3.5 h-3.5 border-2 border-t-transparent border-white rounded-full animate-spin" />
                    ) : (
                        <Check size={14} strokeWidth={3} />
                    )}
                    {isValidating ? "Checking..." : isSubmitting ? "Sending..." : "Send Request"}
                </button>
            </div>

            {/* In-App Document Viewer Modal */}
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

export default ReviewApplication;
