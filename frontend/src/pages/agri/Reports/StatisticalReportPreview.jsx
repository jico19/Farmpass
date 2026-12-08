import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { Building2, Calendar, FileSpreadsheet, Info } from "lucide-react";

const ReportChartCard = ({ chart, index }) => {
  const data = chart?.data || [];
  const isHorizontal = chart?.type === "horizontal_bar";

  return (
    <div className="border border-stone-200 rounded-lg bg-white p-4 space-y-2.5">
      <div>
        <h4 className="text-xs font-bold text-stone-900">
          Figure {index + 1}: {chart.title}
        </h4>
        {chart.subtitle && (
          <p className="text-[11px] text-stone-500 mt-0.5">{chart.subtitle}</p>
        )}
      </div>

      {data.length === 0 ? (
        <div className="py-8 px-4 text-center bg-stone-50 border border-dashed border-stone-200 rounded-md text-xs text-stone-500 italic">
          {chart.empty_message || "No data available for the selected reporting period."}
        </div>
      ) : isHorizontal ? (
        <div style={{ height: Math.max(180, Math.min(340, data.length * 32 + 48)) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              layout="vertical"
              margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" horizontal={false} />
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: "#57534e" }}
                axisLine={{ stroke: "#d6d3d1" }}
                tickLine={false}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={135}
                tick={{ fontSize: 10, fill: "#292524" }}
                axisLine={{ stroke: "#d6d3d1" }}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  fontSize: "11px",
                  borderRadius: "8px",
                  border: "1px solid #d6d3d1",
                }}
              />
              <Bar
                dataKey="value"
                name={chart.series_label || "Value"}
                fill="#15803d"
                radius={[0, 4, 4, 0]}
                maxBarSize={20}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 6, right: 16, left: 0, bottom: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: "#57534e" }}
                axisLine={{ stroke: "#d6d3d1" }}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fontSize: 10, fill: "#57534e" }}
                axisLine={{ stroke: "#d6d3d1" }}
                tickLine={false}
                width={48}
              />
              <Tooltip
                contentStyle={{
                  fontSize: "11px",
                  borderRadius: "8px",
                  border: "1px solid #d6d3d1",
                }}
              />
              <Bar
                dataKey="value"
                name={chart.series_label || "Value"}
                fill="#15803d"
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

const alignClass = (align) => {
  if (align === "right") return "text-right";
  if (align === "center") return "text-center";
  return "text-left";
};

const ReportDataTable = ({ table, index }) => {
  const columns = table?.columns || [];
  const rows = table?.rows || [];
  const totalsRow = table?.totals_row;

  return (
    <div className="space-y-1.5">
      <div>
        <h4 className="text-xs font-bold text-stone-900">
          Table {index + 1}: {table.title}
        </h4>
        {table.subtitle && (
          <p className="text-[11px] text-stone-500">{table.subtitle}</p>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="py-5 px-4 text-center bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-500 italic">
          {table.empty_message || "No records recorded in this reporting period."}
        </div>
      ) : (
        <div className="overflow-x-auto border border-stone-200 rounded-lg">
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-stone-800 text-white">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-2.5 py-2 font-semibold whitespace-nowrap ${alignClass(col.align)}`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className={rIdx % 2 === 1 ? "bg-stone-50/70" : "bg-white"}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-2.5 py-1.5 text-stone-800 ${alignClass(col.align)} ${
                        col.align === "right" ? "font-mono tabular-nums" : ""
                      }`}
                    >
                      {row[col.key] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {totalsRow && (
              <tfoot>
                <tr className="bg-stone-100 border-t-2 border-stone-400 font-bold text-stone-900">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-2.5 py-2 ${alignClass(col.align)} ${
                        col.align === "right" ? "font-mono tabular-nums" : ""
                      }`}
                    >
                      {totalsRow[col.key] ?? ""}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {table.footnote && (
        <p className="text-[10px] text-stone-500 italic">{table.footnote}</p>
      )}
    </div>
  );
};

