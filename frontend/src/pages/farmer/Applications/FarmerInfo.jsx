import { useContentLoading } from '../../../components/ui/loadingContext';
import LoadingField from '../../../components/ui/LoadingField';
import { useState, useEffect, useRef, useMemo } from "react";
import { useGetMaps } from '../../../hooks/useMaps';
import useAuthStore from '../../../store/authStore';
import { Navigation, Calendar, Plus, ArrowRight, ChevronRight, ChevronDown, User, Phone, MapPin, Check, AlertCircle } from "lucide-react";
import { getMunicipalities, getBarangays, buildDestinationString } from '../../../lib/region4a';

const ANIMAL_CATEGORIES = [
    {
        name: "Breeding",
        items: [
            { key: "inahin", label: "Sow (Inahin)" },
            { key: "barako", label: "Boar (Barako)" }
        ]
    },
    {
        name: "Growing",
        items: [
            { key: "starter", label: "Starter (Biik / Piglet)" },
            { key: "grower", label: "Grower" },
            { key: "fattener", label: "Fattener" }
        ]
    },
    {
        name: "Other",
        items: [
            { key: "bulaw", label: "Bulaw (Dumalaga / Young Gilt)" }
        ]
    }
];

const Stepper = ({ fieldName, label, watch, setValue }) => {
    const rawVal = watch(fieldName);
    const val = rawVal !== undefined ? parseInt(rawVal, 10) : 0;
    const displayVal = isNaN(val) ? 0 : val;
    const isPositive = displayVal > 0;

    const handleDecrement = () => {
        setValue(fieldName, Math.max(0, displayVal - 1), { shouldValidate: true, shouldDirty: true });
    };

    const handleIncrement = () => {
        setValue(fieldName, displayVal + 1, { shouldValidate: true, shouldDirty: true });
    };

    const handleInputChange = (e) => {
        const text = e.target.value;
        if (text === '') {
            setValue(fieldName, '', { shouldValidate: true, shouldDirty: true });
            return;
        }
        const parsed = parseInt(text, 10);
        setValue(fieldName, isNaN(parsed) ? 0 : Math.max(0, parsed), { shouldValidate: true, shouldDirty: true });
    };

    const handleBlur = () => {
        if (watch(fieldName) === '') {
            setValue(fieldName, 0, { shouldValidate: true, shouldDirty: true });
        }
    };

    return (
        <div
            className={`flex items-center justify-between border bg-white select-none h-10 w-[124px] sm:w-[136px] rounded-lg shrink-0 overflow-hidden shadow-2xs transition-colors ${
                isPositive ? "border-green-600/50" : "border-stone-200"
            }`}
        >
            <button
                type="button"
                onClick={handleDecrement}
                aria-label={`Decrease ${label}`}
                disabled={displayVal <= 0}
                className="w-10 h-full flex items-center justify-center bg-stone-50 hover:bg-stone-100 active:bg-stone-200 text-stone-700 font-bold text-base transition-colors border-r border-stone-200 disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
            >
                −
            </button>
            <input
                type="number"
                inputMode="numeric"
                min="0"
                aria-label={label}
                value={rawVal ?? 0}
                onChange={handleInputChange}
                onBlur={handleBlur}
                onFocus={(e) => e.target.select()}
                className={`w-full text-center text-sm font-black border-0 p-0 focus:ring-0 focus:outline-none bg-white [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                    isPositive ? "text-green-800" : "text-stone-700"
                }`}
            />
            <button
                type="button"
                onClick={handleIncrement}
                aria-label={`Increase ${label}`}
                className="w-10 h-full flex items-center justify-center bg-stone-50 hover:bg-stone-100 active:bg-stone-200 text-stone-700 font-bold text-base transition-colors border-l border-stone-200 shrink-0"
            >
                +
            </button>
        </div>
    );
};

