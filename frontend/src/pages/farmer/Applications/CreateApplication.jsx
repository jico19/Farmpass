import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import FarmerInfo from "./FarmerInfo";
import UploadDocument from "./UploadDocument";
import ReviewApplication from "./ReviewApplication";
import { Check, Info, ShieldAlert } from "lucide-react";
import { useCreateApplication, usePreValidateApplication } from '../../../hooks/useApplications';
import { useNavigate, Link } from "react-router-dom";
import { toast } from "sonner";
import ConfirmationModal from '../../../components/ui/ConfirmationModal';
import useAuthStore from '../../../store/authStore';

/**
 * Create Application Flow
 * Redesigned for Farmer-Friendly simplicity, high-signal minimalism, and mobile responsiveness.
 * Follows the FarmPass Design System 2.0 guidelines.
 */
const CreateApplication = () => {
    const { user, fetchUserProfile } = useAuthStore();
    const [step, setStep] = useState(1);
    const [validationAttempt, setValidationAttempt] = useState(0);
    const [origins, setOrigins] = useState(() => [{ id: Date.now(), barangay: '', number_of_pigs: '' }]);
    const [confirmModal, setConfirmModal] = useState(null);
    const [validationRejection, setValidationRejection] = useState(null);
    const { mutateAsync: preValidate, isPending: isValidating } = usePreValidateApplication();
    const { mutateAsync: createApplication, isPending } = useCreateApplication();
    const isBusy = isValidating || isPending;
    const navigate = useNavigate();

    useEffect(() => {
        fetchUserProfile();
    }, [fetchUserProfile]);

    const {
        register,
        handleSubmit,
        reset,
        watch,
        getValues,
        trigger,
        setValue,
        formState: { errors }
    } = useForm();

    const addOrigin = () => {
        setOrigins([...origins, { id: Date.now(), barangay: '', number_of_pigs: '' }]);
    };

    const removeOrigin = (id) => {
        if (origins.length > 1) {
            setOrigins(origins.filter(o => o.id !== id));
        }
    };

    const buildApplicationFormData = (data) => {
        const resolvedPurpose = data.purpose === 'Other' && data.other_purpose?.trim()
            ? data.other_purpose.trim()
            : data.purpose;

        const formData = new FormData();
        formData.append('destination', data.destination);
        formData.append('transport_date', data.transport_date);
        formData.append('purpose', resolvedPurpose);

        origins.forEach((o, index) => {
            formData.append(`origins[${index}][barangay]`, data[`barangay_${o.id}`]);
            formData.append(`origins[${index}][source_farmer_name]`, data[`source_farmer_name_${o.id}`] || '');
            formData.append(`origins[${index}][source_phone_no]`, data[`source_phone_no_${o.id}`] || '');
            formData.append(`origins[${index}][inahin]`, data[`inahin_${o.id}`] || 0);
            formData.append(`origins[${index}][barako]`, data[`barako_${o.id}`] || 0);
            formData.append(`origins[${index}][fattener]`, data[`fattener_${o.id}`] || 0);
            formData.append(`origins[${index}][grower]`, data[`grower_${o.id}`] || 0);
            formData.append(`origins[${index}][bulaw]`, data[`bulaw_${o.id}`] || 0);
            formData.append(`origins[${index}][starter]`, data[`starter_${o.id}`] || 0);
        });

        ['handlers_license', 'transport_carrier_reg'].forEach(docType => {
            if (data[docType]?.[0]) formData.append(docType, data[docType][0]);
        });

        origins.forEach((o, index) => {
            ['cis', 'endorsement_cert'].forEach(docType => {
                const key = `origin_${index}_${docType}`;
                const dataKey = `origin_${o.id}_${docType}`;
                if (data[dataKey]?.[0]) formData.append(key, data[dataKey][0]);
            });
        });

        return formData;
    };

    const handleFormSubmit = (data) => {
        setConfirmModal({
            title: "Send Permit Request?",
            message: "We will quickly check your uploaded documents against your form details before sending. Continue?",
            yesText: "Yes, Check & Send",
            yesVariant: "success",
            type: "success",
            onYes: async () => {
                setConfirmModal(null);
                setValidationRejection(null);

                try {
                    await preValidate(buildApplicationFormData(data));
                    await createApplication(buildApplicationFormData(data));
                    reset();
                    setStep(1);
                    setValidationRejection(null);
                    navigate('/farmer/');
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
            },
            onClose: () => {
                setConfirmModal(null);
            }
        });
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

    if (user?.verification_status && user?.verification_status !== 'VERIFIED') {
        return (
            <div className="max-w-2xl mx-auto p-4 sm:p-8 md:p-12 space-y-6">
                <div className="bg-white border border-stone-200 rounded-xl p-6 sm:p-10 space-y-6 text-center shadow-xl">
                    <div className="w-16 h-16 bg-amber-100 text-amber-800 rounded-xl flex items-center justify-center mx-auto">
                        <ShieldAlert size={36} />
                    </div>
                    <div className="space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-amber-700">Account Restricted</p>
                        <h2 className="text-2xl sm:text-3xl font-black text-stone-900 uppercase tracking-tight">
                            Document Verification Required
                        </h2>
                        <p className="text-stone-600 text-xs sm:text-sm max-w-md mx-auto leading-relaxed">
                            Municipal regulations require farmers to have verified standing credentials before submitting livestock transport permit requests.
                        </p>
                    </div>

                    <div className="bg-stone-50 border border-stone-200 rounded-lg p-4 text-left space-y-2 text-xs text-stone-700 max-w-md mx-auto">
                        <p className="font-black text-[10px] uppercase tracking-wider text-stone-500">Required Documents:</p>
                        <ul className="list-disc list-inside space-y-1">
                            <li>Handler's License (BAI)</li>
                            <li>Transport License / Vehicle Registration (OR/CR)</li>
                        </ul>
                    </div>

                    <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
                        <Link
                            to="/farmer"
                            className="px-6 py-3 border border-stone-300 text-stone-700 text-xs font-black uppercase tracking-widest hover:bg-stone-100 rounded-lg shadow-xs transition-colors"
                        >
                            Back to Dashboard
                        </Link>
                        <Link
                            to="/farmer/verification"
                            className="px-6 py-3 bg-green-700 hover:bg-green-600 text-white text-xs font-black uppercase tracking-widest rounded-lg shadow-xs transition-colors"
                        >
                            Upload Documents Now →
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    return (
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
                    isLoading={isBusy}
                />
            
            <div className="flex-1 max-w-3xl mx-auto p-3 sm:p-6 md:p-10 space-y-5 sm:space-y-8 bg-white min-h-full">
                {/* Header & Friendly Guidance */}
                <div className="space-y-3 sm:space-y-4">
                    <div className="space-y-0.5 sm:space-y-1">
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-green-700">New Request</p>
                        <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-stone-800 tracking-tight uppercase leading-tight">Apply for a Permit</h1>
                    </div>
                    <p className="text-stone-500 font-medium text-xs sm:text-sm max-w-xl">
                        Complete these 3 simple steps to request your livestock transport permit.
                    </p>

                    {/* Progress Tracker */}
                    <div className="pt-2 sm:pt-4">
                        {/* Mobile-only Progress Indicator */}
                        <div className="md:hidden space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest text-stone-500">
                                <span>Step {step} of 3</span>
                                <span className="text-green-700 font-bold">
                                    {step === 1 ? "Travel Details" : step === 2 ? "Attach Files" : "Review & Send"}
                                </span>
                            </div>
                            <div className="w-full bg-stone-100 h-2 border border-stone-200 rounded-full overflow-hidden">
                                <div 
                                    className="bg-green-700 h-full w-full origin-left transition-transform duration-300 ease-smooth motion-reduce:transition-none"
                                    style={{ transform: `scaleX(${step / 3})` }}
                                />
                            </div>
                        </div>

                        {/* Desktop-only Stepper */}
                        <nav aria-label="Application progress" className="hidden md:flex items-center pt-4">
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
                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm border-2 transition-[color,background-color,border-color,box-shadow] duration-150 ease-smooth motion-reduce:transition-none
                                                ${isCompleted
                                                    ? "bg-green-700 border-green-700 text-white shadow-2xs group-hover:bg-green-600 group-hover:border-green-600"
                                                    : isCurrent
                                                        ? "bg-white border-stone-800 text-stone-800 ring-2 ring-stone-800/10"
                                                        : "bg-white border-stone-200 text-stone-300"}`}
                                            >
                                                {isCompleted ? <Check size={18} strokeWidth={3} /> : num}
                                            </div>
                                            <span className={`text-[10px] font-black uppercase tracking-widest transition-colors duration-150 ${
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
                                                <div className="h-[2px] w-full bg-stone-200 overflow-hidden rounded-full">
                                                    <div 
                                                        className="h-full w-full origin-left bg-green-700 transition-transform duration-300 ease-smooth motion-reduce:transition-none"
                                                        style={{ transform: `scaleX(${step > num ? 1 : 0})` }}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </nav>
                    </div>
                </div>

                {/* Form Content - Clean Canvas with Animated Step Transitions */}
                <div className="pt-6 border-t border-stone-200">
                    <form onSubmit={handleSubmit(handleFormSubmit)}>
                        <div key={step}>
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
                                const isEndorsementRequired = !destinationMuniKey?.toUpperCase().includes('SARIAYA');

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
                                                    const step2Fields = origins.flatMap(o => {
                                                        const fields = [`origin_${o.id}_cis`];
                                                        if (isEndorsementRequired) {
                                                            fields.push(`origin_${o.id}_endorsement_cert`);
                                                        }
                                                        return fields;
                                                    });
                                                    nextStep(step2Fields, "Please upload the required barangay certificates for each starting location.");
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
                                                isSubmitting={isPending}
                                                isValidating={isValidating}
                                                validationRejection={validationRejection}
                                                origins={origins}
                                                isEndorsementRequired={isEndorsementRequired}
                                            />
                                        )}
                                    </>
                                );
                            })()}
                        </div>
                    </form>
                </div>

                {/* Help Notice */}
                {step === 1 && (
                    <div className="bg-stone-50 border border-stone-200 rounded-xl p-4 sm:p-5 flex gap-3.5 items-start">
                        <div className="bg-white p-2 border border-stone-200 rounded-lg text-green-700 shrink-0 shadow-2xs">
                            <Info size={16} />
                        </div>
                        <div className="space-y-1">
                            <p className="text-[10px] font-black uppercase tracking-widest text-stone-500">What to Prepare for Step 2</p>
                            <p className="text-xs text-stone-600 leading-relaxed font-medium">
                                Your verified Handler's License and Vehicle Registration are automatically attached. Have a clear photo of your Barangay Certificate of Inspection (CIS) ready — plus a Barangay Endorsement if transporting outside Sariaya.
                            </p>
                        </div>
                    </div>
                )}
            </div>
        </>
    );
};

export default CreateApplication;
