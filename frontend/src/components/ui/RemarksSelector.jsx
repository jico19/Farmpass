import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { composeRemarks, getSelectedTone, parseRemarks } from "../../constants/remarksPresets";

/**
 * Reusable multi-select preset remarks picker with an opt-in "Others" text box.
 * Users select pre-written responses and only type free text when "Others" is checked.
 */
const RemarksSelector = ({
    groups = [],
    initialValue = "",
    onChange,
    disabled = false,
    error = "",
    idPrefix = "remarks",
    otherLabel = "Others (Specify)",
    otherPlaceholder = "Specify custom remark...",
    compact = false,
}) => {
    const [state, setState] = useState(() => parseRemarks(initialValue, groups));
    const { selected, includeOther, otherText } = state;

    const emitChange = (nextState) => {
        const composed = composeRemarks(
            nextState.selected,
            nextState.includeOther,
            nextState.otherText
        );
        const hasEmptyOther = nextState.includeOther && !nextState.otherText.trim();
        const selectedTone = getSelectedTone(nextState.selected, groups);
        onChange?.(composed, {
            ...nextState,
            hasEmptyOther,
            selectedTone,
        });
    };

    const toggleOption = (value, groupTone) => {
        if (disabled) return;
        let nextSelected;
        if (selected.includes(value)) {
            nextSelected = selected.filter((item) => item !== value);
        } else {
            const sameToneValues = new Set(
                groups
                    .filter((g) => g.tone === groupTone)
                    .flatMap((g) => g.options.map((o) => o.value))
            );
            nextSelected = [...selected.filter((item) => sameToneValues.has(item)), value];
        }
        const nextState = { ...state, selected: nextSelected };
        setState(nextState);
        emitChange(nextState);
    };

    const toggleOther = () => {
        if (disabled) return;
        const nextIncludeOther = !includeOther;
        const nextState = {
            ...state,
            includeOther: nextIncludeOther,
            otherText: nextIncludeOther ? otherText : "",
        };
        setState(nextState);
        emitChange(nextState);
    };

    const handleOtherTextChange = (e) => {
        const nextState = { ...state, otherText: e.target.value };
        setState(nextState);
        emitChange(nextState);
    };

    const composedPreview = composeRemarks(selected, includeOther, otherText);
    const selectedCount = selected.length + (includeOther && otherText.trim() ? 1 : 0);
    const selectedTone = getSelectedTone(selected, groups);

    return (
        <div className={compact ? "space-y-3" : "space-y-4"}>
            {groups.map((group) => {
                const isPositive = group.tone === "positive";
                const isInactiveTone = Boolean(selectedTone && group.tone && group.tone !== selectedTone);
                return (
                    <div
                        key={group.id}
                        className={`space-y-2 transition-opacity ${isInactiveTone ? "opacity-60 hover:opacity-100" : ""}`}
                    >
                        <p
                            className={`text-[10px] font-black uppercase tracking-widest ${
                                isPositive ? "text-green-800" : "text-stone-500"
                            }`}
                        >
                            {group.title}
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {group.options.map((opt, idx) => {
                                const isChecked = selected.includes(opt.value);
                                const activeClasses = isPositive
                                    ? "bg-green-50 border-green-700 text-green-900"
                                    : "bg-stone-900 border-stone-900 text-white";
                                const idleClasses =
                                    "bg-white border-stone-200 text-stone-700 hover:border-stone-400 hover:bg-stone-50";

                                return (
                                    <button
                                        key={`${group.id}-${idx}`}
                                        type="button"
                                        role="checkbox"
                                        aria-checked={isChecked}
                                        disabled={disabled}
                                        onClick={() => toggleOption(opt.value, group.tone)}
                                        className={`inline-flex items-center gap-2 text-left border rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-green-700/30 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                                            compact
                                                ? "px-3 py-2 text-xs font-semibold"
                                                : "px-3.5 py-2.5 text-xs font-semibold"
                                        } ${isChecked ? activeClasses : idleClasses}`}
                                    >
                                        <span
                                            className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                                                isChecked
                                                    ? isPositive
                                                        ? "bg-green-700 border-green-700 text-white"
                                                        : "bg-white border-white text-stone-900"
                                                    : "border-stone-300 bg-white"
                                            }`}
                                        >
                                            {isChecked && <Check size={11} strokeWidth={3} aria-hidden="true" />}
                                        </span>
                                        <span>{opt.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                );
            })}

            {/* Others Option */}
            <div className="space-y-2.5 pt-1">
                <button
                    type="button"
                    role="checkbox"
                    aria-checked={includeOther}
                    disabled={disabled}
                    onClick={toggleOther}
                    className={`inline-flex items-center gap-2 border rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-green-700/30 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        compact
                            ? "px-3 py-2 text-xs font-semibold"
                            : "px-3.5 py-2.5 text-xs font-semibold"
                    } ${
                        includeOther
                            ? "bg-stone-900 border-stone-900 text-white"
                            : "bg-white border-dashed border-stone-300 text-stone-700 hover:border-stone-500 hover:bg-stone-50"
                    }`}
                >
                    <span
                        className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 transition-colors ${
                            includeOther
                                ? "bg-white border-white text-stone-900"
                                : "border-stone-300 bg-white text-stone-500"
                        }`}
                    >
                        {includeOther ? (
                            <Check size={11} strokeWidth={3} aria-hidden="true" />
                        ) : (
                            <Plus size={11} strokeWidth={2.5} aria-hidden="true" />
                        )}
                    </span>
                    <span>{otherLabel}</span>
                </button>

                {includeOther && (
                    <div className="space-y-1.5">
                        <label
                            htmlFor={`${idPrefix}-other`}
                            className="block text-[10px] font-black uppercase tracking-widest text-stone-600"
                        >
                            Custom Remark
                        </label>
                        <textarea
                            id={`${idPrefix}-other`}
                            rows={compact ? 2 : 3}
                            value={otherText}
                            onChange={handleOtherTextChange}
                            disabled={disabled}
                            placeholder={otherPlaceholder}
                            className="w-full p-3 bg-white border border-stone-300 rounded-lg focus:ring-1 focus:ring-green-700/20 focus:border-green-700 outline-none transition-colors text-xs sm:text-sm font-medium text-stone-800 placeholder:text-stone-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        />
                    </div>
                )}
            </div>

            {/* Selected Remarks Summary */}
            {composedPreview && (
                <div className="p-3 bg-stone-50 border border-stone-200 rounded-lg space-y-1">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                            Selected Remarks ({selectedCount})
                        </span>
                        {selectedTone && (
                            <span className={`text-[10px] font-bold ${selectedTone === "positive" ? "text-green-700" : "text-amber-700"}`}>
                                {selectedTone === "positive"
                                    ? "Approval note — picking an issue switches mode"
                                    : "Issue reason — picking an approval note switches mode"}
                            </span>
                        )}
                    </div>
                    <p className="text-xs font-medium text-stone-800 leading-relaxed">
                        {composedPreview}
                    </p>
                </div>
            )}

            {error && (
                <p role="alert" className="text-[10px] font-bold text-red-600 uppercase tracking-widest">
                    {error}
                </p>
            )}
        </div>
    );
};

export default RemarksSelector;