/**
 * StatisticalReportPreview
 * Renders the live statistical/operational report document with KPIs, Recharts
 * visualizations, complete data tables, analysis, findings, recommendations,
 * and data sources/methodology. Strictly omits memorandum headers and signatories.
 */
const StatisticalReportPreview = ({ reportData }) => {
  if (!reportData) return null;

  const {
    report_code,
    report_title,
    subtitle,
    period,
    metadata,
    executive_summary,
    kpis = [],
    charts = [],
    tables = [],
    analysis = [],
    findings = [],
    recommendations = [],
    methodology,
  } = reportData;

  const activeSectionKeys = [
    executive_summary && "executive_summary",
    kpis.length > 0 && "kpis",
    charts.length > 0 && "charts",
    tables.length > 0 && "tables",
    analysis.length > 0 && "analysis",
    findings.length > 0 && "findings",
    recommendations.length > 0 && "recommendations",
    methodology && "methodology",
  ].filter(Boolean);
  const sectionNumber = Object.fromEntries(
    activeSectionKeys.map((key, idx) => [key, idx + 1])
  );

  return (
    <article className="w-full max-w-4xl mx-auto bg-white border border-stone-200 rounded-xl shadow-sm p-6 sm:p-8 space-y-7 text-stone-800">
      {/* 1. Institutional Masthead & Report Title */}
      <header className="space-y-4 border-b-2 border-green-700 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
          <div className="flex items-center gap-1.5 font-semibold text-green-800 uppercase tracking-wider">
            <Building2 size={14} aria-hidden="true" />
            <span>{metadata?.institution || "Office of the Municipal Agriculturist"}</span>
          </div>
          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-green-50 text-green-800 border border-green-200">
            {report_code || "FP-STAT"}
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-[11px] text-stone-500">
            {metadata?.municipality || "Municipality of Sariaya, Province of Quezon"} • FarmPass Statistical &amp; Operational Publication
          </p>
          <h2 className="text-xl sm:text-2xl font-black text-stone-900 tracking-tight">
            {report_title}
          </h2>
          {subtitle && (
            <p className="text-xs sm:text-sm text-stone-600">{subtitle}</p>
          )}
        </div>

        {/* 2. Reporting Period & Generation Metadata Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-stone-50 border border-stone-200 rounded-lg p-3 text-xs">
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
              Reporting Period
            </span>
            <span className="font-semibold text-stone-900 flex items-center gap-1 mt-0.5">
              <Calendar size={12} className="text-green-700 shrink-0" aria-hidden="true" />
              {period?.label || reportData.period_str}
              {period?.days ? ` (${period.days}d)` : ""}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
              Generated On
            </span>
            <span className="font-medium text-stone-800 block mt-0.5">
              {metadata?.generated_at || "—"}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
              Prepared By / Scope
            </span>
            <span className="font-medium text-stone-800 block mt-0.5">
              {metadata?.generated_by || "FarmPass System"}
            </span>
          </div>
          {metadata?.data_scope && (
            <div className="sm:col-span-3 pt-2 border-t border-stone-200 text-[11px] text-stone-600 flex items-center gap-1.5">
              <FileSpreadsheet size={12} className="text-stone-400 shrink-0" aria-hidden="true" />
              <span>
                <strong className="text-stone-700">Dataset Scope:</strong> {metadata.data_scope}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* 3. Executive Summary */}
      {executive_summary && (
        <section className="space-y-2">
          <h3 className="text-sm font-bold text-green-800 uppercase tracking-wide">
            {sectionNumber.executive_summary}. Executive Summary
          </h3>
          <p className="text-xs sm:text-[13px] text-stone-700 leading-relaxed whitespace-pre-line">
            {executive_summary}
          </p>
        </section>
      )}

      {/* 4. Key Performance Indicators */}
      {kpis.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-green-800 uppercase tracking-wide">
            {sectionNumber.kpis}. Key Performance Indicators
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {kpis.map((kpi, idx) => (
              <div
                key={idx}
                className="bg-stone-50 border border-stone-200 rounded-lg p-3.5 space-y-1"
              >
                <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
                  {kpi.label}
                </span>
                <span className="block text-lg font-black text-stone-900 font-mono tabular-nums tracking-tight">
                  {kpi.value}
                </span>
                {kpi.sublabel && (
                  <span className="block text-[11px] text-stone-500 leading-snug">
                    {kpi.sublabel}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Statistical Visualizations */}
      {charts.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-green-800 uppercase tracking-wide">
            {sectionNumber.charts}. Statistical Visualizations
          </h3>
          <div className="grid grid-cols-1 gap-4">
            {charts.map((chart, idx) => (
              <ReportChartCard key={chart.id || idx} chart={chart} index={idx} />
            ))}
          </div>
        </section>
      )}

      {/* 6. Detailed Data Tables */}
      {tables.length > 0 && (
        <section className="space-y-5">
          <h3 className="text-sm font-bold text-green-800 uppercase tracking-wide">
            {sectionNumber.tables}. Detailed Data Breakdowns
          </h3>
          {tables.map((table, idx) => (
            <ReportDataTable key={table.id || idx} table={table} index={idx} />
          ))}
        </section>
      )}

      {/* 7. Trends & Statistical Analysis */}
      {analysis.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-green-800 uppercase tracking-wide">
            {sectionNumber.analysis}. Trends &amp; Statistical Analysis
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {analysis.map((item, idx) => (
              <div
                key={idx}
                className="bg-stone-50/70 border border-stone-200 rounded-lg p-3.5 space-y-1"
              >
                {item.title && (
                  <h4 className="text-xs font-bold text-stone-900">{item.title}</h4>
                )}
                <p className="text-xs text-stone-700 leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 8. Findings & Operational Insights */}
      {findings.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-bold text-green-800 uppercase tracking-wide">
            {sectionNumber.findings}. Findings &amp; Operational Insights
          </h3>
          <ul className="list-disc list-outside pl-5 space-y-1.5 text-xs text-stone-700 leading-relaxed">
            {findings.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>
      )}

      {/* 9. Recommendations (only when supported by actual data) */}
      {recommendations.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-bold text-green-800 uppercase tracking-wide">
            {sectionNumber.recommendations}. Recommendations
          </h3>
          <ol className="list-decimal list-outside pl-5 space-y-1.5 text-xs text-stone-700 leading-relaxed">
            {recommendations.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ol>
        </section>
      )}

      {/* 10. Data Sources & Methodology */}
      {methodology && (
        <section className="pt-4 border-t border-stone-200 space-y-3">
          <h3 className="text-sm font-bold text-stone-700 uppercase tracking-wide flex items-center gap-1.5">
            <Info size={14} className="text-green-700" aria-hidden="true" />
            {sectionNumber.methodology}. Data Sources &amp; Methodology
          </h3>
          <div className="space-y-3 text-[11px] text-stone-600 bg-stone-50 border border-stone-200 rounded-lg p-4">
            {methodology.data_sources?.length > 0 && (
              <div className="space-y-1">
                <h4 className="font-bold text-stone-800">Data Sources</h4>
                <ul className="list-disc pl-4 space-y-0.5">
                  {methodology.data_sources.map((src, i) => (
                    <li key={i}>{src}</li>
                  ))}
                </ul>
              </div>
            )}
            {methodology.definitions?.length > 0 && (
              <div className="space-y-1">
                <h4 className="font-bold text-stone-800">Metric Definitions</h4>
                <ul className="list-disc pl-4 space-y-0.5">
                  {methodology.definitions.map((def, i) => (
                    <li key={i}>{def}</li>
                  ))}
                </ul>
              </div>
            )}
            {methodology.limitations?.length > 0 && (
              <div className="space-y-1">
                <h4 className="font-bold text-stone-800">Scope &amp; Data Limitations</h4>
                <ul className="list-disc pl-4 space-y-0.5">
                  {methodology.limitations.map((lim, i) => (
                    <li key={i}>{lim}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}
    </article>
  );
};

export default StatisticalReportPreview;
