import { useMemo, useState } from 'react';
import { FileText, MapPin, Navigation, Printer, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import useAuthStore from '../../../store/authStore';
import { numberToWords } from '../../../lib/numberToWords';
import { buildDestinationString, getBarangays, getMunicipalities } from '../../../lib/region4a';
import ConfirmationModal from '../../../components/ui/ConfirmationModal';

const PRINT_STYLES = `
@media print {
    @page { size: A4; margin: 0; }
    html, body { height: auto !important; background: #fff !important; }
    body * { visibility: hidden !important; }
    #cis-print-area, #cis-print-area * { visibility: visible !important; }
    #cis-print-area {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
        padding: 2cm;
        margin: 0;
        border: none;
        box-shadow: none;
        font-family: 'Times New Roman', Times, serif;
        font-size: 14pt;
        color: #000;
        background: #fff;
    }
    #cis-print-area * {
        color: #000 !important;
        background: #fff !important;
        border-color: #000 !important;
    }
}
`;

const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const formatShipmentDate = (iso) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return `${months[m - 1]} ${String(d).padStart(2, '0')}, ${y}`;
};

const getTodayIso = () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
};

const countLetters = (val) => (String(val || '').match(/\p{L}/gu) || []).length;
const countAlphaNum = (val) => (String(val || '').match(/[\p{L}\d]/gu) || []).length;

