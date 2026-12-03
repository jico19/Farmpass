import React, { useMemo, useState } from 'react';
import Skeleton from 'react-loading-skeleton';
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox } from 'lucide-react';
import { useContentLoading } from './loadingContext';
import Pagination from './Pagination';

const ALIGN_CLASSES = {
    center: 'text-center',
    right: 'text-right',
    left: 'text-left',
};

const shouldIgnoreRowInteraction = (event) => {
    const interactive = event.target.closest(
        'button, a, input, select, textarea, label, [data-row-ignore="true"]'
    );
    return Boolean(interactive && interactive !== event.currentTarget);
};

const EmptyStateBlock = ({ icon: EmptyIcon, title, description, action, compact = false }) => (
    <div
        className={`flex flex-col items-center justify-center text-center px-4 bg-stone-50/30 ${
            compact ? 'py-12' : 'py-16 sm:py-20'
        }`}
    >
        <div className="p-3 rounded-full bg-stone-100 text-stone-400 mb-3">
            <EmptyIcon size={compact ? 24 : 28} strokeWidth={1.75} />
        </div>
        <p className="text-xs font-bold uppercase tracking-wider text-stone-700">{title}</p>
        {description && (
            <p className="text-xs font-medium text-stone-500 mt-1 max-w-sm leading-relaxed">
                {description}
            </p>
        )}
        {action && <div className="mt-4">{action}</div>}
    </div>
);

/**
 * Universal DataTable Component
 * Standardized table with responsive mobile card fallback, keyboard-accessible
 * row interactions, optional column sorting, loading skeletons, and pagination.
 */
