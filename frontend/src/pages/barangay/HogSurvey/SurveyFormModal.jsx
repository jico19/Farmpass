import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { withAnimatedDialog } from '../../../lib/withAnimatedDialog';
import { getTodayPHDate } from '../../../lib/utils';
import { toast } from 'sonner';
import { Activity, User, Phone, X, Check, PlusCircle, Calendar, Minus, Plus, CheckCircle2 } from 'lucide-react';

const SWINE_FIELDS = [
    { key: 'inahin', label: 'Inahin (Sow)', desc: 'Breeding female' },
    { key: 'barako', label: 'Barako (Boar)', desc: 'Breeding male' },
    { key: 'starter', label: 'Starter / Biik', desc: 'Weaned piglet' },
    { key: 'grower', label: 'Grower', desc: 'Growing stage' },
    { key: 'fattener', label: 'Fattener', desc: 'Market weight' },
    { key: 'bulaw', label: 'Bulaw', desc: 'Castrated male' },
];

const toSafeInt = (val) => {
    const n = parseInt(val, 10);
    return Number.isNaN(n) || n < 0 ? 0 : n;
};

/**
 * Mobile-First Survey Form Modal with Rapid Entry ("Save & Add Next"),
 * +/- steppers, farmer roster autocomplete, and pinned header/footer.
 */
