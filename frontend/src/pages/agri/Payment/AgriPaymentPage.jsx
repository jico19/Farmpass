import React, { useState } from "react";
import { usePayment, usePaymentStats } from "../../../hooks/usePayment";
import {
  DollarSign,
  CheckCircle2,
  Clock,
  Inbox,
  CreditCard,
  QrCode,
  Loader2,
  Calendar,
  Search,
  Filter,
  RefreshCw,
  Building,
  Eye,
  Receipt,
  X,
} from "lucide-react";
import DataTable from "../../../components/ui/DataTable";
import { KPICard, KPIGrid } from "../../../components/ui/KPICard";
import TransactionDetailModal from "./TransactionDetailModal";

const CLEARED_STATUSES = "SUCCESS,CONFIRMED";
const DIGITAL_METHODS = "ONLINE,qrph,gcash,card,paymaya";

/**
 * AgriPaymentPage
 * Modern Financial Audit & Collections Ledger for the Municipal Agriculture Office.
 * Features real-time server-side filters, search, aggregate statistics, transaction
 * inspection modal, and one-click LGU Memorandum report generator.
 */
const AgriPaymentPage = () => {
  const [limit] = useState(10);
  const [offset, setOffset] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [methodFilter, setMethodFilter] = useState("ALL");

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [selectedTransaction, setSelectedTransaction] = useState(null);

  // Fetch paginated & filtered transactions
  const { data, isLoading, isError, refetch, isFetching } = usePayment(limit, offset, {
    search: searchQuery,
    status: statusFilter,
    method: methodFilter,
    startDate,
    endDate,
  });

  // Fetch comprehensive aggregate statistics across the entire ledger
  const { data: statsData, isLoading: isStatsLoading, isError: isStatsError, refetch: refetchStats } = usePaymentStats();

  const payments = data?.results || [];
  const count = data?.count || 0;

  const handleClearFilters = () => {
    setSearchQuery("");
    setStatusFilter("ALL");
    setMethodFilter("ALL");
    setStartDate("");
    setEndDate("");
    setOffset(0);
  };

  const getMethodBadge = (method) => {
    const m = (method || "").toLowerCase();
    if (m === "online") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/70">
          <CreditCard size={12} className="text-emerald-700" /> Xendit Online
        </span>
      );
    }
    if (m === "qrph") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/70">
          <QrCode size={12} className="text-emerald-700" /> QR Ph
        </span>
      );
    }
    if (m === "gcash") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200/70">
          <CreditCard size={12} className="text-blue-700" /> GCash
        </span>
      );
    }
    if (m === "card") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-purple-50 text-purple-800 border border-purple-200/70">
          <CreditCard size={12} className="text-purple-700" /> Card
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-stone-100 text-stone-700 border border-stone-200">
        <CreditCard size={12} className="text-stone-500" /> {method || "Direct"}
      </span>
    );
  };

  const columns = [
    {
      header: "Transaction Ref / OR #",
      render: (p) => (
        <div className="space-y-1">
          <span className="text-xs font-mono font-semibold text-stone-900 group-hover:text-emerald-800 transition-colors">
            #TRX-{p.id}
          </span>
          <div className="flex items-center gap-1.5">
            {p.or_number ? (
              <span className="text-[10px] font-mono font-medium text-stone-700 bg-stone-100 px-1.5 py-0.5 rounded border border-stone-200">
                OR #{p.or_number}
              </span>
            ) : (
              <span className="text-[10px] font-mono text-stone-400">
                No OR Issued
              </span>
            )}
          </div>
          <p className="text-[10px] text-stone-400 font-mono">
            {p.created_at ? new Date(p.created_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' }) : ""}
          </p>
        </div>
      ),
    },
    {
      header: "Payer (Farmer)",
      render: (p) => (
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-stone-900 uppercase">
            {p.farmer_name || "N/A"}
          </p>
          {p.farmer_phone && (
            <p className="text-[10px] font-mono text-stone-500">
              {p.farmer_phone}
            </p>
          )}
        </div>
      ),
    },
    {
      header: "Associated Permit",
      render: (p) => (
        <div className="space-y-0.5">
          <span className="text-xs font-mono font-medium text-stone-800">
            {p.permit_number || "Permit On File"}
          </span>
          {p.destination && (
            <p className="text-[10px] text-stone-500 truncate max-w-[180px]">
              Dest: <span className="font-semibold text-stone-700">{p.destination}</span>
            </p>
          )}
        </div>
      ),
    },
    {
      header: "Payment Channel",
      align: "center",
      render: (p) => getMethodBadge(p.method),
    },
    {
      header: "Amount",
      align: "right",
      render: (p) => (
        <span className="text-sm font-semibold font-mono text-stone-900">
          ₱{(p.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
        </span>
      ),
    },
    {
      header: "Status",
      align: "center",
      render: (p) => {
        const isCleared =
          p.raw_status === "SUCCESS" ||
          p.raw_status === "CONFIRMED" ||
          p.payment_status?.toLowerCase() === "cleared" ||
          p.payment_status?.toLowerCase() === "success";
        const isFailed =
          p.raw_status === "FAILED" ||
          p.payment_status?.toLowerCase() === "failed";

        if (isCleared) {
          return (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-green-800 bg-green-50/80 px-2.5 py-0.5 rounded-md border border-green-200/80">
              <CheckCircle2 size={12} aria-hidden="true" className="text-green-600" /> Cleared
            </span>
          );
        }
        if (isFailed) {
          return (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-700 bg-red-50 px-2.5 py-0.5 rounded-md border border-red-200">
              <X size={12} aria-hidden="true" className="text-red-600" /> Failed
            </span>
          );
        }
        return (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 bg-amber-50/80 px-2.5 py-0.5 rounded-md border border-amber-200/80">
            <Clock size={12} aria-hidden="true" className="text-amber-600" /> Waiting for Payment
          </span>
        );
      },
    },
    {
      header: "Actions",
      align: "right",
      headerClassName: "pr-6",
      className: "pr-6",
      render: (p) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedTransaction(p);
          }}
          className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-stone-100 hover:bg-stone-200/80 text-stone-700 hover:text-stone-900 border border-stone-200 transition-all"
        >
          <Eye size={13} /> Audit Slip
        </button>
      ),
    },
  ];

  return (
    <div className="p-4 md:p-8 space-y-6 bg-stone-50/40 min-h-full">
      {/* 1. Page Header */}
      <div className="border-b border-stone-200 pb-6 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-widest text-stone-400">
              Financial Management & Audit
            </span>
            <span className="text-[10px] font-semibold uppercase bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded-md border border-emerald-200/70">
              Live Treasury Ledger
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight">
            Collections & Revenue
          </h1>
          <p className="text-sm text-stone-500 font-normal">
            Audit trail, regulatory fee collections, and electronic payment reconciliation for livestock permits.
          </p>
        </div>
      </div>

      {/* 2. KPI Metrics Grid */}
      <KPIGrid cols={4}>
        <KPICard
          title="Total Remitted Collections"
          prefix="₱"
          value={(statsData?.total_collected || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
          icon={DollarSign}
          tone="success"
          loading={isStatsLoading}
          active={statusFilter === 'ALL' && methodFilter === 'ALL'}
          onClick={() => { setStatusFilter("ALL"); setMethodFilter("ALL"); setOffset(0); }}
          subtitle={
            <span className="flex items-center gap-1.5">
              <Building size={12} className="text-stone-400 shrink-0" />
              <span className="truncate">Municipal Regulatory Trust Fund</span>
            </span>
          }
        />

        <KPICard
          title="Cleared Transactions"
          value={(statsData?.total_cleared || 0).toLocaleString()}
          suffix="cleared"
          icon={CheckCircle2}
          tone="success"
          loading={isStatsLoading}
          active={statusFilter === CLEARED_STATUSES && methodFilter === 'ALL'}
          onClick={() => {
            const isClearing = statusFilter === CLEARED_STATUSES && methodFilter === 'ALL';
            setStatusFilter(isClearing ? "ALL" : CLEARED_STATUSES);
            setMethodFilter("ALL");
            setOffset(0);
          }}
          subtitle="100% Electronic Reconciliation"
          subtitleTone="tone"
        />

        <KPICard
          title="Digital Gateways (Xendit)"
          value={(statsData?.digital_count || 0).toLocaleString()}
          suffix="payments"
          icon={CreditCard}
          tone="info"
          loading={isStatsLoading}
          active={methodFilter === DIGITAL_METHODS && statusFilter === CLEARED_STATUSES}
          onClick={() => {
            const isAlreadyActive = methodFilter === DIGITAL_METHODS && statusFilter === CLEARED_STATUSES;
            setStatusFilter(isAlreadyActive ? "ALL" : CLEARED_STATUSES);
            setMethodFilter(isAlreadyActive ? "ALL" : DIGITAL_METHODS);
            setOffset(0);
          }}
          subtitle={
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>Online: {statsData?.methods?.online || 0}</span>
              <span>•</span>
              <span>QR Ph: {statsData?.methods?.qrph || 0}</span>
              <span>•</span>
              <span>GCash: {statsData?.methods?.gcash || 0}</span>
              <span>•</span>
              <span>Card/Maya: {(statsData?.methods?.card || 0) + (statsData?.methods?.paymaya || 0)}</span>
            </div>
          }
        />

        <KPICard
          title="Pending / In Progress"
          value={(statsData?.pending_count || 0).toLocaleString()}
          suffix="records"
          icon={Clock}
          tone="warning"
          loading={isStatsLoading}
          active={statusFilter === 'PENDING'}
          onClick={() => { setStatusFilter(statusFilter === 'PENDING' ? "ALL" : "PENDING"); setMethodFilter("ALL"); setOffset(0); }}
          subtitle="Awaiting Gateway Callback"
        />
      </KPIGrid>

      {(isError || isStatsError) && (
        <div role="alert" className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-bold text-red-700">
            Could not load payment ledger data. Check your network connection and try again.
          </p>
          <button
            type="button"
            onClick={() => { refetch(); refetchStats(); }}
            className="px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors"
          >
            Try Again
          </button>
        </div>
      )}

      {/* 3. Filter & Search Controls */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" size={16} />
            <input
              type="text"
              aria-label="Search payment transactions"
              placeholder="Search by Transaction ID (#TRX-XX), OR Number, Farmer Name, or Permit Number..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setOffset(0);
              }}
              className="w-full h-10 pl-9 pr-4 rounded-lg bg-stone-50 border border-stone-200 text-xs font-medium text-stone-900 placeholder:text-stone-400 focus:outline-none focus:bg-white focus:border-green-700 focus:ring-1 focus:ring-green-700 transition-all"
            />
          </div>

          {/* Status Filter */}
          <div className="w-full lg:w-44">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setOffset(0);
              }}
              className="w-full h-10 px-3 rounded-lg bg-stone-50 border border-stone-200 text-xs font-semibold uppercase tracking-wider text-stone-800 focus:outline-none focus:bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all"
            >
              <option value="ALL">All Statuses</option>
              <option value={CLEARED_STATUSES}>All Cleared</option>
              <option value="SUCCESS">Cleared (Success)</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>

          {/* Payment Method Filter */}
          <div className="w-full lg:w-48">
            <select
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setOffset(0);
              }}
              className="w-full h-10 px-3 rounded-lg bg-stone-50 border border-stone-200 text-xs font-semibold uppercase tracking-wider text-stone-800 focus:outline-none focus:bg-white focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition-all"
            >
              <option value="ALL">All Gateways</option>
              <option value={DIGITAL_METHODS}>All Digital Gateways</option>
              <option value="ONLINE">Xendit Online</option>
              <option value="qrph">QR Ph (Local Cash Merchant)</option>
              <option value="gcash">GCash E-Wallet</option>
              <option value="card">Credit / Debit Card</option>
              <option value="paymaya">PayMaya</option>
            </select>
          </div>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={() => { refetch(); refetchStats(); }}
            disabled={isFetching}
            className="btn-tactile h-10 px-4 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 hover:text-stone-900 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
            title="Refresh Ledger"
          >
            <RefreshCw size={14} className={isFetching ? "animate-spin text-emerald-700" : ""} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>

        {/* Date Filter Row & Active Filter Clearer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-stone-100 text-xs">
          <div className="flex items-center gap-2 text-stone-500">
            <Calendar size={14} className="text-stone-400" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Filter by Date Range:
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setOffset(0);
              }}
              className="h-8 rounded-lg border border-stone-200 px-2.5 text-xs font-mono bg-stone-50 text-stone-800 focus:outline-none focus:bg-white focus:border-emerald-600 transition-all"
            />
            <span className="text-stone-400 font-bold">→</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setOffset(0);
              }}
              className="h-8 rounded-lg border border-stone-200 px-2.5 text-xs font-mono bg-stone-50 text-stone-800 focus:outline-none focus:bg-white focus:border-emerald-600 transition-all"
            />
          </div>

          {(searchQuery || statusFilter !== "ALL" || methodFilter !== "ALL" || startDate || endDate) && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-900 hover:underline transition-colors"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* 4. Main Ledger Table */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-stone-200 bg-stone-50/60 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt size={16} className="text-stone-500" />
            <span className="text-xs font-bold uppercase tracking-wider text-stone-800">
              Transaction Ledger
            </span>
            <span className="text-[11px] font-mono font-medium bg-stone-200/70 text-stone-700 px-2 py-0.5 rounded-md">
              {count} records
            </span>
          </div>
          {isFetching && (
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-stone-400 uppercase tracking-widest">
              <Loader2 size={12} className="animate-spin text-emerald-700" />
              Updating...
            </div>
          )}
        </div>

        <DataTable
          columns={columns}
          data={payments}
          isLoading={isLoading}
          loadingMessage="Syncing Financial Ledger..."
          onRowClick={(p) => setSelectedTransaction(p)}
          className="border-t border-b-0 border-x-0"
          emptyState={{
            icon: Inbox,
            title: "No transaction records match your filters",
            description: "Try clearing search parameters or adjusting date bounds."
          }}
          pagination={count > limit ? {
            count,
            limit,
            offset,
            onPageChange: setOffset
          } : null}
        />
      </div>

      {/* Transaction Details Modal */}
      <TransactionDetailModal
        isOpen={!!selectedTransaction}
        onClose={() => setSelectedTransaction(null)}
        transaction={selectedTransaction}
      />
    </div>
  );
};

export default AgriPaymentPage;
