import React from 'react';
import { Calendar, Loader2, RotateCcw, Search } from 'lucide-react';

/**
 * Standardized Search & Filter Toolbar
 * Modeled on the Audit Trail toolbar and FarmPass Design System v2.1 tokens.
 * Compose only the subcomponents needed per page:
 * - SearchFilterBar.Row
 * - SearchFilterBar.Search
 * - SearchFilterBar.Controls
 * - SearchFilterBar.Select
 * - SearchFilterBar.Reset
 * - SearchFilterBar.Meta
 * - SearchFilterBar.Pills
 * - SearchFilterBar.DateRange
 */
const SearchFilterBar = ({ children, className = '' }) => (
    <div
        className={`bg-white border border-stone-200 p-4 sm:p-5 space-y-4 rounded-xl shadow-xs ${className}`}
    >
        {children}
    </div>
);

const Row = ({ children, className = '' }) => (
    <div
        className={`flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between ${className}`}
    >
        {children}
    </div>
);

const SearchInput = ({
    value = '',
    onChange,
    onClear,
    placeholder = 'Search...',
    ariaLabel = 'Search',
    isLoading = false,
    className = '',
}) => {
    const hasValue = Boolean(value);
    const handleClear = () => {
        if (onClear) {
            onClear();
        } else {
            onChange?.('');
        }
    };

    const rightPadding =
        hasValue && isLoading
            ? 'pr-20'
            : hasValue
              ? 'pr-16'
              : isLoading
                ? 'pr-10'
                : 'pr-4';

    return (
        <div className={`relative flex-1 min-w-0 ${className}`}>
            <Search
                size={16}
                aria-hidden="true"
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
            />
            <input
                type="text"
                aria-label={ariaLabel}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange?.(e.target.value)}
                className={`w-full h-10 pl-10 ${rightPadding} bg-stone-50 border border-stone-200 text-xs font-medium text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-green-700 focus:ring-1 focus:ring-green-700/20 focus:bg-white transition-colors rounded-lg shadow-2xs`}
            />
            {(isLoading || hasValue) && (
                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                    {isLoading && (
                        <Loader2
                            size={14}
                            aria-hidden="true"
                            className="animate-spin text-stone-400 shrink-0"
                        />
                    )}
                    {hasValue && (
                        <button
                            type="button"
                            onClick={handleClear}
                            aria-label="Clear search"
                            className="text-stone-600 hover:text-stone-900 text-xs font-bold cursor-pointer transition-colors"
                        >
                            Clear
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

const Controls = ({ children, className = '' }) => (
    <div className={`flex flex-wrap items-center gap-2 shrink-0 ${className}`}>
        {children}
    </div>
);

const SelectControl = ({
    value,
    onChange,
    options = [],
    icon: Icon = null,
    ariaLabel,
    className = '',
    selectClassName = '',
    children,
}) => (
    <div
        className={`flex items-center gap-1.5 h-10 px-3 bg-stone-50 border border-stone-200 text-stone-600 rounded-lg shadow-2xs focus-within:bg-white focus-within:border-green-700 focus-within:ring-1 focus-within:ring-green-700/20 transition-colors ${className}`}
    >
        {Icon && <Icon size={14} aria-hidden="true" className="text-stone-500 shrink-0" />}
        <select
            aria-label={ariaLabel}
            value={value}
            onChange={(e) => onChange?.(e.target.value)}
            className={`bg-transparent text-xs font-bold text-stone-800 focus:outline-none cursor-pointer w-full ${selectClassName}`}
        >
            {children ??
                options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                        {opt.label}
                    </option>
                ))}
        </select>
    </div>
);

const ResetButton = ({ onClick, label = 'Reset', className = '' }) => (
    <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center justify-center gap-1.5 h-10 px-3 bg-red-50 border border-red-200 text-red-800 hover:bg-red-100 text-[10px] font-black uppercase tracking-wider transition-colors rounded-lg shadow-2xs cursor-pointer shrink-0 ${className}`}
    >
        <RotateCcw size={12} aria-hidden="true" />
        <span>{label}</span>
    </button>
);

const Meta = ({ children, className = '' }) => (
    <div className={`text-xs font-medium text-stone-500 shrink-0 ${className}`}>
        {children}
    </div>
);

const Pills = ({ items = [], value, onChange, ariaLabel = 'Filter options', className = '' }) => (
    <div
        role="group"
        aria-label={ariaLabel}
        className={`flex items-center gap-1.5 overflow-x-auto pt-3 border-t border-stone-100 pb-0.5 ${className}`}
    >
        {items.map((item) => {
            const isActive = value === item.id;
            return (
                <button
                    key={item.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onChange?.(item.id)}
                    className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-wider transition-colors shrink-0 rounded-md shadow-2xs border cursor-pointer ${
                        isActive
                            ? 'bg-stone-900 text-white border-stone-900'
                            : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100 hover:text-stone-900'
                    }`}
                >
                    {item.label}
                    {item.count !== undefined && (
                        <span className={`ml-1.5 ${isActive ? 'text-stone-300' : 'text-stone-400'}`}>
                            {item.count}
                        </span>
                    )}
                </button>
            );
        })}
    </div>
);