const DataTable = ({
    columns = [],
    data = [],
    keyField = 'id',
    isLoading: loading = false,
    loadingMessage = 'Loading records...',
    emptyState = {},
    onRowClick,
    rowClassName = '',
    minWidth = '800px',
    className = '',
    pagination = null,
    mobileRenderer = null,
    responsive = true,
    dense = false,
    striped = false,
    sortState = null,
    onSort = null,
}) => {
    const inheritedLoading = useContentLoading();
    const isLoading = loading || inheritedLoading;
    const [internalSort, setInternalSort] = useState({ key: null, direction: 'asc' });

    const activeSort = sortState ?? internalSort;

    const {
        icon: EmptyIcon = Inbox,
        title: emptyTitle = 'No records found',
        description: emptyDescription = '',
        action: emptyAction = null,
    } = emptyState;

    const getRowKey = (row, index) => {
        if (typeof keyField === 'function') {
            return keyField(row, index);
        }
        return row[keyField] ?? index;
    };

    const getColKey = (col, idx) => col.key || col.accessor || idx;

    const handleSortClick = (col, idx) => {
        const colKey = getColKey(col, idx);
        const nextDirection =
            activeSort.key === colKey && activeSort.direction === 'asc' ? 'desc' : 'asc';

        if (onSort) {
            onSort(colKey, nextDirection);
        } else {
            setInternalSort({ key: colKey, direction: nextDirection });
        }
    };

    const sortedData = useMemo(() => {
        if (onSort || !activeSort.key) return data;
        const targetCol = columns.find((col, idx) => getColKey(col, idx) === activeSort.key);
        if (!targetCol) return data;

        const dir = activeSort.direction === 'desc' ? -1 : 1;
        return [...data].sort((a, b) => {
            const valA = targetCol.sortValue
                ? targetCol.sortValue(a)
                : targetCol.accessor
                  ? a[targetCol.accessor]
                  : '';
            const valB = targetCol.sortValue
                ? targetCol.sortValue(b)
                : targetCol.accessor
                  ? b[targetCol.accessor]
                  : '';

            if (valA == null && valB == null) return 0;
            if (valA == null) return 1;
            if (valB == null) return -1;

            if (typeof valA === 'number' && typeof valB === 'number') {
                return (valA - valB) * dir;
            }
            return String(valA).localeCompare(String(valB), undefined, { numeric: true }) * dir;
        });
    }, [data, columns, activeSort, onSort]);

    const showMobileView = Boolean(mobileRenderer) || responsive;
    const cellPadding = dense ? 'px-3.5 py-2.5' : 'px-4 sm:px-5 py-3.5';
    const headPadding = dense ? 'px-3.5 py-2.5' : 'px-4 sm:px-5 py-3.5';

    const renderDefaultMobileCards = (rows) => (
        <div className="divide-y divide-stone-100">
            {rows.map((row, rowIndex) => {
                const extraRowClass =
                    typeof rowClassName === 'function' ? rowClassName(row, rowIndex) : rowClassName;
                const clickable = Boolean(onRowClick);

                return (
                    <div
                        key={getRowKey(row, rowIndex)}
                        onClick={
                            clickable
                                ? (e) => {
                                      if (!shouldIgnoreRowInteraction(e)) onRowClick(row, rowIndex);
                                  }
                                : undefined
                        }
                        onKeyDown={
                            clickable
                                ? (e) => {
                                      if (
                                          (e.key === 'Enter' || e.key === ' ') &&
                                          !shouldIgnoreRowInteraction(e)
                                      ) {
                                          e.preventDefault();
                                          onRowClick(row, rowIndex);
                                      }
                                  }
                                : undefined
                        }
                        role={clickable ? 'button' : undefined}
                        tabIndex={clickable ? 0 : undefined}
                        className={`p-4 space-y-2.5 bg-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-green-700 ${
                            clickable ? 'cursor-pointer active:bg-stone-50' : ''
                        } ${extraRowClass || ''}`}
                    >
                        {columns.map((col, colIndex) => {
                            if (col.hideOnMobile) return null;
                            const value = col.accessor ? row[col.accessor] : undefined;
                            const content = col.render ? col.render(row, rowIndex) : (value ?? '—');
                            const label = col.mobileLabel ?? col.header;

                            if (!label || col.mobileFullWidth) {
                                return (
                                    <div key={getColKey(col, colIndex)} className="pt-1">
                                        {label && (
                                            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-600 mb-1">
                                                {label}
                                            </p>
                                        )}
                                        <div className="text-xs text-stone-800">{content}</div>
                                    </div>
                                );
                            }

                            return (
                                <div
                                    key={getColKey(col, colIndex)}
                                    className="flex items-start justify-between gap-3 text-xs"
                                >
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600 shrink-0 pt-0.5">
                                        {label}
                                    </span>
                                    <div className="text-right text-stone-800 min-w-0">
                                        {content}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                );
            })}
        </div>
    );

    return (
        <div
            aria-busy={isLoading}
            className={`border border-stone-200 bg-white rounded-xl overflow-hidden shadow-xs ${className}`}
        >
            {isLoading && (
                <span role="status" className="sr-only">
                    {loadingMessage}
                </span>
            )}

            {/* Mobile Card View (< sm) */}
            {showMobileView && (
                <div className="block sm:hidden">
                    {isLoading ? (
                        <div aria-hidden="true" className="p-4 space-y-3">
                            {[1, 2, 3].map((item) => (
                                <div
                                    key={item}
                                    className="p-4 border border-stone-200 rounded-xl space-y-2.5"
                                >
                                    <Skeleton width="35%" height={14} />
                                    <Skeleton width="75%" height={12} />
                                    <Skeleton width="50%" height={12} />
                                </div>
                            ))}
                        </div>
                    ) : sortedData.length === 0 ? (
                        <EmptyStateBlock
                            icon={EmptyIcon}
                            title={emptyTitle}
                            description={emptyDescription}
                            action={emptyAction}
                            compact
                        />
                    ) : mobileRenderer ? (
                        mobileRenderer(sortedData)
                    ) : (
                        renderDefaultMobileCards(sortedData)
                    )}
                </div>
            )}

            {/* Desktop / Tablet Table View */}
            <div className={`overflow-x-auto w-full ${showMobileView ? 'hidden sm:block' : ''}`}>
                <table
                    className="w-full text-left border-collapse"
                    style={{ minWidth }}
                    aria-busy={isLoading}
                >
                    {isLoading && <caption className="sr-only">{loadingMessage}</caption>}
                    <thead className="bg-stone-50/80 border-b border-stone-200 text-[10px] font-bold uppercase tracking-wider text-stone-500">
                        <tr>
                            {columns.map((col, idx) => {
                                const colKey = getColKey(col, idx);
                                const isSorted = activeSort.key === colKey;
                                const alignClass = ALIGN_CLASSES[col.align] || ALIGN_CLASSES.left;
                                const isSortable = Boolean(col.sortable || col.sortValue);

                                return (
                                    <th
                                        key={colKey}
                                        scope="col"
                                        style={col.width ? { width: col.width } : undefined}
                                        aria-sort={
                                            isSortable
                                                ? isSorted
                                                    ? activeSort.direction === 'asc'
                                                        ? 'ascending'
                                                        : 'descending'
                                                    : 'none'
                                                : undefined
                                        }
                                        className={`${headPadding} font-bold whitespace-nowrap ${alignClass} ${
                                            col.headerClassName || ''
                                        }`}
                                    >
                                        {isSortable ? (
                                            <button
                                                type="button"
                                                onClick={() => handleSortClick(col, idx)}
                                                className={`inline-flex items-center gap-1.5 hover:text-stone-900 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700 rounded ${
                                                    col.align === 'right' ? 'flex-row-reverse' : ''
                                                }`}
                                            >
                                                <span>{col.header}</span>
                                                {isSorted ? (
                                                    activeSort.direction === 'asc' ? (
                                                        <ArrowUp size={12} className="text-green-700" />
                                                    ) : (
                                                        <ArrowDown size={12} className="text-green-700" />
                                                    )
                                                ) : (
                                                    <ArrowUpDown size={12} className="text-stone-400" />
                                                )}
                                            </button>
                                        ) : (
                                            col.header
                                        )}
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-xs text-stone-800">
                        {isLoading ? (
                            <>
                                {[1, 2, 3, 4].map((item) => (
                                    <tr key={item} aria-hidden="true">
                                        {columns.map((col, colIdx) => (
                                            <td key={colIdx} className={cellPadding}>
                                                <Skeleton
                                                    height={15}
                                                    width={`${Math.max(40, (colIdx * 17 + 55) % 85)}%`}
                                                />
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </>
                        ) : sortedData.length === 0 ? (
                            <tr>
                                <td colSpan={columns.length} className="p-0">
                                    <EmptyStateBlock
                                        icon={EmptyIcon}
                                        title={emptyTitle}
                                        description={emptyDescription}
                                        action={emptyAction}
                                    />
                                </td>
                            </tr>
                        ) : (
                            sortedData.map((row, rowIndex) => {
                                const extraRowClass =
                                    typeof rowClassName === 'function'
                                        ? rowClassName(row, rowIndex)
                                        : rowClassName;
                                const clickable = Boolean(onRowClick);

                                return (
                                    <tr
                                        key={getRowKey(row, rowIndex)}
                                        onClick={
                                            clickable
                                                ? (e) => {
                                                      if (!shouldIgnoreRowInteraction(e)) {
                                                          onRowClick(row, rowIndex);
                                                      }
                                                  }
                                                : undefined
                                        }
                                        onKeyDown={
                                            clickable
                                                ? (e) => {
                                                      if (
                                                          (e.key === 'Enter' || e.key === ' ') &&
                                                          !shouldIgnoreRowInteraction(e)
                                                      ) {
                                                          e.preventDefault();
                                                          onRowClick(row, rowIndex);
                                                      }
                                                  }
                                                : undefined
                                        }
                                        tabIndex={clickable ? 0 : undefined}
                                        className={`transition-colors duration-100 ease-out focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-green-700 ${
                                            striped ? 'even:bg-stone-50/40' : ''
                                        } ${
                                            clickable
                                                ? 'cursor-pointer hover:bg-stone-50/90'
                                                : 'hover:bg-stone-50/60'
                                        } ${extraRowClass || ''}`}
                                    >
                                        {columns.map((col, colIndex) => {
                                            const value = col.accessor
                                                ? row[col.accessor]
                                                : undefined;
                                            const alignClass =
                                                ALIGN_CLASSES[col.align] || ALIGN_CLASSES.left;
                                            return (
                                                <td
                                                    key={getColKey(col, colIndex)}
                                                    className={`${cellPadding} ${alignClass} ${
                                                        col.className || ''
                                                    }`}
                                                >
                                                    {col.render
                                                        ? col.render(row, rowIndex)
                                                        : (value ?? '—')}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            {/* Integrated Pagination Footer */}
            {pagination && pagination.count > 0 && (
                <Pagination
                    count={pagination.count}
                    limit={pagination.limit}
                    offset={pagination.offset}
                    onPageChange={pagination.onPageChange}
                />
            )}
        </div>
    );
};

export default DataTable;
