import { AlertTriangle, FileText, Pencil, Camera } from "lucide-react";

/**
 * Glanceable pre-submission mismatch alert shown on Step 3 (Review)
 * when uploaded documents conflict with entered application details.
 */
const DocumentMismatchAlert = ({ rejection, onEditStep }) => {
    if (!rejection) return null;

    const issues = Array.isArray(rejection.issues) ? rejection.issues : [];

    return (
        <div
            role="alert"
            className="bg-red-50/80 border border-red-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
            <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-white border border-red-200 text-red-600 shrink-0">
                    <AlertTriangle size={18} aria-hidden="true" />
                </div>
                <div className="space-y-1 min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-red-700">
                        Not Submitted — Review Needed
                    </p>
                    <h3 className="text-sm sm:text-base font-black text-red-950 tracking-tight leading-snug">
                        Details do not match your uploaded documents
                    </h3>
                    <p className="text-xs text-red-900/90 leading-relaxed font-medium">
                        {rejection.detail ||
                            "Some details in your form do not match your uploaded documents. Please review the items below and try again."}
                    </p>
                </div>
            </div>

            {issues.length > 0 && (
                <div className="space-y-2">
                    {issues.map((issue, idx) => (
                        <div
                            key={`${issue.document_type}-${issue.origin_index ?? "common"}-${idx}`}
                            className="bg-white border border-red-200/80 rounded-lg p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                            <div className="flex items-center gap-2 min-w-0">
                                <FileText size={14} className="text-red-600 shrink-0" aria-hidden="true" />
                                <span className="text-xs font-bold text-stone-900 break-words">
                                    {issue.document_label || issue.document_type}
                                </span>
                            </div>

                            {Array.isArray(issue.fields) && issue.fields.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500 mr-0.5">
                                        Check:
                                    </span>
                                    {issue.fields.map((field) => (
                                        <span
                                            key={field}
                                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-red-800 text-[11px] font-bold"
                                        >
                                            {field}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {onEditStep && (
                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                        type="button"
                        onClick={() => onEditStep(1)}
                        className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-white hover:bg-stone-50 border border-stone-300 text-stone-800 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors btn-tactile"
                    >
                        <Pencil size={14} aria-hidden="true" />
                        Edit Travel Details
                    </button>
                    <button
                        type="button"
                        onClick={() => onEditStep(2)}
                        className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors btn-tactile"
                    >
                        <Camera size={14} aria-hidden="true" />
                        Replace Document Photos
                    </button>
                </div>
            )}
        </div>
    );
};

export default DocumentMismatchAlert;
