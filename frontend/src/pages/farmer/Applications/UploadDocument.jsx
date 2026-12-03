import { useState, useEffect } from "react";
import { UploadCloud, CheckCircle2, Camera, ChevronDown, ChevronUp, Trash2, Eye, ArrowLeft, ArrowRight, RefreshCw } from "lucide-react";
import { useGetMaps } from '../../../hooks/useMaps';
import FileViewerModal from '../../../components/ui/FileViewerModal';
import { getAuthenticatedMediaUrl } from '../../../lib/utils';

const UploadDocument = ({
    register,
    errors,
    watch,
    setValue = () => {},
    prevStep,
    nextStep,
    origins,
    isEndorsementRequired = true
}) => {
    const [showOverride, setShowOverride] = useState(false);
    const [viewerDoc, setViewerDoc] = useState(null);
    const { data: map } = useGetMaps();

    const commonDocs = [
        {
            id: 'handlers_license',
            label: "Handler's License",
            desc: "Bureau of Animal Industry (BAI) license."
        },
        {
            id: 'transport_carrier_reg',
            label: "Vehicle Registration (OR/CR)",
            desc: "Official Receipt & Certificate of Registration."
        },
    ];

    const originDocs = [
        {
            id: 'cis',
            label: "Certificate of Inspection (CIS)",
            desc: "Barangay-issued swine health document.",
            isRequired: true
        },
        {
            id: 'endorsement_cert',
            label: isEndorsementRequired ? "Barangay Endorsement" : "Barangay Endorsement (Optional)",
            desc: isEndorsementRequired
                ? "Barangay clearance to move livestock outside Sariaya."
                : "Required only for transport outside Sariaya.",
            isRequired: isEndorsementRequired
        }
    ];

    return (
        <div className="space-y-6 sm:space-y-8 pb-24 sm:pb-0">
            <div className="border-b border-stone-200 pb-4">
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-400">Step 2</p>
                <h2 className="text-base sm:text-lg font-black text-stone-800 uppercase tracking-tight">Attach Documents</h2>
                <p className="text-xs text-stone-500 mt-1">Take a clear photo of your documents with your phone camera or select JPG/PNG files to upload.</p>
            </div>

            {/* Common Docs: Auto-Attached From Standing Verified Profile */}
            <div className="bg-green-50/60 border border-green-600/40 rounded-xl shadow-xs p-4 sm:p-5 space-y-3.5">
                <div className="flex items-start gap-3">
                    <CheckCircle2 className="text-green-700 mt-0.5 shrink-0" size={20} />
                    <div className="space-y-1 min-w-0">
                        <div className="flex items-center flex-wrap gap-2">
                            <h3 className="text-xs font-black text-green-950 uppercase tracking-wider">
                                Standing Credentials Verified &amp; Auto-Attached
                            </h3>
                            <span className="text-[10px] font-black uppercase tracking-wider bg-green-100 text-green-800 border border-green-600/30 px-2 py-0.5 rounded-md">
                                On File
                            </span>
                        </div>
                        <p className="text-xs text-green-900/90 leading-relaxed">
                            Your Handler&apos;s License and Vehicle Registration (OR/CR) are verified on your profile and will be attached automatically.
                        </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-green-200/80">
                    {commonDocs.map((doc) => (
                        <div key={doc.id} className="bg-white border border-green-200 rounded-lg p-3.5 flex flex-col justify-between shadow-2xs">
                            <div>
                                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-green-700 bg-green-50 border border-green-600/25 px-2 py-0.5 rounded-md">
                                    <CheckCircle2 size={11} />
                                    Auto-Attached
                                </span>
                                <h4 className="font-bold text-stone-800 text-xs mt-2">{doc.label}</h4>
                                <p className="text-[11px] text-stone-500 mt-0.5">{doc.desc}</p>
                            </div>
                        </div>
                    ))}
                </div>

                <div className="pt-1">
                    <button
                        type="button"
                        onClick={() => setShowOverride(!showOverride)}
                        aria-expanded={showOverride}
                        className="text-xs font-bold text-green-800 hover:text-green-950 underline underline-offset-2 inline-flex items-center gap-1.5 py-1"
                    >
                        {showOverride ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        {showOverride ? "Hide optional replacement uploads" : "Using a different vehicle or license for this trip? (Optional)"}
                    </button>
                </div>

                {showOverride && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-green-200/80">
                        {commonDocs.map((doc) => (
                            <FileUpload
                                key={doc.id}
                                id={doc.id}
                                label={doc.label}
                                desc={`Replace on-file ${doc.label}`}
                                register={register}
                                errors={errors}
                                watch={watch}
                                setValue={setValue}
                                isRequired={false}
                                onPreview={(url, fileName) => setViewerDoc({ url, title: doc.label, subtitle: fileName })}
                            />
                        ))}
                    </div>
                )}
            </div>

            {/* Origin Docs */}
            <div className="space-y-4 pt-4 border-t border-stone-200">
                <div>
                    <h3 className="text-[10px] font-black text-stone-500 uppercase tracking-widest">Barangay Certificates</h3>
                    <p className="text-xs text-stone-500 mt-0.5">Upload clear photos of the required certificates for each starting location.</p>
                </div>
                {origins.map((origin, index) => {
                    const barangayId = watch(`barangay_${origin.id}`);
                    const barangayName = map?.find(m => String(m.id) === String(barangayId))?.name;
                    const originHeading = barangayName
                        ? `Starting Location #${index + 1} — Barangay ${barangayName}`
                        : `Starting Location #${index + 1} Documents`;

                    return (
                        <div key={origin.id} className="p-4 sm:p-5 bg-stone-50/70 border border-stone-200 rounded-xl shadow-xs space-y-3.5">
                            <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-black text-stone-800 uppercase tracking-wide">{originHeading}</p>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 bg-white border border-stone-200 px-2 py-0.5 rounded-md shrink-0">
                                    {isEndorsementRequired ? "2 Required" : "1 Required"}
                                </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                {originDocs.map(doc => {
                                    const fieldName = `origin_${origin.id}_${doc.id}`;
                                    return (
                                        <FileUpload
                                            key={fieldName}
                                            id={fieldName}
                                            label={doc.label}
                                            desc={doc.desc}
                                            register={register}
                                            errors={errors}
                                            watch={watch}
                                            setValue={setValue}
                                            isRequired={doc.isRequired}
                                            onPreview={(url, fileName) => setViewerDoc({
                                                url,
                                                title: `${doc.label} (${barangayName ? `Brgy. ${barangayName}` : `Location #${index + 1}`})`,
                                                subtitle: fileName
                                            })}
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Desktop Navigation Buttons */}
            <div className="hidden sm:flex justify-between pt-6 border-t border-stone-200 gap-4 mt-8">
                <button
                    type="button"
                    className="border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 px-6 py-3 text-xs font-bold uppercase tracking-wider rounded-lg shadow-2xs inline-flex items-center gap-2 transition-colors btn-tactile"
                    onClick={prevStep}
                >
                    <ArrowLeft size={15} />
                    Back
                </button>
                <button
                    type="button"
                    className="bg-green-700 hover:bg-green-600 text-white px-7 py-3 text-xs font-black uppercase tracking-widest rounded-lg shadow-xs inline-flex items-center gap-2 transition-colors btn-tactile"
                    onClick={nextStep}
                >
                    Next: Review &amp; Send
                    <ArrowRight size={15} />
                </button>
            </div>

            {/* Sticky Mobile Navigation Bar — sits above MobileNavbar (h-16) */}
            <div className="sm:hidden fixed bottom-16 left-0 right-0 bg-white border-t border-stone-200 px-4 py-3 flex items-center justify-between gap-3 z-40 shadow-sm">
                <button
                    type="button"
                    onClick={prevStep}
                    className="border border-stone-200 bg-white active:bg-stone-100 text-stone-700 text-xs font-bold uppercase tracking-wider px-4 min-h-[44px] rounded-lg inline-flex items-center gap-1.5"
                >
                    <ArrowLeft size={14} />
                    Back
                </button>
                <button
                    type="button"
                    onClick={nextStep}
                    className="bg-green-700 active:bg-green-800 hover:bg-green-600 text-white font-black uppercase tracking-widest text-xs px-5 min-h-[44px] rounded-lg shadow-xs inline-flex items-center gap-1.5 transition-colors btn-tactile"
                >
                    Review Request
                    <ArrowRight size={14} />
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

const FileUpload = ({ id, label, desc, register, errors, watch, setValue, isRequired = true, onPreview }) => {
    const [isDragging, setIsDragging] = useState(false);
    const fileVal = watch(id);
    const inputId = `file-upload-${id}`;

    const isExisting = Boolean(fileVal && fileVal.isExisting);
    const isNewUpload = Boolean(fileVal && (
        (typeof FileList !== "undefined" && fileVal instanceof FileList && fileVal.length > 0) ||
        (Array.isArray(fileVal) && fileVal.length > 0)
    ));

    const file = isNewUpload ? fileVal[0] : null;
    const fileName = isNewUpload ? file.name : (isExisting ? fileVal.name : null);
    const hasAnyFile = isExisting || isNewUpload;

    const [blobEntry, setBlobEntry] = useState(null);

    useEffect(() => {
        if (!file) return;
        let url = null;
        try {
            url = URL.createObjectURL(file);
        } catch {
            return;
        }
        const timer = setTimeout(() => {
            setBlobEntry({ file, url });
        }, 0);
        return () => {
            clearTimeout(timer);
            URL.revokeObjectURL(url);
        };
    }, [file]);

    const previewUrl = file
        ? (blobEntry?.file === file ? blobEntry.url : null)
        : isExisting
            ? (fileVal?.url || null)
            : null;

    const resolvedThumbSrc = previewUrl ? getAuthenticatedMediaUrl(previewUrl) : null;
    const isPdfExisting = typeof previewUrl === 'string' && previewUrl.toLowerCase().includes('.pdf');

    const handleDragOver = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isDragging) setIsDragging(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        const dropped = e.dataTransfer?.files;
        if (dropped && dropped.length > 0 && setValue) {
            setValue(id, [dropped[0]], { shouldValidate: true, shouldDirty: true });
        }
    };

    return (
        <div className="flex flex-col">
            <input
                id={inputId}
                type="file"
                className="peer sr-only"
                accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                {...register(id, {
                    validate: {
                        required: (val) => {
                            if (!isRequired) return true;
                            if (val && (val.isExisting || (val.length && val.length > 0))) {
                                return true;
                            }
                            return `${label} is required.`;
                        },
                        lessThan10MB: (val) => {
                            if (val && val.isExisting) return true;
                            if (!val?.[0]) return true;
                            const isUnderLimit = val[0].size <= 10 * 1024 * 1024;
                            return isUnderLimit || "File is too large. Please use a photo smaller than 10MB.";
                        },
                        acceptedFormats: (val) => {
                            if (val && val.isExisting) return true;
                            if (!val?.[0]) return true;
                            const filename = val[0].name.toLowerCase();
                            const allowedExtensions = ['.jpg', '.jpeg', '.png'];
                            const isValid = allowedExtensions.some(ext => filename.endsWith(ext));
                            return isValid || "Only JPG or PNG photos are allowed.";
                        }
                    }
                })}
            />

            <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`rounded-xl border-2 border-dashed transition-colors peer-focus-within:ring-2 peer-focus-visible:ring-2 peer-focus-visible:ring-green-700/40 peer-focus-visible:border-green-700 ${
                    isDragging
                        ? "border-green-700 bg-green-50"
                        : hasAnyFile
                            ? "border-green-600/60 bg-white shadow-2xs"
                            : errors[id]
                                ? "border-red-500 bg-red-50/40"
                                : "border-stone-200 bg-white hover:border-green-700/70 hover:bg-stone-50/60"
                }`}
            >
                {hasAnyFile ? (
                    <div className="p-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-green-700 bg-green-50 border border-green-600/25 px-2 py-0.5 rounded-md">
                                    <CheckCircle2 size={11} />
                                    {isExisting && !isNewUpload ? "Saved on File" : "Photo Ready"}
                                </span>
                                <p className="text-xs font-bold text-stone-800 mt-1.5 leading-snug">{label}</p>
                            </div>
                        </div>

                        {resolvedThumbSrc && !isPdfExisting && (
                            <button
                                type="button"
                                onClick={() => onPreview && onPreview(previewUrl, fileName)}
                                className="group relative block w-full overflow-hidden rounded-lg border border-stone-200 bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700"
                            >
                                <img
                                    src={resolvedThumbSrc}
                                    alt={`Preview of ${label}`}
                                    className="h-28 w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                                />
                                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-stone-900/75 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                                    <Eye size={12} />
                                    Tap to zoom
                                </span>
                            </button>
                        )}

                        <p className="text-[11px] font-medium text-stone-600 truncate" title={fileName || ''}>
                            {fileName}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {previewUrl && onPreview && (
                                <button
                                    type="button"
                                    onClick={() => onPreview(previewUrl, fileName)}
                                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-[11px] font-bold transition-colors"
                                >
                                    <Eye size={13} />
                                    Preview
                                </button>
                            )}
                            <label
                                htmlFor={inputId}
                                className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-green-700/30 bg-green-50 hover:bg-green-100 text-green-800 text-[11px] font-bold cursor-pointer transition-colors"
                            >
                                <RefreshCw size={12} />
                                Change
                            </label>
                            {setValue && (
                                <button
                                    type="button"
                                    onClick={() => setValue(id, null, { shouldValidate: true, shouldDirty: true })}
                                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold transition-colors cursor-pointer"
                                >
                                    <Trash2 size={12} />
                                    Discard
                                </button>
                            )}
                        </div>
                    </div>
                ) : (
                    <label
                        htmlFor={inputId}
                        className="flex flex-col items-center justify-center text-center p-5 min-h-[148px] cursor-pointer"
                    >
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center mb-2.5 ${
                            errors[id] ? "bg-red-100 text-red-600" : "bg-stone-100 text-stone-600"
                        }`}>
                            {id.includes('carrier') || id.includes('license') ? <UploadCloud size={18} /> : <Camera size={18} />}
                        </div>
                        <span className={`text-xs font-bold leading-snug ${errors[id] ? "text-red-700" : "text-stone-800"}`}>
                            {label}
                        </span>
                        {desc && (
                            <span className="text-[11px] text-stone-500 font-medium mt-1 leading-relaxed max-w-[240px]">
                                {desc}
                            </span>
                        )}
                        <span className="mt-3 inline-flex items-center gap-1.5 text-[11px] font-bold text-stone-700 bg-stone-100 border border-stone-200 px-3 py-1.5 rounded-lg">
                            {isDragging ? "Drop photo here" : isRequired ? "Take Photo or Choose File" : "Upload Photo (Optional)"}
                        </span>
                    </label>
                )}
            </div>

            {errors[id] && (
                <p className="text-red-600 text-[11px] mt-1.5 font-bold">
                    {errors[id].message}
                </p>
            )}
        </div>
    );
};

export default UploadDocument;