const FarmerInfo = ({
    register,
    errors,
    nextStep,
    origins,
    addOrigin,
    removeOrigin,
    watch,
    setValue,
    validationAttempt = 0
}) => {
    const { data: map, isLoading: mapLoading, isError } = useGetMaps();
    const { user } = useAuthStore();
    const inheritedLoading = useContentLoading();
    const isLoading = mapLoading || inheritedLoading;
    const [activeOriginId, setActiveOriginId] = useState(origins[0]?.id || null);
    const prevLength = useRef(origins.length);
    const originRefs = useRef({});

    const profileFullName = useMemo(
        () => [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim(),
        [user?.first_name, user?.last_name]
    );
    const profilePhone = user?.phone_no || '';
    const canUseProfile = Boolean(profileFullName || profilePhone);

    const isOriginUsingProfile = (originId) => {
        if (!canUseProfile) return false;
        const currentName = (watch(`source_farmer_name_${originId}`) || '').trim();
        const currentPhone = (watch(`source_phone_no_${originId}`) || '').trim();
        const nameMatches = !profileFullName || currentName === profileFullName;
        const phoneMatches = !profilePhone || currentPhone === profilePhone;
        return nameMatches && phoneMatches;
    };

    const toggleOriginWithProfile = (originId) => {
        if (isOriginUsingProfile(originId)) {
            setValue(`source_farmer_name_${originId}`, '', { shouldValidate: true, shouldDirty: true });
            setValue(`source_phone_no_${originId}`, '', { shouldValidate: true, shouldDirty: true });
            return;
        }
        if (profileFullName) {
            setValue(`source_farmer_name_${originId}`, profileFullName, { shouldValidate: true, shouldDirty: true });
        }
        if (profilePhone) {
            setValue(`source_phone_no_${originId}`, profilePhone, { shouldValidate: true, shouldDirty: true });
        }
    };

    const profileFillSummary = profileFullName && profilePhone
        ? "your name and mobile number"
        : profileFullName
            ? "your name"
            : "your mobile number";

    const hasOriginError = (originId) => Boolean(
        errors[`barangay_${originId}`] ||
        errors[`source_farmer_name_${originId}`] ||
        errors[`source_phone_no_${originId}`] ||
        errors[`pigs_total_${originId}`]
    );

    useEffect(() => {
        let timer;
        if (prevLength.current === 0 && origins.length > 0) {
            timer = setTimeout(() => setActiveOriginId(origins[0].id), 0);
        } else if (origins.length > prevLength.current && origins.length > 0) {
            timer = setTimeout(() => setActiveOriginId(origins[origins.length - 1].id), 0);
        } else if (origins.length < prevLength.current) {
            const exists = origins.some(o => o.id === activeOriginId);
            if (!exists && origins.length > 0) {
                timer = setTimeout(() => setActiveOriginId(origins[origins.length - 1].id), 0);
            }
        }
        prevLength.current = origins.length;
        return () => clearTimeout(timer);
    }, [origins, activeOriginId]);

    useEffect(() => {
        if (!validationAttempt) return;
        const firstInvalidOrigin = origins.find((o) =>
            errors[`barangay_${o.id}`] ||
            errors[`source_farmer_name_${o.id}`] ||
            errors[`source_phone_no_${o.id}`] ||
            errors[`pigs_total_${o.id}`]
        );
        if (!firstInvalidOrigin) return;

        const timer = setTimeout(() => {
            setActiveOriginId(firstInvalidOrigin.id);
            const node = originRefs.current[firstInvalidOrigin.id];
            if (node && typeof node.scrollIntoView === 'function') {
                node.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 0);
        return () => clearTimeout(timer);
    }, [validationAttempt, origins, errors]);

    const getOriginTotal = (originId) => {
        const inahin = parseInt(watch(`inahin_${originId}`) || 0, 10);
        const barako = parseInt(watch(`barako_${originId}`) || 0, 10);
        const fattener = parseInt(watch(`fattener_${originId}`) || 0, 10);
        const grower = parseInt(watch(`grower_${originId}`) || 0, 10);
        const bulaw = parseInt(watch(`bulaw_${originId}`) || 0, 10);
        const starter = parseInt(watch(`starter_${originId}`) || 0, 10);
        return inahin + barako + fattener + grower + bulaw + starter;
    };

    const getGlobalTotal = () => {
        return origins.reduce((acc, o) => acc + getOriginTotal(o.id), 0);
    };

    const globalTotal = getGlobalTotal();

    const municipalities = useMemo(() => getMunicipalities(), []);
    const municipalitiesByProvince = useMemo(() => {
        const grouped = {};
        for (const item of municipalities) {
            if (!grouped[item.province]) {
                grouped[item.province] = [];
            }
            grouped[item.province].push(item);
        }
        return grouped;
    }, [municipalities]);

    const selectedMuniKey = watch('destination_municipality');
    const selectedBarangay = watch('destination_barangay');
    const destinationStreet = watch('destination_street');
    const currentPurpose = watch('purpose');
    const availableBarangays = useMemo(() => getBarangays(selectedMuniKey), [selectedMuniKey]);

    const nonSlaughterableCount = origins.reduce((sum, o) =>
        sum + parseInt(watch(`starter_${o.id}`) || 0, 10)
            + parseInt(watch(`grower_${o.id}`) || 0, 10)
            + parseInt(watch(`bulaw_${o.id}`) || 0, 10), 0
    );
    const slaughterableCount = origins.reduce((sum, o) =>
        sum + parseInt(watch(`fattener_${o.id}`) || 0, 10)
            + parseInt(watch(`inahin_${o.id}`) || 0, 10)
            + parseInt(watch(`barako_${o.id}`) || 0, 10), 0
    );
    const isSlaughterAllowed = slaughterableCount > 0 || (nonSlaughterableCount === 0 && slaughterableCount === 0);

    useEffect(() => {
        if (!isSlaughterAllowed && currentPurpose === 'Slaughter') {
            setValue('purpose', '', { shouldValidate: true });
        }
    }, [isSlaughterAllowed, currentPurpose, setValue]);

    const prevMuniKey = useRef(selectedMuniKey);
    useEffect(() => {
        if (prevMuniKey.current && prevMuniKey.current !== selectedMuniKey) {
            setValue('destination_barangay', '', { shouldValidate: true });
        }
        prevMuniKey.current = selectedMuniKey;
    }, [selectedMuniKey, setValue]);

    useEffect(() => {
        if (!selectedMuniKey && !selectedBarangay && !destinationStreet) {
            return;
        }
        const formatted = buildDestinationString({
            street: destinationStreet,
            barangay: selectedBarangay,
            municipalityKey: selectedMuniKey
        });
        setValue('destination', formatted, { shouldValidate: !!selectedBarangay });
    }, [selectedMuniKey, selectedBarangay, destinationStreet, setValue]);

    if (isError) {
        return (
            <div className="p-8 text-center text-red-700 font-bold bg-red-50 border border-red-200 rounded-xl text-xs space-y-1">
                <p className="uppercase tracking-widest">Failed to load barangay data.</p>
                <p className="font-medium text-red-600">Please check your connection and refresh the page.</p>
            </div>
        );
    }

    const inputClass = (error) =>
        `w-full pl-10 pr-3.5 py-2.5 sm:py-3 bg-white border ${
            error ? 'border-red-500 bg-red-50/40' : 'border-stone-200'
        } rounded-lg shadow-2xs focus:ring-2 focus:ring-green-700/15 focus:border-green-700 outline-none transition-colors text-sm font-medium text-stone-800 placeholder:text-stone-400`;

    const selectClass = (error) =>
        `w-full px-3.5 py-2.5 sm:py-3 bg-white border ${
            error ? 'border-red-500 bg-red-50/40' : 'border-stone-200'
        } rounded-lg shadow-2xs focus:ring-2 focus:ring-green-700/15 focus:border-green-700 outline-none transition-colors text-sm font-medium text-stone-800`;

    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const minDate = `${yyyy}-${mm}-${dd}`;

    return (
        <div className="space-y-6 sm:space-y-8 pb-24 sm:pb-0">
            <div className="border-b border-stone-200 pb-3 sm:pb-4">
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-500">Step 1</p>
                <h2 className="text-base sm:text-lg font-black text-stone-800 uppercase tracking-tight">Travel & Animal Details</h2>
            </div>

            {/* Origins Section */}
            <div className="space-y-4">
                {origins.map((origin, index) => {
                    const barangayId = watch(`barangay_${origin.id}`);
                    const barangayName = map?.find(m => String(m.id) === String(barangayId))?.name;
                    const isActive = activeOriginId === origin.id;
                    const originHasError = hasOriginError(origin.id);
                    const originTotal = getOriginTotal(origin.id);

                    return (
                        <div
                            key={origin.id}
                            ref={(el) => { originRefs.current[origin.id] = el; }}
                            className={`border rounded-xl bg-white shadow-xs overflow-hidden transition-colors ${
                                originHasError ? "border-red-300" : "border-stone-200"
                            }`}
                        >
                            {/* Accordion Header */}
                            <div className="flex justify-between items-center bg-white hover:bg-stone-50/80 transition-colors">
                                <button
                                    type="button"
                                    aria-expanded={isActive}
                                    onClick={() => setActiveOriginId(isActive ? null : origin.id)}
                                    className="flex-1 flex items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left cursor-pointer select-none focus:outline-none focus-visible:bg-stone-50"
                                >
                                    <div className="flex flex-col min-w-0">
                                        <div className="flex items-center flex-wrap gap-2">
                                            <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                                Starting Location #{index + 1}
                                            </span>
                                            {!isActive && originHasError && (
                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold uppercase tracking-wider">
                                                    <AlertCircle size={11} />
                                                    Needs attention
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-sm font-bold text-stone-800 flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
                                            <span className="truncate">
                                                {barangayName ? `Barangay ${barangayName}` : 'Select Barangay'}
                                            </span>
                                            <span className={`font-semibold text-xs ${originTotal > 0 ? "text-green-700" : "text-stone-500"}`}>
                                                ({originTotal} {originTotal === 1 ? 'pig' : 'pigs'})
                                            </span>
                                        </span>
                                    </div>
                                    <div className="text-stone-400 shrink-0">
                                        {isActive ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                                    </div>
                                </button>

                                {origins.length > 1 && (
                                    <div className="pr-4 sm:pr-5 pl-1 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => removeOrigin(origin.id)}
                                            className="text-[10px] font-black uppercase tracking-widest text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 px-2.5 py-1.5 rounded-md transition-colors"
                                        >
                                            Remove
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* Accordion Body (kept mounted with hidden class so collapsed origins still validate) */}
                            <div className={isActive ? "p-4 sm:p-5 border-t border-stone-200 bg-stone-50/30 space-y-5" : "hidden"}>
                                <div className="space-y-1.5">
                                    <label htmlFor={`barangay_${origin.id}`} className="text-[10px] font-black text-stone-600 uppercase tracking-widest block">
                                        Barangay where the pigs are now <span className="text-red-500">*</span>
                                    </label>
                                    <LoadingField loading={isLoading}>
                                        <select
                                            id={`barangay_${origin.id}`}
                                            {...register(`barangay_${origin.id}`, { required: true })}
                                            className={selectClass(errors[`barangay_${origin.id}`])}
                                        >
                                            <option value="">-- Select Barangay --</option>
                                            {map?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                                        </select>
                                    </LoadingField>
                                    {errors[`barangay_${origin.id}`] && (
                                        <p className="text-[11px] font-bold text-red-600 mt-1">
                                            Please select a starting barangay.
                                        </p>
                                    )}
                                </div>

                                {/* Source Farm / Pig Owner Details */}
                                <div className="p-4 bg-white border border-stone-200 rounded-lg space-y-3.5">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                        Source Farm / Pig Owner (For Checkpoint SMS)
                                    </p>

                                    {canUseProfile && (() => {
                                        const usingOwnProfile = isOriginUsingProfile(origin.id);
                                        return (
                                            <button
                                                type="button"
                                                role="checkbox"
                                                aria-checked={usingOwnProfile}
                                                onClick={() => toggleOriginWithProfile(origin.id)}
                                                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-colors btn-tactile ${
                                                    usingOwnProfile
                                                        ? "bg-green-50 border-green-600/50 text-green-950"
                                                        : "bg-stone-50/80 border-stone-200 hover:border-green-700/50 hover:bg-green-50/40 text-stone-800"
                                                }`}
                                            >
                                                <div className="flex items-start gap-2.5 min-w-0">
                                                    <span
                                                        aria-hidden="true"
                                                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                                            usingOwnProfile
                                                                ? "bg-green-700 border-green-700 text-white"
                                                                : "bg-white border-stone-300"
                                                        }`}
                                                    >
                                                        {usingOwnProfile && <Check size={11} strokeWidth={3} />}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <span className="text-xs font-bold block leading-snug">
                                                            Pigs are coming from me
                                                        </span>
                                                        <span className={`text-[11px] block leading-snug mt-0.5 ${
                                                            usingOwnProfile ? "text-green-800" : "text-stone-500"
                                                        }`}>
                                                            {usingOwnProfile
                                                                ? "Filled with your account details — tap to clear or edit below."
                                                                : `Auto-fill ${profileFillSummary} below if you own these pigs.`}
                                                        </span>
                                                    </div>
                                                </div>
                                                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-md border shrink-0 ${
                                                    usingOwnProfile
                                                        ? "bg-white text-green-800 border-green-600/30"
                                                        : "bg-white text-stone-600 border-stone-200"
                                                }`}>
                                                    {usingOwnProfile ? "Filled" : "Auto-fill"}
                                                </span>
                                            </button>
                                        );
                                    })()}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                        <div className="space-y-1.5">
                                            <label htmlFor={`source_farmer_name_${origin.id}`} className="text-[10px] font-black text-stone-600 uppercase tracking-wider block">
                                                Farmer / Farm Owner Name <span className="text-red-500">*</span>
                                            </label>
                                            <div className="relative">
                                                <User size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                                                <LoadingField loading={isLoading}>
                                                    <input
                                                        id={`source_farmer_name_${origin.id}`}
                                                        type="text"
                                                        {...register(`source_farmer_name_${origin.id}`, { required: "Source farm / pig owner name is required." })}
                                                        placeholder="Full name of pig owner"
                                                        className={inputClass(errors[`source_farmer_name_${origin.id}`])}
                                                    />
                                                </LoadingField>
                                            </div>
                                            {errors[`source_farmer_name_${origin.id}`] ? (
                                                <p className="text-[11px] font-bold text-red-600">{errors[`source_farmer_name_${origin.id}`].message}</p>
                                            ) : (
                                                <p className="text-[11px] text-stone-500 font-medium">Owner or grower of the pigs in this barangay.</p>
                                            )}
                                        </div>

                                        <div className="space-y-1.5">
                                            <label htmlFor={`source_phone_no_${origin.id}`} className="text-[10px] font-black text-stone-600 uppercase tracking-wider block">
                                                Farmer Mobile Number (SMS Alerts) <span className="text-red-500">*</span>
                                            </label>
                                            <div className="relative">
                                                <Phone size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                                                <LoadingField loading={isLoading}>
                                                    <input
                                                        id={`source_phone_no_${origin.id}`}
                                                        type="tel"
                                                        inputMode="tel"
                                                        {...register(`source_phone_no_${origin.id}`, {
                                                            required: "Farmer mobile number is required.",
                                                            pattern: {
                                                                value: /^(?:09\d{9}|\+639\d{9}|639\d{9})$/,
                                                                message: "Use a valid PH mobile number (09XXXXXXXXX).",
                                                            },
                                                        })}
                                                        placeholder="09XXXXXXXXX"
                                                        className={inputClass(errors[`source_phone_no_${origin.id}`])}
                                                    />
                                                </LoadingField>
                                            </div>
                                            {errors[`source_phone_no_${origin.id}`] ? (
                                                <p className="text-[11px] font-bold text-red-600">{errors[`source_phone_no_${origin.id}`].message}</p>
                                            ) : (
                                                <p className="text-[11px] text-stone-500 font-medium">Receives SMS alerts when verified at checkpoints.</p>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Animal Quantity Stepper Grid */}
                                <div className="space-y-2 pt-1">
                                    <LoadingField loading={isLoading}>
                                        <input
                                            type="hidden"
                                            {...register(`pigs_total_${origin.id}`, {
                                                validate: () => getOriginTotal(origin.id) > 0 || "Please enter at least 1 pig for this starting location."
                                            })}
                                        />
                                    </LoadingField>
                                    <label className="text-[10px] font-black text-stone-600 uppercase tracking-widest block">
                                        How many pigs are you transporting? <span className="text-red-500">*</span>
                                    </label>
                                    <div
                                        className={`border rounded-xl overflow-hidden transition-colors bg-white ${
                                            errors[`pigs_total_${origin.id}`] ? "border-red-500 bg-red-50/20" : "border-stone-200"
                                        }`}
                                    >
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-stone-50/60">
                                            {ANIMAL_CATEGORIES.flatMap(cat => cat.items.map(item => ({ ...item, category: cat.name }))).map((item) => {
                                                const count = parseInt(watch(`${item.key}_${origin.id}`) || 0, 10);
                                                const hasCount = !isNaN(count) && count > 0;
                                                return (
                                                    <div
                                                        key={item.key}
                                                        className={`flex items-center justify-between gap-2 p-3 rounded-lg border transition-colors ${
                                                            hasCount
                                                                ? "bg-green-50/50 border-green-600/40"
                                                                : "bg-white border-stone-200"
                                                        }`}
                                                    >
                                                        <div className="min-w-0 pr-1">
                                                            <span className={`text-xs font-bold block truncate leading-tight ${
                                                                hasCount ? "text-green-950" : "text-stone-800"
                                                            }`}>
                                                                {item.label}
                                                            </span>
                                                            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                                                                {item.category}
                                                            </span>
                                                        </div>
                                                        <Stepper
                                                            fieldName={`${item.key}_${origin.id}`}
                                                            label={item.label}
                                                            watch={watch}
                                                            setValue={setValue}
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Origin Total Summary Bar */}
                                        <div className="flex justify-between items-center px-4 py-3 bg-stone-100/80 border-t border-stone-200">
                                            <span className="text-[10px] font-black uppercase tracking-widest text-stone-600">
                                                Subtotal (This Location)
                                            </span>
                                            <span className="text-sm font-black text-stone-900 font-mono">
                                                {originTotal} <span className="text-xs font-medium text-stone-500 font-sans">{originTotal === 1 ? 'pig' : 'pigs'}</span>
                                            </span>
                                        </div>
                                        {errors[`pigs_total_${origin.id}`] && (
                                            <div className="px-4 py-3 bg-red-50 border-t border-red-200 flex items-center gap-2 text-xs font-bold text-red-700">
                                                <AlertCircle size={14} className="shrink-0" />
                                                <span>{errors[`pigs_total_${origin.id}`].message}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}

                <button
                    type="button"
                    onClick={addOrigin}
                    className="w-full py-3.5 border border-dashed border-stone-300 hover:border-green-700 hover:bg-green-50/30 bg-white text-stone-600 hover:text-green-800 text-xs font-bold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 transition-colors btn-tactile"
                >
                    <Plus size={15} /> Add Another Starting Location
                </button>
            </div>

            {/* Common Details */}
            <div className="space-y-6 pt-6 border-t border-stone-200">
                {/* Destination Section */}
                <div className="space-y-3.5">
                    <div>
                        <label className="text-[10px] font-black text-stone-600 uppercase tracking-widest block mb-1">
                            Where are the pigs going? (Destination)
                        </label>
                        <p className="text-xs text-stone-500 font-medium">Specify the farm, buyer, or slaughterhouse address.</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Municipality Dropdown */}
                        <div className="space-y-1.5">
                            <label htmlFor="destination_municipality" className="text-[10px] font-black text-stone-600 uppercase tracking-widest block">
                                Destination City / Municipality <span className="text-red-500">*</span>
                            </label>
                            <LoadingField loading={isLoading}>
                                <select
                                    id="destination_municipality"
                                    className={selectClass(errors.destination_municipality)}
                                    {...register('destination_municipality', { required: 'Please select a municipality or city.' })}
                                >
                                    <option value="">-- Select Municipality / City --</option>
                                    {Object.entries(municipalitiesByProvince).map(([province, list]) => (
                                        <optgroup key={province} label={`PROVINCE OF ${province}`}>
                                            {list.map((m) => (
                                                <option key={m.key} value={m.key}>
                                                    {m.municipality}
                                                </option>
                                            ))}
                                        </optgroup>
                                    ))}
                                </select>
                            </LoadingField>
                            {errors.destination_municipality && (
                                <p className="text-[11px] font-bold text-red-600 mt-1">
                                    {errors.destination_municipality.message || 'Municipality is required.'}
                                </p>
                            )}
                        </div>

                        {/* Barangay Dropdown */}
                        <div className="space-y-1.5">
                            <label htmlFor="destination_barangay" className="text-[10px] font-black text-stone-600 uppercase tracking-widest block">
                                Destination Barangay <span className="text-red-500">*</span>
                            </label>
                            <LoadingField loading={isLoading}>
                                <select
                                    id="destination_barangay"
                                    disabled={!selectedMuniKey}
                                    className={`${selectClass(errors.destination_barangay)} disabled:bg-stone-100 disabled:text-stone-500 disabled:cursor-not-allowed`}
                                    {...register('destination_barangay', { required: 'Please select a destination barangay.' })}
                                >
                                    <option value="">
                                        {!selectedMuniKey ? '-- Select Municipality First --' : '-- Select Barangay --'}
                                    </option>
                                    {availableBarangays.map((b) => (
                                        <option key={b} value={b}>
                                            {b}
                                        </option>
                                    ))}
                                </select>
                            </LoadingField>
                            {errors.destination_barangay && (
                                <p className="text-[11px] font-bold text-red-600 mt-1">
                                    {errors.destination_barangay.message || 'Barangay is required.'}
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Specific Street Address / Landmark (Optional) */}
                    <div className="space-y-1.5">
                        <label htmlFor="destination_street" className="text-[10px] font-black text-stone-600 uppercase tracking-widest block">
                            Specific Farm, Facility, or Street Address <span className="text-stone-500 font-semibold normal-case">(Optional)</span>
                        </label>
                        <div className="relative">
                            <MapPin className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                            <LoadingField loading={isLoading}>
                                <input
                                    id="destination_street"
                                    type="text"
                                    placeholder="Purok, street, farm name, or slaughterhouse"
                                    className={inputClass(false)}
                                    {...register('destination_street')}
                                />
                            </LoadingField>
                        </div>
                    </div>

                    {/* Hidden synchronized destination input for form submission */}
                    <LoadingField loading={isLoading}>
                        <input
                            type="hidden"
                            {...register('destination', { required: 'Destination is required.' })}
                        />
                    </LoadingField>

                    {/* Destination Preview Tag */}
                    {watch('destination') && (
                        <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-lg flex items-start gap-2.5">
                            <Navigation size={15} className="text-green-700 mt-0.5 shrink-0" />
                            <div className="text-xs min-w-0">
                                <span className="font-bold text-stone-500 uppercase text-[10px] tracking-wider block">
                                    Formatted Permit Destination
                                </span>
                                <span className="font-bold text-stone-800 uppercase tracking-wide break-words">
                                    {watch('destination')}
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                {/* Travel Date & Purpose */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-5 border-t border-stone-100">
                    <div className="space-y-2">
                        <div>
                            <label htmlFor="transport_date" className="text-[10px] font-black text-stone-600 uppercase tracking-widest block mb-1">
                                When will you transport the pigs? <span className="text-red-500">*</span>
                            </label>
                            <p className="text-xs text-stone-500 font-medium">Select your planned travel date.</p>
                        </div>
                        <div className="relative">
                            <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                            <LoadingField loading={isLoading}>
                                <input
                                    id="transport_date"
                                    type="date"
                                    min={minDate}
                                    className={inputClass(errors.transport_date)}
                                    {...register('transport_date', { required: true })}
                                />
                            </LoadingField>
                        </div>
                        {errors.transport_date && (
                            <p className="text-[11px] font-bold text-red-600 mt-1">Travel date is required.</p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <div>
                            <label htmlFor="transport_purpose" className="text-[10px] font-black text-stone-600 uppercase tracking-widest block mb-1">
                                Why are the pigs being transported? <span className="text-red-500">*</span>
                            </label>
                            <p className="text-xs text-stone-500 font-medium">Select the main reason for moving the animals.</p>
                        </div>
                        <LoadingField loading={isLoading}>
                            <select
                                id="transport_purpose"
                                className={selectClass(errors.purpose)}
                                {...register('purpose', { required: true })}
                            >
                                <option value="">-- Select Purpose --</option>
                                {isSlaughterAllowed && <option value="Slaughter">Slaughter / Katayan (For Meat)</option>}
                                <option value="Breeding">Breeding / Pampalahi</option>
                                <option value="Fattening">Fattening / Pagpapataba</option>
                                <option value="Sale / Commercial">Sale to Buyer / Pagbebenta</option>
                                <option value="Transfer / Relocation">Transfer to another Farm / Paglipat ng Bukid</option>
                                <option value="Other">Other / Iba pa</option>
                            </select>
                        </LoadingField>
                        {!isSlaughterAllowed && (
                            <p className="text-xs font-medium text-amber-900 bg-amber-50 p-3 border border-amber-200 rounded-lg mt-1.5 leading-relaxed">
                                Note: &ldquo;Slaughter&rdquo; is unavailable because your shipment contains only young or growing pigs (Starter, Grower, Bulaw), which are intended for raising or breeding.
                            </p>
                        )}
                        {currentPurpose === 'Other' && (
                            <div className="mt-2.5 space-y-1.5">
                                <label htmlFor="other_purpose" className="text-[10px] font-black text-stone-600 uppercase tracking-widest block">
                                    Please Specify Purpose <span className="text-red-500">*</span>
                                </label>
                                <LoadingField loading={isLoading}>
                                    <input
                                        id="other_purpose"
                                        type="text"
                                        placeholder="Enter specific transport reason..."
                                        className={selectClass(errors.other_purpose)}
                                        {...register('other_purpose', {
                                            validate: (val) =>
                                                watch('purpose') !== 'Other' || Boolean(val && val.trim()) || 'Please specify the purpose.'
                                        })}
                                    />
                                </LoadingField>
                                {errors.other_purpose && (
                                    <p className="text-[11px] font-bold text-red-600 mt-1">
                                        {errors.other_purpose.message || 'Please specify the purpose.'}
                                    </p>
                                )}
                            </div>
                        )}
                        {errors.purpose && (
                            <p className="text-[11px] font-bold text-red-600 mt-1">Purpose is required.</p>
                        )}
                    </div>
                </div>
            </div>

            {/* Desktop Footer Bar with Grand Total */}
            <div className="hidden sm:flex items-center justify-between pt-6 border-t border-stone-200 gap-4">
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-stone-50 border border-stone-200">
                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">Total Shipment</span>
                    <span className="text-sm font-black text-stone-900 font-mono">
                        {globalTotal} <span className="text-xs font-medium text-stone-500 font-sans">{globalTotal === 1 ? 'pig' : 'pigs'}</span>
                    </span>
                </div>
                <button
                    type="button"
                    onClick={nextStep}
                    className="bg-green-700 hover:bg-green-600 text-white px-7 py-3 text-xs font-black uppercase tracking-widest rounded-lg shadow-xs inline-flex items-center gap-2 transition-colors btn-tactile"
                >
                    Next: Attach Files
                    <ArrowRight size={15} />
                </button>
            </div>

            {/* Sticky Mobile Footer (Step 1 only) — sits above MobileNavbar (h-16) */}
            <div className="sm:hidden fixed bottom-16 left-0 right-0 bg-white border-t border-stone-200 px-4 py-3 flex items-center justify-between z-40 shadow-sm">
                <div className="flex flex-col">
                    <span className="text-[10px] font-black uppercase tracking-widest text-stone-500 leading-none mb-1">Total Pigs</span>
                    <span className="text-base font-black text-stone-800 leading-none">
                        {globalTotal} {globalTotal === 1 ? 'pig' : 'pigs'}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={nextStep}
                    className="bg-green-700 active:bg-green-800 hover:bg-green-600 text-white font-black uppercase tracking-widest text-xs px-5 min-h-[44px] rounded-lg shadow-xs flex items-center gap-1.5 transition-colors btn-tactile"
                >
                    Continue <ArrowRight size={14} />
                </button>
            </div>
        </div>
    );
};

export default FarmerInfo;