const DateRange = ({
    startDate = '',
    endDate = '',
    onStartChange,
    onEndChange,
    label = 'Date Range',
    startId,
    endId,
    rightSlot = null,
    className = '',
}) => (
    <div
        className={`flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-stone-100 text-xs ${className}`}
    >
        <div className="flex flex-wrap items-center gap-2 text-stone-500">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-stone-500">
                <Calendar size={14} aria-hidden="true" className="text-stone-400" />
                {label}
            </span>
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center h-9 bg-stone-50 border border-stone-200 rounded-lg overflow-hidden shadow-2xs focus-within:bg-white focus-within:border-green-700 focus-within:ring-1 focus-within:ring-green-700/20 transition-colors">
                    <label
                        htmlFor={startId}
                        className="px-2.5 h-full flex items-center bg-stone-100/80 border-r border-stone-200 text-[10px] font-black uppercase tracking-wider text-stone-500 shrink-0"
                    >
                        From
                    </label>
                    <input
                        id={startId}
                        type="date"
                        aria-label="Filter from date"
                        value={startDate}
                        onChange={(e) => onStartChange?.(e.target.value)}
                        className="h-full px-2.5 bg-transparent text-xs font-mono font-medium text-stone-800 focus:outline-none"
                    />
                </div>
                <span aria-hidden="true" className="text-stone-400 font-bold hidden sm:inline">
                    →
                </span>
                <div className="flex items-center h-9 bg-stone-50 border border-stone-200 rounded-lg overflow-hidden shadow-2xs focus-within:bg-white focus-within:border-green-700 focus-within:ring-1 focus-within:ring-green-700/20 transition-colors">
                    <label
                        htmlFor={endId}
                        className="px-2.5 h-full flex items-center bg-stone-100/80 border-r border-stone-200 text-[10px] font-black uppercase tracking-wider text-stone-500 shrink-0"
                    >
                        To
                    </label>
                    <input
                        id={endId}
                        type="date"
                        aria-label="Filter to date"
                        value={endDate}
                        onChange={(e) => onEndChange?.(e.target.value)}
                        className="h-full px-2.5 bg-transparent text-xs font-mono font-medium text-stone-800 focus:outline-none"
                    />
                </div>
            </div>
        </div>
        {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
    </div>
);

SearchFilterBar.Row = Row;
SearchFilterBar.Search = SearchInput;
SearchFilterBar.Controls = Controls;
SearchFilterBar.Select = SelectControl;
SearchFilterBar.Reset = ResetButton;
SearchFilterBar.Meta = Meta;
SearchFilterBar.Pills = Pills;
SearchFilterBar.DateRange = DateRange;

export default SearchFilterBar;
