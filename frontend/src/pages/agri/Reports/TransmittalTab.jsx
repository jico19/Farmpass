import { Building2, Stethoscope, Scale } from "lucide-react";

const RECIPIENT_PRESETS = [
  {
    id: "mayor",
    label: "Municipal Mayor (Hon. Marcelo P. Gayeta)",
    value: "HON. MARCELO P. GAYETA, Municipal Mayor",
    icon: Building2,
  },
  {
    id: "opv",
    label: "Provincial Veterinarian (OPV Quezon)",
    value: "DR. FLOMIELLA A. CADA, Provincial Veterinarian (OPV - Quezon)",
    icon: Stethoscope,
  },
  {
    id: "sb",
    label: "Sangguniang Bayan (Committee on Agriculture)",
    value: "COMMITTEE ON AGRICULTURE, Sangguniang Bayan of Sariaya",
    icon: Scale,
  },
];

/**
 * Tab 1: Header & Recipient
 * Formatted for standard Philippine Local Government Unit Memorandum header.
 */
const TransmittalTab = ({ transmittal, onChange, onRecipientPreset }) => {
  return (
    <div className="space-y-5">
      {/* Recipient Presets */}
      <div className="space-y-2">
        <div className="space-y-0.5">
          <label className="block text-xs font-semibold text-stone-700">
            Quick Recipient Presets
          </label>
          <p className="text-[11px] text-stone-500">
            Select a recipient to auto-fill MEMORANDUM FOR, or edit the fields below directly.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {RECIPIENT_PRESETS.map((preset) => {
            const Icon = preset.icon;
            const isActive = transmittal.memo_for === preset.value;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onRecipientPreset(preset.id)}
                className={`btn-tactile text-xs font-medium px-3 py-1.5 border rounded-lg shadow-2xs transition-colors flex items-center gap-1.5 ${
                  isActive
                    ? "bg-green-700 text-white border-green-700"
                    : "bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200"
                }`}
              >
                <Icon size={13} className={isActive ? "text-white" : "text-stone-500"} />
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Transmittal Header Fields */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <label htmlFor="memo-for" className="block text-xs font-semibold text-stone-700">
            MEMORANDUM FOR:
          </label>
          <input
            id="memo-for"
            type="text"
            value={transmittal.memo_for || ""}
            onChange={(e) => onChange("memo_for", e.target.value)}
            className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="memo-through" className="block text-xs font-semibold text-stone-700">
            THROUGH:
          </label>
          <input
            id="memo-through"
            type="text"
            value={transmittal.memo_through || ""}
            onChange={(e) => onChange("memo_through", e.target.value)}
            className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="memo-from" className="block text-xs font-semibold text-stone-700">
            FROM:
          </label>
          <input
            id="memo-from"
            type="text"
            value={transmittal.memo_from || ""}
            onChange={(e) => onChange("memo_from", e.target.value)}
            className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="memo-date" className="block text-xs font-semibold text-stone-700">
            DATE OF ISSUANCE:
          </label>
          <input
            id="memo-date"
            type="text"
            value={transmittal.date || ""}
            onChange={(e) => onChange("date", e.target.value)}
            className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
          />
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="memo-subject" className="block text-xs font-semibold text-stone-700">
          SUBJECT:
        </label>
        <input
          id="memo-subject"
          type="text"
          value={transmittal.subject || ""}
          onChange={(e) => onChange("subject", e.target.value)}
          className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="memo-legal-bases" className="block text-xs font-semibold text-stone-700">
          LEGAL BASES & REGULATORY REFERENCES:
        </label>
        <textarea
          id="memo-legal-bases"
          rows={3}
          value={transmittal.legal_bases || ""}
          onChange={(e) => onChange("legal_bases", e.target.value)}
          className="w-full rounded-lg border border-stone-200 bg-white p-3 text-xs leading-relaxed text-stone-800 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
        />
      </div>
    </div>
  );
};

export default TransmittalTab;