import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertCircle,
  BarChart3,
  Calendar,
  Download,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  Loader2,
  PieChart,
  ShieldCheck,
} from "lucide-react";
import { api } from "../../../lib/api";
import { downloadBlob, formatDateRange, getTodayPHDate } from "../../../lib/utils";
import ReportPreviewModal from "./ReportPreviewModal";

const shiftISODate = (isoDate, deltaDays) => {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
};

const getPresetRange = (preset) => {
  const end = getTodayPHDate();

  if (preset === "today") return { start: end, end };
  if (preset === "7days") {
    return { start: shiftISODate(end, -6), end };
  }
  if (preset === "month") {
    const [y, m] = end.split("-");
    return { start: `${y}-${m}-01`, end };
  }
  if (preset === "30days") {
    return { start: shiftISODate(end, -29), end };
  }
  return { start: end, end };
};

const PRESETS = [
  { id: "today", label: "Today" },
  { id: "7days", label: "Past 7 Days" },
  { id: "month", label: "Month to Date" },
  { id: "30days", label: "Past 30 Days" },
];

/**
 * Agri Reports Page
 * Generates, previews, and exports statistical and operational PDF/CSV reports
 * across all four FarmPass reporting categories for a chosen date range.
 */
const AgriReportsPage = () => {
  const defaultRange = useMemo(() => getPresetRange("month"), []);

  const [startDate, setStartDate] = useState(defaultRange.start);
  const [endDate, setEndDate] = useState(defaultRange.end);
  const [selectedPreset, setSelectedPreset] = useState("month");
  const [selectedReport, setSelectedReport] = useState(null);
  const [loadingKey, setLoadingKey] = useState(null);

  const activePreset = useMemo(() => {
    if (selectedPreset) {
      const range = getPresetRange(selectedPreset);
      if (range.start === startDate && range.end === endDate) {
        return selectedPreset;
      }
    }
    return (
      PRESETS.find((p) => {
        const range = getPresetRange(p.id);
        return range.start === startDate && range.end === endDate;
      })?.id ?? null
    );
  }, [selectedPreset, startDate, endDate]);

  const applyPreset = (preset) => {
    const { start, end } = getPresetRange(preset);
    setSelectedPreset(preset);
    setStartDate(start);
    setEndDate(end);
  };

  const downloadFile = async (url, filename, loadKey) => {
    if (!startDate || !endDate || startDate > endDate) {
      toast.error("Invalid Reporting Period", {
        description: "Select a valid start and end date.",
      });
      return;
    }

    setLoadingKey(loadKey);
    try {
      const { data } = await api.get(url, {
        params: { start_date: startDate, end_date: endDate },
        responseType: "blob",
      });

      downloadBlob(data, filename);
      toast.success("Download Complete", { description: filename });
    } catch {
      toast.error("Download Failed", {
        description: "Unable to generate file. Please try again.",
      });
    } finally {
      setLoadingKey(null);
    }
  };

  const dateTag = startDate === endDate ? startDate : `${startDate}_to_${endDate}`;

  const reports = useMemo(
    () => [
      {
        id: "permit-issuance",
        reportType: "permit_issuance",
        category: "Permit Analytics",
        title: "Permit Issuance Summary",
        description:
          "Statistical report covering approved livestock transport permits, registered livestock volumes, consignees, transit routes, and processing times.",
        icon: FileText,
        iconColor: "text-green-700 bg-green-50 border-green-200",
        hasCsv: true,
        pdfEndpoint: "/report/permit-issuance/pdf/",
        csvEndpoint: "/report/permit-issuance/csv/",
        pdfFilename: `FarmPass_Permit_Issuance_Report_${dateTag}.pdf`,
        csvFilename: `FarmPass_Permit_Issuance_${dateTag}.csv`,
      },
      {
        id: "barangay-distribution",
        reportType: "barangay_distribution",
        category: "Spatial Distribution",
        title: "Barangay Volume Distribution",
        description:
          "Complete barangay rankings, livestock volume distribution by origin, production clusters, inventory comparisons, and concentration analysis.",
        icon: PieChart,
        iconColor: "text-emerald-700 bg-emerald-50 border-emerald-200",
        hasCsv: true,
        pdfEndpoint: "/report/barangay-distribution/pdf/",
        csvEndpoint: "/report/barangay-distribution/csv/",
        pdfFilename: `FarmPass_Barangay_Distribution_Report_${dateTag}.pdf`,
        csvFilename: `FarmPass_Barangay_Distribution_${dateTag}.csv`,
      },
      {
        id: "inspector-logs",
        reportType: "inspector_logs",
        category: "Enforcement Audit",
        title: "Field Inspection Audit",
        description:
          "Operational audit of checkpoint inspections, mobile QR verifications, verification coverage rates, scan timestamps, and transit compliance exceptions.",
        icon: ShieldCheck,
        iconColor: "text-amber-800 bg-amber-50 border-amber-200",
        hasCsv: true,
        pdfEndpoint: "/report/inspector-logs/pdf/",
        csvEndpoint: "/report/inspector-logs/csv/",
        pdfFilename: `FarmPass_Field_Inspection_Audit_${dateTag}.pdf`,
        csvFilename: `FarmPass_Field_Inspection_Logs_${dateTag}.csv`,
      },
      {
        id: "revenue-collection",
        reportType: "revenue_collection",
        category: "Financial & Treasury",
        title: "Revenue & Collection Report",
        description:
          "Financial report detailing regulatory fee collections, payment channels, Xendit settlements, MTO receipt records, and reconciliation exceptions.",
        icon: BarChart3,
        iconColor: "text-stone-700 bg-stone-100 border-stone-200",
        hasCsv: true,
        pdfEndpoint: "/report/revenue-collection/pdf/",
        csvEndpoint: "/report/revenue-collection/csv/",
        pdfFilename: `FarmPass_Revenue_Collection_Report_${dateTag}.pdf`,
        csvFilename: `FarmPass_Revenue_Collection_${dateTag}.csv`,
      },
    ],
    [dateTag]
  );

  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    const targetReportId = searchParams.get("report");
    const paramStart = searchParams.get("startDate");
    const paramEnd = searchParams.get("endDate");
    if (!targetReportId && !paramStart && !paramEnd) return;

    if (paramStart) {
      setStartDate(paramStart);
      setSelectedPreset(null);
    }
    if (paramEnd) {
      setEndDate(paramEnd);
      setSelectedPreset(null);
    }

    if (targetReportId) {
      const matched = reports.find(
        (r) => r.id === targetReportId || r.reportType === targetReportId
      );
      if (matched) {
        setSelectedReport(matched);
      }
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, reports]);

  const isPeriodInvalid = !startDate || !endDate || startDate > endDate;

  return (
    <div className="p-4 md:p-8 space-y-8 bg-stone-50/40 min-h-full">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-green-700 uppercase tracking-wider">
            Sariaya Municipal Agriculture Office
          </span>
          <h1 className="text-2xl md:text-3xl font-black text-stone-800 tracking-tight">
            Statistical &amp; Operational Reports
          </h1>
          <p className="text-sm text-stone-600 max-w-2xl leading-relaxed">
            Select a reporting period to generate interactive previews, statistical PDF publications, and spreadsheet-ready CSV exports from verified FarmPass records.
          </p>
        </div>
      </div>

      {/* Reporting Period Filter Bar */}
      <div className="bg-white border border-stone-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-stone-700">
            <Calendar size={18} className="text-green-700 shrink-0" />
            <span className="text-xs font-bold uppercase tracking-wider text-stone-700">
              Reporting Period
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-stone-500 mr-1 hidden sm:inline">
              Presets:
            </span>
            {PRESETS.map((preset) => {
              const isActive = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => applyPreset(preset.id)}
                  className={`btn-tactile px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                    isActive
                      ? "bg-green-700 text-white border-green-700 shadow-2xs"
                      : "border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-stone-100 items-end">
          <div className="space-y-1">
            <label
              htmlFor="report-start-date"
              className="block text-xs font-semibold text-stone-600"
            >
              Start Date
            </label>
            <input
              id="report-start-date"
              type="date"
              value={startDate}
              max={endDate}
              onChange={(e) => {
                setSelectedPreset(null);
                setStartDate(e.target.value);
              }}
              className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="report-end-date"
              className="block text-xs font-semibold text-stone-600"
            >
              End Date
            </label>
            <input
              id="report-end-date"
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => {
                setSelectedPreset(null);
                setEndDate(e.target.value);
              }}
              className="h-10 w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 focus:border-green-700 focus:outline-none focus:ring-1 focus:ring-green-700/20 shadow-2xs"
            />
          </div>

          <div className="sm:col-span-2 flex items-center sm:justify-end gap-2 h-10 text-xs text-stone-600">
            <span className="text-stone-500">Selected range:</span>
            <span className="font-semibold text-stone-800">
              {formatDateRange(startDate, endDate, " → ")}
            </span>
          </div>
        </div>

        {isPeriodInvalid && (
          <div
            role="alert"
            className="flex items-center gap-2 text-red-600 text-xs font-medium pt-1"
          >
            <AlertCircle size={15} aria-hidden="true" />
            {!startDate || !endDate
              ? "Both start date and end date are required."
              : "Start date cannot be after end date."}
          </div>
        )}
      </div>

      {/* Reports Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {reports.map((report) => {
          const isPdfLoading = loadingKey === `${report.id}-pdf`;
          const isCsvLoading = loadingKey === `${report.id}-csv`;

          return (
            <div
              key={report.id}
              className="bg-white border border-stone-200 rounded-xl shadow-xs overflow-hidden flex flex-col justify-between hover:border-stone-300 transition-colors"
            >
              {/* Card Content */}
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`p-3 rounded-lg border ${report.iconColor} shrink-0`}
                  >
                    <report.icon size={22} />
                  </div>
                  <span className="text-[11px] font-semibold text-stone-600 bg-stone-100 border border-stone-200 px-2 py-0.5 rounded-md">
                    {report.category}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-stone-900 tracking-tight">
                    {report.title}
                  </h2>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    {report.description}
                  </p>
                </div>
              </div>

              {/* Card Actions */}
              <div className="p-4 bg-stone-50/70 border-t border-stone-200 space-y-2.5">
                <button
                  type="button"
                  disabled={isPeriodInvalid}
                  onClick={() => setSelectedReport(report)}
                  className="btn-tactile w-full py-2.5 px-4 bg-green-700 hover:bg-green-600 text-white text-xs font-bold rounded-lg shadow-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <FileBarChart2 size={15} />
                  Generate Report
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    id={`export-csv-${report.id}`}
                    disabled={isCsvLoading || isPeriodInvalid}
                    onClick={() =>
                      downloadFile(
                        report.csvEndpoint,
                        report.csvFilename,
                        `${report.id}-csv`
                      )
                    }
                    className="btn-tactile py-2 px-3 text-xs font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-200 rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
                  >
                    {isCsvLoading ? (
                      <>
                        <Loader2
                          size={13}
                          aria-hidden="true"
                          className="animate-spin text-stone-600"
                        />
                        Exporting CSV...
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet
                          size={13}
                          aria-hidden="true"
                          className="text-green-700"
                        />
                        Export CSV
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    id={`export-pdf-${report.id}`}
                    disabled={isPdfLoading || isPeriodInvalid}
                    onClick={() =>
                      downloadFile(
                        report.pdfEndpoint,
                        report.pdfFilename,
                        `${report.id}-pdf`
                      )
                    }
                    className="btn-tactile py-2 px-3 text-xs font-medium text-stone-700 bg-white hover:bg-stone-100 border border-stone-200 rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
                  >
                    {isPdfLoading ? (
                      <>
                        <Loader2
                          size={13}
                          className="animate-spin text-stone-600"
                        />
                        Generating PDF...
                      </>
                    ) : (
                      <>
                        <Download size={13} className="text-stone-500" />
                        Quick PDF
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Statistical Report Preview & Export Modal */}
      <ReportPreviewModal
        isOpen={!!selectedReport}
        onClose={() => setSelectedReport(null)}
        report={selectedReport}
        startDate={startDate}
        endDate={endDate}
      />
    </div>
  );
};

export default AgriReportsPage;