const SurveyFormModal = ({ survey, roster = [], onClose, onSubmit, isSubmitting }) => {
    const isEdit = !!survey;
    const [showSuggestions, setShowSuggestions] = useState(false);
    const [lastAdded, setLastAdded] = useState(null);
    const [sessionAdded, setSessionAdded] = useState([]);
    const farmerWrapperRef = useRef(null);

    const {
        register,
        handleSubmit,
        control,
        reset,
        setValue,
        formState: { errors, isDirty },
    } = useForm({
        defaultValues: {
            farmer_name: survey?.farmer_name || '',
            contact_number: survey?.contact_number || '',
            survey_date: survey?.survey_date || getTodayPHDate(),
            inahin: survey?.inahin ?? 0,
            barako: survey?.barako ?? 0,
            fattener: survey?.fattener ?? 0,
            grower: survey?.grower ?? 0,
            starter: survey?.starter ?? 0,
            bulaw: survey?.bulaw ?? 0,
        },
    });

    const farmerNameValue = useWatch({ control, name: 'farmer_name' }) || '';
    const selectedDate = useWatch({ control, name: 'survey_date' }) || '';
    const counts = useWatch({
        control,
        name: SWINE_FIELDS.map((f) => f.key),
    });

    const liveTotal = (counts || []).reduce((sum, val) => sum + toSafeInt(val), 0);

    const filteredRoster = useMemo(() => {
        if (!roster.length || isEdit) return [];
        const query = farmerNameValue.trim().toLowerCase();
        const matches = query
            ? roster.filter((f) => f.farmer_name?.toLowerCase().includes(query))
            : roster;
        return matches.slice(0, 6);
    }, [roster, farmerNameValue, isEdit]);

    // Close on Escape key when not submitting
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && !isSubmitting) {
                if (showSuggestions) {
                    setShowSuggestions(false);
                } else {
                    onClose();
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isSubmitting, onClose, showSuggestions]);

    // Close suggestions when clicking outside farmer field
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (farmerWrapperRef.current && !farmerWrapperRef.current.contains(e.target)) {
                setShowSuggestions(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Auto-hide the "added" confirmation banner after 3.5s
    useEffect(() => {
        if (!lastAdded) return;
        const timer = setTimeout(() => setLastAdded(null), 3500);
        return () => clearTimeout(timer);
    }, [lastAdded]);

    // Auto-focus farmer name in create mode
    useEffect(() => {
        if (!isEdit) {
            const timer = setTimeout(() => {
                document.getElementById('modal_farmer_name')?.focus();
            }, 80);
            return () => clearTimeout(timer);
        }
    }, [isEdit]);

    const handleSelectFarmer = (farmer) => {
        setValue('farmer_name', farmer.farmer_name || '', { shouldDirty: true, shouldValidate: true });
        if (farmer.contact_number) {
            setValue('contact_number', farmer.contact_number, { shouldDirty: true });
        }
        setShowSuggestions(false);
    };

    const stepCount = (key, currentVal, delta) => {
        const next = Math.max(0, toSafeInt(currentVal) + delta);
        setValue(key, next, { shouldDirty: true });
    };

    const sanitizePayload = (data) => ({
        ...data,
        farmer_name: (data.farmer_name || '').trim(),
        contact_number: (data.contact_number || '').trim(),
        inahin: toSafeInt(data.inahin),
        barako: toSafeInt(data.barako),
        starter: toSafeInt(data.starter),
        grower: toSafeInt(data.grower),
        fattener: toSafeInt(data.fattener),
        bulaw: toSafeInt(data.bulaw),
    });

    const handleFormSubmit = async (rawData, keepOpen = false) => {
        const payload = sanitizePayload(rawData);
        if (!payload.farmer_name) {
            toast.error('Farmer / Owner name is required.');
            document.getElementById('modal_farmer_name')?.focus();
            return;
        }

        const total = SWINE_FIELDS.reduce((acc, f) => acc + payload[f.key], 0);
        if (total <= 0) {
            toast.error('Please enter at least 1 pig count across the categories.');
            return;
        }

        try {
            await onSubmit(payload, { keepOpen });
            if (keepOpen) {
                setLastAdded({
                    farmerName: payload.farmer_name,
                    total,
                });
                setSessionAdded((prev) => [
                    ...prev,
                    { name: payload.farmer_name.toLowerCase(), date: payload.survey_date },
                ]);
                reset({
                    farmer_name: '',
                    contact_number: '',
                    survey_date: payload.survey_date,
                    inahin: 0,
                    barako: 0,
                    fattener: 0,
                    grower: 0,
                    starter: 0,
                    bulaw: 0,
                });
                setTimeout(() => {
                    document.getElementById('modal_farmer_name')?.focus();
                }, 80);
            }
        } catch {
            // Error toast handled by caller mutation; keep form open with user's values intact.
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-stone-900/50 backdrop-blur-xs"
            onClick={(e) => {
                if (e.target === e.currentTarget && !isSubmitting) onClose();
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="survey-modal-title"
                className="bg-white w-full max-w-lg border-t sm:border border-stone-200 shadow-xl rounded-t-2xl sm:rounded-xl overflow-hidden max-h-[92vh] flex flex-col"
            >
                {/* Pinned Header */}
                <div className="flex justify-between items-center px-4 sm:px-6 py-3.5 border-b border-stone-200 bg-stone-50/80 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-green-100 text-green-700 flex items-center justify-center shrink-0">
                            <Activity size={16} />
                        </div>
                        <div>
                            <h3 id="survey-modal-title" className="text-xs sm:text-sm font-black text-stone-900 uppercase tracking-tight">
                                {isEdit ? 'Edit Hog Survey' : 'New Hog Survey Entry'}
                            </h3>
                            <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider block">
                                Field Swine Inventory
                            </span>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isSubmitting}
                        className="w-9 h-9 flex items-center justify-center text-stone-500 hover:text-stone-800 hover:bg-stone-200/50 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                        aria-label="Close dialog"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Form wraps scrollable body + pinned footer */}
                <form
                    onSubmit={handleSubmit((data) => handleFormSubmit(data, false))}
                    className="flex-1 flex flex-col min-h-0"
                >
                    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
                        {lastAdded && (
                            <div
                                role="status"
                                aria-live="polite"
                                className="flex items-center gap-2 px-3 py-2.5 bg-green-50 border border-green-200 rounded-lg text-xs text-green-800 animate-in fade-in slide-in-from-top-1 duration-200"
                            >
                                <CheckCircle2 size={15} className="text-green-700 shrink-0" />
                                <span className="truncate">
                                    Added <strong className="font-bold">{lastAdded.farmerName}</strong> ({lastAdded.total}{' '}
                                    {lastAdded.total === 1 ? 'pig' : 'pigs'}) — ready for next entry.
                                </span>
                            </div>
                        )}

                        {/* Farmer Identity */}
                        <div className="space-y-3">
                            <div className="space-y-1 relative" ref={farmerWrapperRef}>
                                <label
                                    htmlFor="modal_farmer_name"
                                    className="text-[10px] font-black uppercase tracking-widest text-stone-600 block"
                                >
                                    Farmer / Swine Owner Name <span className="text-red-600">*</span>
                                </label>
                                <div className="relative">
                                    <User size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                                    <input
                                        id="modal_farmer_name"
                                        type="text"
                                        autoComplete="off"
                                        placeholder="e.g. Juan Dela Cruz"
                                        {...register('farmer_name', {
                                            required: 'Farmer / Owner name is required.',
                                            validate: (val) =>
                                                (val && val.trim().length > 0) || 'Farmer name cannot be blank.',
                                        })}
                                        onFocus={() => !isEdit && roster.length > 0 && setShowSuggestions(true)}
                                        onChange={(e) => {
                                            register('farmer_name').onChange(e);
                                            if (!isEdit && roster.length > 0) setShowSuggestions(true);
                                        }}
                                        disabled={isSubmitting}
                                        className="w-full h-11 pl-10 pr-3 bg-white border border-stone-300 rounded-lg shadow-2xs focus:outline-none focus:border-green-700 focus:ring-1 focus:ring-green-700/20 text-sm font-medium text-stone-800 placeholder:text-stone-400"
                                    />
                                </div>
                                {errors.farmer_name && (
                                    <p className="text-[10px] font-bold text-red-600">{errors.farmer_name.message}</p>
                                )}

                                {/* Roster Autocomplete Dropdown */}
                                {showSuggestions && filteredRoster.length > 0 && (
                                    <div className="absolute left-0 right-0 top-full mt-1 z-20 bg-white border border-stone-200 rounded-lg shadow-lg overflow-hidden divide-y divide-stone-100">
                                        <div className="px-3 py-1.5 bg-stone-50 text-[9px] font-black uppercase tracking-widest text-stone-400">
                                            Registered Farmers
                                        </div>
                                        {filteredRoster.map((f) => {
                                            const isAddedForDate =
                                                (selectedDate && f.last_survey_date === selectedDate) ||
                                                sessionAdded.some(
                                                    (item) =>
                                                        item.name === f.farmer_name?.trim().toLowerCase() &&
                                                        item.date === selectedDate
                                                );
                                            return (
                                                <button
                                                    key={f.farmer_name}
                                                    type="button"
                                                    onClick={() => handleSelectFarmer(f)}
                                                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors ${
                                                        isAddedForDate
                                                            ? 'bg-green-50/90 hover:bg-green-100/80'
                                                            : 'hover:bg-stone-50'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span
                                                            className={`text-xs font-bold truncate ${
                                                                isAddedForDate ? 'text-green-800' : 'text-stone-800'
                                                            }`}
                                                        >
                                                            {f.farmer_name}
                                                        </span>
                                                        {isAddedForDate && (
                                                            <span className="inline-flex items-center gap-0.5 text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-green-100 text-green-700 border border-green-200 shrink-0">
                                                                <Check size={10} /> Added
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="text-[11px] font-mono text-stone-500 shrink-0">
                                                        {f.contact_number || 'No contact'}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label
                                        htmlFor="modal_contact_number"
                                        className="text-[10px] font-black uppercase tracking-widest text-stone-600 block"
                                    >
                                        Contact Number
                                    </label>
                                    <div className="relative">
                                        <Phone size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                                        <input
                                            id="modal_contact_number"
                                            type="tel"
                                            inputMode="tel"
                                            placeholder="0912 345 6789"
                                            {...register('contact_number')}
                                            disabled={isSubmitting}
                                            className="w-full h-11 pl-10 pr-3 bg-white border border-stone-300 rounded-lg shadow-2xs focus:outline-none focus:border-green-700 focus:ring-1 focus:ring-green-700/20 text-sm font-mono text-stone-800 placeholder:text-stone-400"
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1">
                                    <label
                                        htmlFor="modal_survey_date"
                                        className="text-[10px] font-black uppercase tracking-widest text-stone-600 block"
                                    >
                                        Survey Date <span className="text-red-600">*</span>
                                    </label>
                                    <div className="relative">
                                        <Calendar size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                                        <input
                                            id="modal_survey_date"
                                            type="date"
                                            {...register('survey_date', { required: 'Date is required.' })}
                                            disabled={isSubmitting}
                                            className="w-full h-11 pl-10 pr-3 bg-white border border-stone-300 rounded-lg shadow-2xs focus:outline-none focus:border-green-700 focus:ring-1 focus:ring-green-700/20 text-sm font-bold text-stone-800"
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Animal Count Grid with Real-time Total Header */}
                        <div className="space-y-2.5 pt-3 border-t border-stone-100">
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-black uppercase tracking-widest text-stone-600">
                                    Swine Classification Counts
                                </span>
                                <div className="flex items-center gap-1.5 px-2.5 py-1 bg-green-50 border border-green-200 rounded-md">
                                    <span className="text-[10px] font-bold text-green-700 uppercase">Total:</span>
                                    <span className="text-xs font-mono tabular-nums font-black text-green-800">
                                        {liveTotal} {liveTotal === 1 ? 'pig' : 'pigs'}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                {SWINE_FIELDS.map(({ key, label, desc }, idx) => {
                                    const currentVal = toSafeInt(counts?.[idx]);
                                    return (
                                        <div
                                            key={key}
                                            className="bg-stone-50 border border-stone-200/90 rounded-lg p-2.5 space-y-2"
                                        >
                                            <label htmlFor={`survey-${key}`} className="block">
                                                <span className="text-[10px] font-black text-stone-800 uppercase block truncate leading-tight">
                                                    {label}
                                                </span>
                                                <span className="text-[9px] text-stone-500 block truncate leading-tight">
                                                    {desc}
                                                </span>
                                            </label>

                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => stepCount(key, currentVal, -1)}
                                                    disabled={isSubmitting || currentVal <= 0}
                                                    aria-label={`Decrease ${label}`}
                                                    className="w-8 h-9 shrink-0 rounded-md border border-stone-200 bg-white hover:bg-stone-100 active:scale-95 disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center text-stone-600 transition-colors"
                                                >
                                                    <Minus size={13} />
                                                </button>
                                                <input
                                                    id={`survey-${key}`}
                                                    type="number"
                                                    inputMode="numeric"
                                                    pattern="[0-9]*"
                                                    min="0"
                                                    placeholder="0"
                                                    {...register(key, {
                                                        setValueAs: (v) => (v === '' || v === null || Number.isNaN(Number(v)) ? 0 : Math.max(0, parseInt(v, 10))),
                                                    })}
                                                    onFocus={(e) => e.target.select()}
                                                    disabled={isSubmitting}
                                                    className="w-full min-w-0 h-9 px-1 text-center bg-white border border-stone-200 rounded-md text-sm font-mono tabular-nums font-bold text-stone-900 focus:outline-none focus:border-green-700 focus:ring-1 focus:ring-green-700/20 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => stepCount(key, currentVal, 1)}
                                                    disabled={isSubmitting}
                                                    aria-label={`Increase ${label}`}
                                                    className="w-8 h-9 shrink-0 rounded-md border border-stone-200 bg-white hover:bg-stone-100 active:scale-95 disabled:opacity-40 flex items-center justify-center text-stone-600 transition-colors"
                                                >
                                                    <Plus size={13} />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Pinned Footer */}
                    <div className="px-4 sm:px-6 py-3.5 border-t border-stone-200 bg-stone-50/70 shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isSubmitting}
                            className="h-11 px-4 bg-white border border-stone-200 hover:bg-stone-100 text-stone-600 text-xs font-bold uppercase tracking-wider rounded-lg transition-colors order-3 sm:order-1"
                        >
                            Cancel
                        </button>

                        {!isEdit && (
                            <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={handleSubmit((data) => handleFormSubmit(data, true))}
                                className="h-11 px-4 bg-white border border-green-700 text-green-700 hover:bg-green-50 text-xs font-black uppercase tracking-wider rounded-lg transition-all flex items-center justify-center gap-1.5 order-2 disabled:opacity-50"
                                title="Saves current survey and keeps form open for next farmer"
                            >
                                <PlusCircle size={15} /> Save & Add Next
                            </button>
                        )}

                        <button
                            type="submit"
                            disabled={isSubmitting || (isEdit && !isDirty)}
                            className="h-11 px-6 bg-green-700 hover:bg-green-600 active:scale-[0.98] text-white text-xs font-black uppercase tracking-widest rounded-lg shadow-xs transition-all flex items-center justify-center gap-2 order-1 sm:order-3 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                            {isSubmitting ? (
                                <>
                                    <span className="loading loading-spinner loading-xs"></span>
                                    Saving...
                                </>
                            ) : (
                                <>
                                    <Check size={16} /> {isEdit ? 'Save Changes' : 'Save Survey'}
                                </>
                            )}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default withAnimatedDialog(SurveyFormModal);
