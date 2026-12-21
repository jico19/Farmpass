import LoadingLayout from '../../../components/ui/LoadingLayout';
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import FarmerInfo from "./FarmerInfo";
import UploadDocument from "./UploadDocument";
import ReviewApplication from "./ReviewApplication";
import { Check, AlertCircle } from "lucide-react";
import { useApplicationDetail, useResubmitApplication, useEditApplication, usePreValidateApplication } from '../../../hooks/useApplications';
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { getFileObject, isFile } from '../../../lib/utils';
import { parseDestinationString } from '../../../lib/region4a';
import ConfirmationModal from '../../../components/ui/ConfirmationModal';

const STANDARD_PURPOSES = ['Slaughter', 'Breeding', 'Fattening', 'Market / Sale'];

// Helper to determine if a form value is a valid file upload (FileList or File)

// Helper to get the actual File object from a form value

/**
 * Resubmit Application Component
 * Allows farmers to correct and update rejected applications.
 * Reuses the minimalist flow from CreateApplication with pre-filled data and document retention.
 * Follows the FarmPass Design System 2.0 guidelines.
 */
const ResubmitApplication = ({ mode = "resubmit" }) => {
    const isEditMode = mode === "edit";
    const { id } = useParams();
    const [step, setStep] = useState(1);
    const [validationAttempt, setValidationAttempt] = useState(0);
    const [origins, setOrigins] = useState([]);
    const [pendingSubmitData, setPendingSubmitData] = useState(null);
    const [validationRejection, setValidationRejection] = useState(null);
    const navigate = useNavigate();
    
    const { data: application, isLoading, isError } = useApplicationDetail(id);
    const { mutateAsync: preValidate, isPending: isValidating } = usePreValidateApplication();
    const { mutateAsync: resubmit, isPending: isResubmitting } = useResubmitApplication();
    const { mutateAsync: editApp, isPending: isEditing } = useEditApplication();
    const isSubmitting = isEditMode ? isEditing : isResubmitting;
    const isBusy = isValidating || isSubmitting;

    const {
        register,
        handleSubmit,
        reset,
        watch,
        getValues,
        setValue,
        trigger,
        formState: { errors }
    } = useForm();

    // Pre-fill form when data arrives
    useEffect(() => {
        if (application) {
            const mappedOrigins = application.origins.map(o => ({
                id: o.id, // Use actual DB ID
                barangay: o.barangay,
                source_farmer_name: o.source_farmer_name || '',
                source_phone_no: o.source_phone_no || '',
                number_of_pigs: o.number_of_pigs,
                inahin: o.inahin,
                barako: o.barako,
                fattener: o.fattener,
                grower: o.grower,
                bulaw: o.bulaw,
                starter: o.starter
            }));
            const timer = setTimeout(() => setOrigins(mappedOrigins), 0);

            // Pre-fill basic fields including parsed Region 4A destination & custom purpose
            const parsedDest = parseDestinationString(application.destination);
            const rawPurpose = application.purpose || '';
            const isStandardPurpose = !rawPurpose || STANDARD_PURPOSES.includes(rawPurpose);
            const resetData = {
                destination: application.destination || '',
                destination_municipality: parsedDest.municipalityKey,
                destination_barangay: parsedDest.barangay,
                destination_street: parsedDest.street,
                transport_date: application.transport_date,
                purpose: isStandardPurpose ? rawPurpose : 'Other',
                other_purpose: isStandardPurpose ? '' : rawPurpose,
            };

            // Pre-fill common documents
            if (application.all_documents) {
                ['handlers_license', 'transport_carrier_reg'].forEach(docType => {
                    const doc = application.all_documents.find(d => d.document_type === docType);
                    if (doc) {
                        const filename = doc.file ? doc.file.substring(doc.file.lastIndexOf('/') + 1) : `${docType}.png`;
                        resetData[docType] = {
                            isExisting: true,
                            name: filename,
                            url: doc.file,
                            id: doc.id
                        };
                    }
                });
            }

            // Pre-fill origin fields and origin-specific documents
            mappedOrigins.forEach(o => {
                resetData[`barangay_${o.id}`] = o.barangay;
                resetData[`source_farmer_name_${o.id}`] = o.source_farmer_name || '';
                resetData[`source_phone_no_${o.id}`] = o.source_phone_no || '';
                resetData[`inahin_${o.id}`] = o.inahin || 0;
                resetData[`barako_${o.id}`] = o.barako || 0;
                resetData[`fattener_${o.id}`] = o.fattener || 0;
                resetData[`grower_${o.id}`] = o.grower || 0;
                resetData[`bulaw_${o.id}`] = o.bulaw || 0;
                resetData[`starter_${o.id}`] = o.starter || 0;

                const appOrigin = application.origins.find(ao => ao.id === o.id);
                if (appOrigin && appOrigin.documents) {
                    ['cis', 'endorsement_cert'].forEach(docType => {
                        const doc = appOrigin.documents.find(d => d.document_type === docType);
                        if (doc) {
                            const filename = doc.file ? doc.file.substring(doc.file.lastIndexOf('/') + 1) : `${docType}.png`;
                            resetData[`origin_${o.id}_${docType}`] = {
                                isExisting: true,
                                name: filename,
                                url: doc.file,
                                id: doc.id
                            };
                        }
                    });
                }
            });

            reset(resetData);
            return () => clearTimeout(timer);
        }
    }, [application, reset]);

    const addOrigin = () => {
        setOrigins([...origins, { id: `new_${Date.now()}`, barangay: '', number_of_pigs: '' }]);
    };

    const removeOrigin = (id) => {
        if (origins.length > 1) {
            setOrigins(origins.filter(o => o.id !== id));
        }
    };


    const allowedStatuses = isEditMode
        ? ["DRAFT", "SUBMITTED", "MANUAL", "OCR_VALIDATED"]
        : ["RESUBMISSION", "OPV_REJECTED"];
    const isStatusAllowed = application
        ? allowedStatuses.includes(application.status) && (!isEditMode || !application.is_checked)
        : true;

    if (isError || (application && !isStatusAllowed)) {
        return (
            <div className="max-w-3xl mx-auto p-4 sm:p-12 bg-white">
                <div className="bg-red-50 border border-red-200 rounded-xl shadow-xs p-10 flex flex-col items-center text-center space-y-4">
                    <AlertCircle className="text-red-600" size={32} />
                    <h2 className="text-lg font-bold text-red-700 uppercase tracking-tight">Access Denied</h2>
                    <p className="text-xs font-bold text-stone-600 uppercase tracking-widest leading-relaxed">
                        {isEditMode
                            ? "This application can no longer be edited because it has already been endorsed or processed."
                            : "This application is not available for resubmission."}
                    </p>
                    <button 
                        type="button"
                        onClick={() => navigate(isEditMode ? `/farmer/application/detail/${id}` : '/farmer/')} 
                        className="bg-stone-800 hover:bg-stone-700 text-white px-8 py-3 text-[10px] font-black uppercase tracking-widest rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                        {isEditMode ? "Back to Application" : "Return Home"}
                    </button>
                </div>
            </div>
        );
    }

    const buildUpdateFormData = (data, { includeAppId = false } = {}) => {
        const resolvedPurpose = data.purpose === 'Other' && data.other_purpose?.trim()
            ? data.other_purpose.trim()
            : data.purpose;

        const formData = new FormData();
        if (includeAppId) {
            formData.append('application_id', id);
        }
        formData.append('destination', data.destination);
        formData.append('transport_date', data.transport_date);
        formData.append('purpose', resolvedPurpose);

        origins.forEach((o, index) => {
            const prefix = `origins[${index}]`;
            if (typeof o.id === 'number') {
                formData.append(`${prefix}[id]`, o.id);
            }
            formData.append(`${prefix}[barangay]`, data[`barangay_${o.id}`]);
            formData.append(`${prefix}[source_farmer_name]`, data[`source_farmer_name_${o.id}`] || '');
            formData.append(`${prefix}[source_phone_no]`, data[`source_phone_no_${o.id}`] || '');
            formData.append(`${prefix}[inahin]`, data[`inahin_${o.id}`] || 0);
            formData.append(`${prefix}[barako]`, data[`barako_${o.id}`] || 0);
            formData.append(`${prefix}[fattener]`, data[`fattener_${o.id}`] || 0);
            formData.append(`${prefix}[grower]`, data[`grower_${o.id}`] || 0);
            formData.append(`${prefix}[bulaw]`, data[`bulaw_${o.id}`] || 0);
            formData.append(`${prefix}[starter]`, data[`starter_${o.id}`] || 0);
        });

        ['handlers_license', 'transport_carrier_reg'].forEach(docType => {
            const fileVal = data[docType];
            if (isFile(fileVal)) {
                formData.append(docType, getFileObject(fileVal));
            }
        });

        origins.forEach((o, index) => {
            ['cis', 'endorsement_cert'].forEach(docType => {
                const dataKey = `origin_${o.id}_${docType}`;
                const fileVal = data[dataKey];
                if (isFile(fileVal)) {
                    if (typeof o.id === 'number') {
                        formData.append(`origin_${o.id}_${docType}`, getFileObject(fileVal));
                    } else {
                        formData.append(`origin_idx_${index}_${docType}`, getFileObject(fileVal));
                    }
                }
            });
        });

        return formData;
    };

    const executeResubmit = async (data) => {
        setPendingSubmitData(null);
        setValidationRejection(null);

        const submitMutation = isEditMode ? editApp : resubmit;
        try {
            await preValidate(buildUpdateFormData(data, { includeAppId: true }));
            await submitMutation({ id, formData: buildUpdateFormData(data) });
            setValidationRejection(null);
            navigate(`/farmer/application/detail/${id}`);
        } catch (err) {
            const errData = err?.response?.data;
            if (errData?.code === 'document_mismatch') {
                setValidationRejection({
                    detail: errData.detail,
                    issues: errData.issues || [],
                });
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        }
    };

    const onSubmit = (data) => {
        setPendingSubmitData(data);
    };

    const nextStep = async (fieldsToValidate, errorMsg = "Please check your answers before continuing.") => {
        const isValid = await trigger(fieldsToValidate);
        if (isValid) {
            setValidationRejection(null);
            setStep((prev) => prev + 1);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
            setValidationAttempt((prev) => prev + 1);
            toast.error(errorMsg);
        }
    };

    const prevStep = () => {
        setStep((prev) => prev - 1);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const goToStep = (targetStep) => {
        if (targetStep >= 1 && targetStep < step && !isBusy) {
            setStep(targetStep);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    };

    return (
        <LoadingLayout loading={isLoading}>
        <div className="flex-1 max-w-3xl mx-auto p-3 sm:p-6 md:p-10 space-y-6 sm:space-y-8 bg-white min-h-full">
            <div className="space-y-4">
                <div className="space-y-1">
                    <p className={`text-[10px] font-black uppercase tracking-[0.2em] mb-1 ${isEditMode ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {isEditMode ? "Update Request" : "Corrective Action"}
                    </p>
                    <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-stone-800 tracking-tight uppercase leading-none">
                        {isEditMode ? "Edit Request" : "Resubmit Request"}
                    </h1>
                </div>
                <p className="text-stone-500 font-medium text-xs sm:text-sm md:text-base max-w-xl">
                    {isEditMode
                        ? "Update your travel details, pig counts, or attached documents before MAO endorses your request. Saving changes will automatically re-run OCR verification on all attached documents."
                        : "Update the necessary fields or documents to comply with the requirements. Previously uploaded documents are pre-filled so you don't need to upload them again unless you want to replace them."}
                </p>

                {/* Progress Tracker */}
                <div className="pt-2 sm:pt-4">
                    {/* Mobile-only Progress Indicator */}
                    <div className="md:hidden space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-stone-500">
                            <span>Step {step} of 3</span>
                            <span className="text-green-700">
                                {step === 1 ? "Travel Details" : step === 2 ? "Attach Files" : "Review & Send"}
                            </span>
                        </div>
                        <div className="w-full bg-stone-100 h-1.5 rounded-full overflow-hidden border border-stone-200">
                            <div 
                                className="bg-green-700 h-full transition-all duration-300 ease-out" 
                                style={{ width: `${(step / 3) * 100}%` }}
                            />
                        </div>
                    </div>

                    {/* Desktop-only Stepper */}
                    <nav aria-label="Resubmission progress" className="hidden md:flex items-center pt-4">
                        {[
                            { num: 1, label: "Travel Details" },
                            { num: 2, label: "Attach Files" },
                            { num: 3, label: "Review & Send" }
                        ].map(({ num, label }) => {
                            const isCompleted = step > num;
                            const isCurrent = step === num;
                            return (
                                <div key={num} className="flex items-center flex-1 last:flex-none">
                                    <button
                                        type="button"
                                        disabled={!isCompleted || isBusy}
                                        onClick={() => isCompleted && goToStep(num)}
                                        aria-current={isCurrent ? "step" : undefined}
                                        className={`group flex flex-col items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-700/40 rounded-lg p-1 -m-1 ${
                                            isCompleted ? "cursor-pointer" : "cursor-default"
                                        }`}
                                    >
                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm border-2 transition-[color,background-color,border-color,box-shadow] duration-150
                                            ${isCompleted
                                                ? "bg-green-700 border-green-700 text-white shadow-2xs group-hover:bg-green-600 group-hover:border-green-600"
                                                : isCurrent
                                                    ? "bg-white border-stone-800 text-stone-800 ring-2 ring-stone-800/10"
                                                    : "bg-white border-stone-200 text-stone-300"}`}
                                        >
                                            {isCompleted ? <Check size={18} strokeWidth={3} /> : num}
                                        </div>
                                        <span className={`text-[10px] font-black uppercase tracking-widest ${
                                            isCompleted
                                                ? "text-green-800 group-hover:text-green-700"
                                                : isCurrent
                                                    ? "text-stone-800"
                                                    : "text-stone-400"
                                        }`}>
                                            {label}
                                        </span>
                                    </button>
                                    {num < 3 && (
                                        <div className="flex-1 px-4 self-start mt-5">
                                            <div className={`h-[2px] w-full rounded-full ${step > num ? "bg-green-700" : "bg-stone-200"}`} />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </nav>
                </div>
            </div>

            {!isEditMode && step === 1 && (application?.remarks || application?.opv_validation?.remarks) && (
                <div className="bg-amber-50 border border-amber-200 p-5 flex gap-4 items-start">
                    <div className="bg-white p-2 border border-amber-200 text-amber-700 shrink-0">
                        <AlertCircle size={16} />
                    </div>
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-amber-700 mb-1">Reason for Return (Remarks)</p>
                        <p className="text-xs text-stone-600 leading-relaxed font-bold uppercase tracking-wide">
                            "{application?.remarks || application?.opv_validation?.remarks}"
                        </p>
                    </div>
                </div>
            )}

            <div className="pt-6 border-t border-stone-200">
                <form onSubmit={handleSubmit(onSubmit)} inert={isLoading ? true : undefined}>
                    {step === 1 && (
                        <FarmerInfo
                            register={register}
                            errors={errors}
                            watch={watch}
                            setValue={setValue}
                            validationAttempt={validationAttempt}
                            nextStep={() => {
                                const step1Fields = [
                                    'destination',
                                    'destination_municipality',
                                    'destination_barangay',
                                    'transport_date', 
                                    'purpose',
                                    ...(getValues('purpose') === 'Other' ? ['other_purpose'] : []),
                                    ...origins.map(o => `barangay_${o.id}`),
                                    ...origins.map(o => `source_farmer_name_${o.id}`),
                                    ...origins.map(o => `source_phone_no_${o.id}`),
                                    ...origins.map(o => `pigs_total_${o.id}`)
                                ];
                                nextStep(step1Fields, "Please check the highlighted fields before continuing.");
                            }}
                            origins={origins}
                            addOrigin={addOrigin}
                            removeOrigin={removeOrigin}
                        />
                    )}

                    {(() => {
                        const destinationMuniKey = watch('destination_municipality');
                        const destinationStr = watch('destination') || application?.destination || '';
                        const isSariaya = destinationMuniKey 
                            ? destinationMuniKey.toUpperCase().includes('SARIAYA') 
                            : destinationStr.toUpperCase().includes('SARIAYA');
                        const isEndorsementRequired = !isSariaya;

                        return (
                            <>
                                {step === 2 && (
                                    <UploadDocument
                                        register={register}
                                        errors={errors}
                                        watch={watch}
                                        setValue={setValue}
                                        prevStep={prevStep}
                                        nextStep={() => {
                                            const step2Fields = [
                                                'handlers_license', 
                                                'transport_carrier_reg',
                                                ...origins.flatMap(o => {
                                                    const fields = [`origin_${o.id}_cis`];
                                                    if (isEndorsementRequired) {
                                                        fields.push(`origin_${o.id}_endorsement_cert`);
                                                    }
                                                    return fields;
                                                })
                                            ];
                                            nextStep(step2Fields, "Please verify all required documents are attached.");
                                        }}
                                        origins={origins}
                                        isEndorsementRequired={isEndorsementRequired}
                                    />
                                )}

                                {step === 3 && (
                                    <ReviewApplication
                                        watch={watch}
                                        prevStep={prevStep}
                                        onEditStep={goToStep}
                                        isSubmitting={isSubmitting}
                                        isValidating={isValidating}
                                        validationRejection={validationRejection}
                                        origins={origins}
                                        isEndorsementRequired={isEndorsementRequired}
                                    />
                                )}
                            </>
                        );
                    })()}
                </form>
            </div>
            <ConfirmationModal
                isOpen={Boolean(pendingSubmitData)}
                onClose={() => !isBusy && setPendingSubmitData(null)}
                onYes={() => pendingSubmitData && executeResubmit(pendingSubmitData)}
                title={isEditMode ? "Save Changes & Re-Run OCR?" : "Resubmit Permit Request?"}
                message={isEditMode
                    ? "We will check your updated details and documents before saving. Saving resets the request to Submitted for re-verification. Continue?"
                    : "We will check your updated details and documents before resubmitting for review. Continue?"}
                yesText={isEditMode ? "Yes, Check & Save" : "Yes, Check & Send"}
                yesVariant="success"
                isSubmitting={isBusy}
                type="help"
            />
        </div>
        </LoadingLayout>
    );
};

export default ResubmitApplication;
