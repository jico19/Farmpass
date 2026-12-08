import { useState, useEffect, useCallback } from "react";
import Skeleton from "react-loading-skeleton";
import { toast } from "sonner";
import {
  Building2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../../lib/api";
import { downloadBlob, formatDateRange } from "../../../lib/utils";
import { withAnimatedDialog } from "../../../lib/withAnimatedDialog";
import StatisticalReportPreview from "./StatisticalReportPreview";

/**
 * ReportPreviewModal
 * Interactive statistical report preview & export modal.
 * Displays live KPIs, Recharts charts, complete tables, and methodology,
 * with optional narrative review before exporting to PDF or CSV.
 */
const ReportPreviewModal = ({ isOpen, onClose, report, startDate, endDate }) => {
  const [activeView, setActiveView] = useState("preview"); // 'preview' | 'edit'
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [reportData, setReportData] = useState(null);
  const [initialSnapshot, setInitialSnapshot] = useState(null);

  const isDirty = Boolean(
    reportData && initialSnapshot && JSON.stringify(reportData) !== initialSnapshot
  );

  const fetchReport = useCallback(async () => {
    if (!report) return;
    setLoading(true);
    try {
      const { data } = await api.get("/report/draft/", {
        params: {
          report_type: report.reportType,
          start_date: startDate,
          end_date: endDate,
        },
      });
      setReportData(data);
      setInitialSnapshot(JSON.stringify(data));
    } catch (err) {
      setReportData(null);
      setInitialSnapshot(null);
      toast.error("Failed to generate report", {
        description: err.response?.data?.error || "Please try again later.",
      });
    } finally {
      setLoading(false);
    }
  }, [report, startDate, endDate]);

  useEffect(() => {
    if (isOpen) {
      setActiveView("preview");
      fetchReport();
    }
  }, [isOpen, fetchReport]);

  if (!isOpen) return null;

  const busy = exportingPdf || exportingCsv;

  const handleExportPdf = async () => {
    if (!reportData) return;
    setExportingPdf(true);
    try {
      const payload = {
        ...reportData,
        findings: (reportData.findings || []).filter((f) => f && f.trim()),
        recommendations: (reportData.recommendations || []).filter((r) => r && r.trim()),
      };
      const response = await api.post("/report/export-formal-pdf/", payload, {
        responseType: "blob",
      });
      downloadBlob(response.data, report.pdfFilename);
      setInitialSnapshot(JSON.stringify(reportData));
      toast.success("PDF Report Exported", { description: report.pdfFilename });
    } catch {
      toast.error("PDF Export Failed", {
        description: "Unable to compile the PDF report. Please try again.",
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCsv = async () => {
    if (!report?.csvEndpoint) return;
    setExportingCsv(true);
    try {
      const { data } = await api.get(report.csvEndpoint, {
        params: { start_date: startDate, end_date: endDate },
        responseType: "blob",
      });
      downloadBlob(data, report.csvFilename);
      toast.success("CSV Data Exported", { description: report.csvFilename });
    } catch {
      toast.error("CSV Export Failed", {
        description: "Unable to export CSV data. Please try again.",
      });
    } finally {
      setExportingCsv(false);
    }
  };

  const updateListField = (field, index, value) => {
    setReportData((prev) => {
      const next = [...(prev[field] || [])];
      next[index] = value;
      return { ...prev, [field]: next };
    });
  };

  const addListItem = (field) => {
    setReportData((prev) => ({
      ...prev,
      [field]: [...(prev[field] || []), ""],
    }));
  };

  const removeListItem = (field, index) => {
    setReportData((prev) => ({
      ...prev,
      [field]: (prev[field] || []).filter((_, i) => i !== index),
    }));
  };

  return (
    <div
      aria-busy={busy}
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 md:p-6 bg-stone-900/50 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="bg-white border border-stone-200 rounded-xl w-full max-w-6xl max-h-[94vh] flex flex-col shadow-xl overflow-hidden">
        {/* Modal Header */}
        <div className="bg-stone-50 border-b border-stone-200 px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
              <span className="flex items-center gap-1 font-semibold text-green-700 uppercase tracking-wider">
                <Building2 size={13} aria-hidden="true" /> Sariaya MAO
              </span>
              <span className="text-stone-300">•</span>
              <span>Period: {formatDateRange(startDate, endDate, " → ")}</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-stone-900 tracking-tight truncate">
              {report?.title || "Statistical Report"}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {/* Preview / Edit Notes Toggle */}
            <div className="flex items-center bg-stone-100 p-0.5 rounded-lg border border-stone-200">
              <button
                type="button"
                onClick={() => setActiveView("preview")}
                className={`btn-tactile px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors ${
                  activeView === "preview"
                    ? "bg-white text-stone-900 shadow-2xs font-bold"
                    : "text-stone-600 hover:text-stone-900"
                }`}
              >
                <Eye size={13} aria-hidden="true" /> Report Preview
              </button>
              <button
                type="button"
                disabled={loading || !reportData}
                onClick={() => setActiveView("edit")}
                className={`btn-tactile px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                  activeView === "edit"
                    ? "bg-white text-stone-900 shadow-2xs font-bold"
                    : "text-stone-600 hover:text-stone-900"
                }`}
              >
                <Edit3 size={13} aria-hidden="true" /> Review Notes
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Close report preview"
              className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-200/60 transition-colors disabled:opacity-40"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto bg-stone-100/70 p-4 sm:p-6">
          {loading ? (
            <div className="max-w-4xl mx-auto bg-white border border-stone-200 rounded-xl p-6 sm:p-8 space-y-6">
              <Skeleton width="45%" height={26} />
              <Skeleton count={2} />
              <div className="grid grid-cols-3 gap-3">
                <Skeleton height={72} />
                <Skeleton height={72} />
                <Skeleton height={72} />
              </div>
              <Skeleton height={200} />
              <Skeleton count={6} />
            </div>
          ) : !reportData ? (
            <div className="max-w-md mx-auto my-12 p-6 text-center bg-red-50 border border-red-200 rounded-xl space-y-3">
              <p className="text-sm font-semibold text-red-700">
                Unable to load report data for the selected period.
              </p>
              <button
                type="button"
                onClick={fetchReport}
                className="btn-tactile px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg"
              >
                Retry
              </button>
            </div>
          ) : activeView === "preview" ? (
            <StatisticalReportPreview reportData={reportData} />
          ) : (
            <div className="max-w-3xl mx-auto bg-white border border-stone-200 rounded-xl p-6 space-y-6">
              <div className="space-y-1 border-b border-stone-200 pb-3">
                <h3 className="text-sm font-bold text-stone-900">
                  Review Narrative &amp; Analytical Notes
                </h3>
                <p className="text-xs text-stone-500">
                  KPIs, charts, and data tables are strictly locked to database records. You may refine the Executive Summary, Findings, or Recommendations below before exporting PDF.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-exec-summary"
                  className="block text-xs font-bold text-stone-700"
                >
                  Executive Summary
                </label>
                <textarea
                  id="edit-exec-summary"
                  rows={4}
                  value={reportData.executive_summary || ""}
                  onChange={(e) =>
                    setReportData((prev) => ({
                      ...prev,
                      executive_summary: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-stone-200 px-3 py-2 text-xs text-stone-800 leading-relaxed focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20"
                />
              </div>

              {/* Findings */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-700">
                    Findings &amp; Operational Insights
                  </span>
                  <button
                    type="button"
                    onClick={() => addListItem("findings")}
                    className="btn-tactile text-xs font-semibold text-green-700 hover:text-green-800 flex items-center gap-1"
                  >
                    <Plus size={13} /> Add Finding
                  </button>
                </div>
                {(reportData.findings || []).map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <textarea
                      rows={2}
                      value={item}
                      onChange={(e) => updateListField("findings", idx, e.target.value)}
                      className="flex-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs text-stone-800 focus:border-green-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => removeListItem("findings", idx)}
                      aria-label="Remove finding"
                      className="p-2 text-stone-400 hover:text-red-600 rounded-lg"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Recommendations */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-700">
                    Recommendations (optional — only include when supported by findings)
                  </span>
                  <button
                    type="button"
                    onClick={() => addListItem("recommendations")}
                    className="btn-tactile text-xs font-semibold text-green-700 hover:text-green-800 flex items-center gap-1"
                  >
                    <Plus size={13} /> Add Recommendation
                  </button>
                </div>
                {(reportData.recommendations || []).length === 0 && (
                  <p className="text-xs text-stone-500 italic">
                    No recommendations triggered by current dataset thresholds.
                  </p>
                )}
                {(reportData.recommendations || []).map((item, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <textarea
                      rows={2}
                      value={item}
                      onChange={(e) =>
                        updateListField("recommendations", idx, e.target.value)
                      }
                      className="flex-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs text-stone-800 focus:border-green-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => removeListItem("recommendations", idx)}
                      aria-label="Remove recommendation"
                      className="p-2 text-stone-400 hover:text-red-600 rounded-lg"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="bg-stone-50 border-t border-stone-200 px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={fetchReport}
            disabled={loading || busy || !isDirty}
            className="btn-tactile text-xs font-semibold text-stone-600 hover:text-stone-900 flex items-center gap-1.5 transition-colors disabled:opacity-40"
          >
            <RotateCcw size={13} aria-hidden="true" /> Reset to System Data
          </button>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="btn-tactile px-4 py-2 border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium rounded-lg transition-colors"
            >
              Close
            </button>

            {report?.csvEndpoint && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={loading || busy}
                className="btn-tactile px-4 py-2 border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-40"
              >
                {exportingCsv ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Exporting CSV...
                  </>
                ) : (
                  <>
                    <FileSpreadsheet size={13} className="text-green-700" /> Export CSV
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={loading || busy || !reportData}
              className="btn-tactile px-5 py-2 bg-green-700 hover:bg-green-600 text-white text-xs font-bold rounded-lg shadow-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-40"
            >
              {exportingPdf ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Compiling PDF...
                </>
              ) : (
                <>
                  <Download size={14} /> Export PDF Report
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default withAnimatedDialog(ReportPreviewModal);