const SANITIZERS = {
    proprietorName: (val) => val.replace(/[^\p{L}\s.'-]/gu, '').slice(0, 80),
    businessName: (val) => val.replace(/[^\p{L}\d\s&.,'/()-]/gu, '').slice(0, 100),
    origin: (val) => val.replace(/[^\p{L}\d\s,.#/'-]/gu, '').slice(0, 120),
    numberDigit: (val) => val.replace(/\D/g, '').replace(/^0+/, '').slice(0, 5),
    destinationStreet: (val) => val.replace(/[^\p{L}\d\s,.#/'-]/gu, '').slice(0, 100),
};

const Blank = ({ minWidth, value = '' }) => (
    <span
        className="inline-block text-center border-b-2 border-stone-900 align-baseline px-1"
        style={{ minWidth }}
    >
        {value}
    </span>
);

const initialForm = {
    proprietorName: '',
    businessName: '',
    origin: '',
    numberDigit: '',
    destinationMunicipality: '',
    destinationBarangay: '',
    destinationStreet: '',
    shipmentDate: '',
};

const CISGeneratorPage = () => {
    const { user } = useAuthStore();
    const barangayName = user?.barangay_name || 'Your Barangay';

    const [form, setForm] = useState(initialForm);
    const [formErrors, setFormErrors] = useState({});
    const [showResetConfirm, setShowResetConfirm] = useState(false);

    const minDate = useMemo(() => getTodayIso(), []);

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

    const availableBarangays = useMemo(
        () => getBarangays(form.destinationMunicipality),
        [form.destinationMunicipality]
    );

    const numberText = useMemo(() => {
        const digit = Number(form.numberDigit);
        if (!form.numberDigit || Number.isNaN(digit) || digit < 1) return '';
        return numberToWords(digit);
    }, [form.numberDigit]);

    const formattedDestination = useMemo(
        () =>
            buildDestinationString({
                street: form.destinationStreet,
                barangay: form.destinationBarangay,
                municipalityKey: form.destinationMunicipality,
            }),
        [form.destinationStreet, form.destinationBarangay, form.destinationMunicipality]
    );

    const setField = (key) => (e) => {
        const raw = e.target.value;
        const val = SANITIZERS[key] ? SANITIZERS[key](raw) : raw;

        setFormErrors((prev) => {
            if (!prev[key] && !(key === 'destinationMunicipality' && prev.destinationBarangay)) {
                return prev;
            }
            const next = { ...prev, [key]: '' };
            if (key === 'destinationMunicipality') {
                next.destinationBarangay = '';
            }
            return next;
        });

        setForm((prev) => {
            const next = { ...prev, [key]: val };
            if (key === 'destinationMunicipality' && prev.destinationMunicipality !== val) {
                next.destinationBarangay = '';
            }
            return next;
        });
    };

    const hasFormData = Object.values(form).some((v) => String(v || '').trim().length > 0);

    const handleReset = () => {
        if (hasFormData) {
            setShowResetConfirm(true);
            return;
        }
        setForm(initialForm);
        setFormErrors({});
    };

    const confirmReset = () => {
        setForm(initialForm);
        setFormErrors({});
        setShowResetConfirm(false);
    };

    const handlePrint = () => {
        const nextErrors = {};

        const proprietor = form.proprietorName.trim();
        if (!proprietor) {
            nextErrors.proprietorName = 'Farmer / Shipper Name is required.';
        } else if (proprietor.length < 2 || countLetters(proprietor) < 2) {
            nextErrors.proprietorName = 'Enter a valid name using letters (at least 2 letters).';
        }

        const business = form.businessName.trim();
        if (!business) {
            nextErrors.businessName = 'Business / Trucking Name is required.';
        } else if (business.length < 2 || countLetters(business) < 2) {
            nextErrors.businessName = 'Enter a valid business or trucking name (at least 2 letters).';
        }

        const origin = form.origin.trim();
        if (!origin) {
            nextErrors.origin = 'Origin Farm Address is required.';
        } else if (origin.length < 3 || countLetters(origin) < 2) {
            nextErrors.origin = 'Enter a valid farm or origin address (at least 3 characters).';
        }

        const digit = parseInt(form.numberDigit, 10);
        if (!form.numberDigit.trim()) {
            nextErrors.numberDigit = 'Number of Pigs is required.';
        } else if (Number.isNaN(digit) || digit < 1 || digit > 99999) {
            nextErrors.numberDigit = 'Enter a whole number of pigs between 1 and 99,999.';
        }

        if (!form.destinationMunicipality) {
            nextErrors.destinationMunicipality = 'Please select a destination municipality or city.';
        }
        if (!form.destinationBarangay) {
            nextErrors.destinationBarangay = 'Please select a destination barangay.';
        }
        const street = form.destinationStreet.trim();
        if (street && countAlphaNum(street) < 2) {
            nextErrors.destinationStreet = 'Enter a valid landmark/street or leave this field blank.';
        }

        if (!form.shipmentDate) {
            nextErrors.shipmentDate = 'Shipment Date is required.';
        } else if (form.shipmentDate < minDate) {
            nextErrors.shipmentDate = 'Shipment Date cannot be in the past.';
        }

        if (Object.keys(nextErrors).length > 0) {
            setFormErrors(nextErrors);
            toast.error('Please fix the highlighted certificate fields before printing.');
            return;
        }
        setFormErrors({});
        window.print();
    };

    const inputClass = (hasError) =>
        `w-full h-10 px-3 py-2 rounded-lg border text-sm bg-white text-stone-800 placeholder:text-stone-400 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs transition-colors ${
            hasError ? 'border-red-500 bg-red-50/40' : 'border-stone-200'
        }`;

    return (
        <div className="p-4 md:p-8 space-y-6 bg-stone-50/50 min-h-full">
            <style>{PRINT_STYLES}</style>

            {/* Page Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end border-b border-stone-200 pb-6 gap-4">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-500">Barangay {barangayName}</p>
                    <h1 className="text-2xl md:text-3xl font-black text-stone-800 uppercase tracking-tighter mt-1">CIS Generator</h1>
                    <p className="text-sm text-stone-600 font-medium mt-2">Fill the form, then print a ready-to-sign Certificate of Immediate Slaughter for your farmer.</p>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                    <button
                        type="button"
                        onClick={handleReset}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-2 border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest rounded-lg shadow-2xs transition-colors cursor-pointer"
                    >
                        <RotateCcw size={14} /> Reset
                    </button>
                    <button
                        type="button"
                        onClick={handlePrint}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-2 bg-green-700 hover:bg-green-600 text-white px-5 py-2.5 text-[10px] font-black uppercase tracking-widest rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                        <Printer size={14} /> Print
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Form */}
                <section className="bg-white border border-stone-200 rounded-xl shadow-xs p-6 h-fit">
                    <h2 className="text-xs font-black uppercase tracking-widest text-stone-600 border-b border-stone-100 pb-3">Certificate Details</h2>

                    <form className="mt-6 space-y-5" onSubmit={(e) => e.preventDefault()}>
                        {/* Farmer / Shipper Name */}
                        <div className="space-y-1.5">
                            <label htmlFor="cis-proprietorName" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                Farmer / Shipper Name <span className="text-red-600">*</span>
                            </label>
                            <input
                                id="cis-proprietorName"
                                type="text"
                                autoComplete="name"
                                value={form.proprietorName}
                                onChange={setField('proprietorName')}
                                placeholder="e.g. Juan Dela Cruz"
                                aria-invalid={Boolean(formErrors.proprietorName) || undefined}
                                className={inputClass(formErrors.proprietorName)}
                            />
                            {formErrors.proprietorName && (
                                <p role="alert" className="text-[11px] font-semibold text-red-600">
                                    {formErrors.proprietorName}
                                </p>
                            )}
                        </div>

                        {/* Business / Trucking Name */}
                        <div className="space-y-1.5">
                            <label htmlFor="cis-businessName" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                Business / Trucking Name <span className="text-red-600">*</span>
                            </label>
                            <input
                                id="cis-businessName"
                                type="text"
                                value={form.businessName}
                                onChange={setField('businessName')}
                                placeholder="e.g. Dela Cruz Trucking Services"
                                aria-invalid={Boolean(formErrors.businessName) || undefined}
                                className={inputClass(formErrors.businessName)}
                            />
                            {formErrors.businessName && (
                                <p role="alert" className="text-[11px] font-semibold text-red-600">
                                    {formErrors.businessName}
                                </p>
                            )}
                        </div>

                        {/* Origin Farm Address */}
                        <div className="space-y-1.5">
                            <label htmlFor="cis-origin" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                Origin Farm Address <span className="text-red-600">*</span>
                            </label>
                            <input
                                id="cis-origin"
                                type="text"
                                value={form.origin}
                                onChange={setField('origin')}
                                placeholder="e.g. Purok 3, Sitio Maligaya"
                                aria-invalid={Boolean(formErrors.origin) || undefined}
                                className={inputClass(formErrors.origin)}
                            />
                            {formErrors.origin && (
                                <p role="alert" className="text-[11px] font-semibold text-red-600">
                                    {formErrors.origin}
                                </p>
                            )}
                        </div>

                        {/* Number of Pigs (Digit -> Auto Word Form) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label htmlFor="cis-numberDigit" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                    Number of Pigs (Digit) <span className="text-red-600">*</span>
                                </label>
                                <input
                                    id="cis-numberDigit"
                                    type="text"
                                    inputMode="numeric"
                                    value={form.numberDigit}
                                    onChange={setField('numberDigit')}
                                    placeholder="e.g. 10"
                                    aria-invalid={Boolean(formErrors.numberDigit) || undefined}
                                    className={inputClass(formErrors.numberDigit)}
                                />
                                {formErrors.numberDigit && (
                                    <p role="alert" className="text-[11px] font-semibold text-red-600">
                                        {formErrors.numberDigit}
                                    </p>
                                )}
                            </div>

                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <label htmlFor="cis-numberText" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                        Number of Pigs (Word Form)
                                    </label>
                                    <span className="text-[9px] font-bold uppercase tracking-wider text-green-700 bg-green-50 border border-green-200 px-1.5 py-0.5 rounded">
                                        Auto
                                    </span>
                                </div>
                                <input
                                    id="cis-numberText"
                                    type="text"
                                    readOnly
                                    tabIndex={-1}
                                    value={numberText}
                                    placeholder="Auto-generated (e.g. TEN)"
                                    className="w-full h-10 px-3 py-2 rounded-lg border border-stone-200 text-sm bg-stone-50 text-stone-700 font-semibold uppercase placeholder:normal-case placeholder:font-normal placeholder:text-stone-400 cursor-default focus:outline-none"
                                />
                            </div>
                        </div>

                        {/* Destination (Region 4A Selector matching Create Permit) */}
                        <div className="space-y-3.5 pt-2 border-t border-stone-100">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-stone-600">
                                    Destination <span className="text-red-600">*</span>
                                </p>
                                <p className="text-xs text-stone-500 font-medium mt-0.5">
                                    Select the destination municipality, barangay, and optional slaughterhouse or street.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <label htmlFor="cis-destinationMunicipality" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                        City / Municipality <span className="text-red-600">*</span>
                                    </label>
                                    <select
                                        id="cis-destinationMunicipality"
                                        value={form.destinationMunicipality}
                                        onChange={setField('destinationMunicipality')}
                                        aria-invalid={Boolean(formErrors.destinationMunicipality) || undefined}
                                        className={inputClass(formErrors.destinationMunicipality)}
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
                                    {formErrors.destinationMunicipality && (
                                        <p role="alert" className="text-[11px] font-semibold text-red-600">
                                            {formErrors.destinationMunicipality}
                                        </p>
                                    )}
                                </div>

                                <div className="space-y-1.5">
                                    <label htmlFor="cis-destinationBarangay" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                        Barangay <span className="text-red-600">*</span>
                                    </label>
                                    <select
                                        id="cis-destinationBarangay"
                                        disabled={!form.destinationMunicipality}
                                        value={form.destinationBarangay}
                                        onChange={setField('destinationBarangay')}
                                        aria-invalid={Boolean(formErrors.destinationBarangay) || undefined}
                                        className={`${inputClass(formErrors.destinationBarangay)} disabled:bg-stone-100 disabled:text-stone-500 disabled:cursor-not-allowed`}
                                    >
                                        <option value="">
                                            {!form.destinationMunicipality ? '-- Select Municipality First --' : '-- Select Barangay --'}
                                        </option>
                                        {availableBarangays.map((b) => (
                                            <option key={b} value={b}>
                                                {b}
                                            </option>
                                        ))}
                                    </select>
                                    {formErrors.destinationBarangay && (
                                        <p role="alert" className="text-[11px] font-semibold text-red-600">
                                            {formErrors.destinationBarangay}
                                        </p>
                                    )}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label htmlFor="cis-destinationStreet" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                    Specific Slaughterhouse, Farm, or Street <span className="text-stone-400 font-semibold normal-case">(Optional)</span>
                                </label>
                                <div className="relative">
                                    <MapPin className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={15} />
                                    <input
                                        id="cis-destinationStreet"
                                        type="text"
                                        value={form.destinationStreet}
                                        onChange={setField('destinationStreet')}
                                        placeholder="Purok, street, farm name, or slaughterhouse"
                                        aria-invalid={Boolean(formErrors.destinationStreet) || undefined}
                                        className={`${inputClass(formErrors.destinationStreet)} pl-9`}
                                    />
                                </div>
                                {formErrors.destinationStreet && (
                                    <p role="alert" className="text-[11px] font-semibold text-red-600">
                                        {formErrors.destinationStreet}
                                    </p>
                                )}
                            </div>

                            {formattedDestination && (
                                <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg flex items-start gap-2.5">
                                    <Navigation size={14} className="text-green-700 mt-0.5 shrink-0" />
                                    <div className="text-xs min-w-0">
                                        <span className="font-bold text-stone-500 uppercase text-[10px] tracking-wider block">
                                            Formatted Certificate Destination
                                        </span>
                                        <span className="font-bold text-stone-800 uppercase tracking-wide break-words">
                                            {formattedDestination}
                                        </span>
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Shipment Date */}
                        <div className="space-y-1.5 pt-2 border-t border-stone-100">
                            <label htmlFor="cis-shipmentDate" className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                Shipment Date <span className="text-red-600">*</span>
                            </label>
                            <input
                                id="cis-shipmentDate"
                                type="date"
                                min={minDate}
                                value={form.shipmentDate}
                                onChange={setField('shipmentDate')}
                                aria-invalid={Boolean(formErrors.shipmentDate) || undefined}
                                className={inputClass(formErrors.shipmentDate)}
                            />
                            {formErrors.shipmentDate && (
                                <p role="alert" className="text-[11px] font-semibold text-red-600">
                                    {formErrors.shipmentDate}
                                </p>
                            )}
                        </div>
                    </form>
                </section>

                {/* Print Preview */}
                <section className="bg-white border border-stone-200 rounded-xl shadow-xs p-6 h-fit">
                    <h2 className="text-xs font-black uppercase tracking-widest text-stone-600 border-b border-stone-100 pb-3 mb-6">Print Preview</h2>

                    <div id="cis-print-area" className="bg-white border border-stone-200 px-8 py-10 font-serif text-stone-900 leading-relaxed">
                        {/* Letterhead */}
                        <div className="text-center text-base">
                            <p>Republic of the Philippines</p>
                            <p className="font-bold">MUNICIPALITY OF SARIAYA</p>
                            <p>Province of Quezon</p>
                            <div className="mx-auto w-2/3 border-t-2 border-stone-900 mt-4" />
                        </div>

                        {/* Title */}
                        <div className="text-center mt-8">
                            <h3 className="text-2xl font-bold tracking-wide">CERTIFICATE OF IMMEDIATE SLAUGHTER</h3>
                            <h4 className="text-2xl font-bold tracking-wide mt-2">FOR SLAUGHTER ANIMALS</h4>
                            <p className="font-bold mt-5 text-lg">Barangay {barangayName}, Sariaya, Quezon</p>
                        </div>

                        {/* Body */}
                        <div className="mt-12 text-lg text-center leading-loose">
                            <p>
                                This is to certify that <Blank minWidth="6rem" value={numberText} /> (<Blank minWidth="2.5rem" value={form.numberDigit} />) of swine
                            </p>
                            <p>
                                from <Blank minWidth="10rem" value={form.origin} /> shipped on <Blank minWidth="7rem" value={formatShipmentDate(form.shipmentDate)} />
                            </p>
                            <p>
                                to <Blank minWidth="8rem" value={formattedDestination} /> are for immediate slaughter within
                            </p>
                            <p>twenty-four (24) hours.</p>
                        </div>

                        {/* Signature Block */}
                        <div className="mt-14 w-80 space-y-1">
                            <p className="border-b-2 border-stone-900 h-7 text-lg">{form.proprietorName}</p>
                            <p className="pt-1 text-base font-bold tracking-widest">PROPRIETOR / SHIPPER</p>
                            <p className="border-b-2 border-stone-900 h-7 text-lg mt-1">{form.businessName}</p>
                        </div>
                    </div>

                    <p className="mt-4 flex items-start gap-2 text-xs font-medium text-stone-500 leading-relaxed">
                        <FileText size={14} className="shrink-0 mt-0.5" />
                        Use your browser&apos;s print dialog to print this certificate or save it as a PDF.
                    </p>
                </section>
            </div>
            <ConfirmationModal
                isOpen={showResetConfirm}
                onClose={() => setShowResetConfirm(false)}
                onYes={confirmReset}
                title="Reset Certificate Form?"
                message="This will clear all entered Certificate of Immediate Slaughter details. Are you sure?"
                yesText="Yes, Reset Form"
                yesVariant="danger"
                type="warning"
            />
        </div>
    );
};

export default CISGeneratorPage;
