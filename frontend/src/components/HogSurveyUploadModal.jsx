import React, { useRef, useState } from 'react';
import { withAnimatedDialog } from '../lib/withAnimatedDialog';
import { Upload, X, CheckCircle2, AlertCircle, FileText, Loader2, Download } from 'lucide-react';
import { usePreviewHogSurvey, useUploadHogSurvey } from '../hooks/useMaps';
import { downloadBlob } from '../lib/utils';
import { toast } from 'sonner';

const PREVIEW_COLUMNS = [
    ['barangay', 'Barangay'],
    ['survey_date', 'Survey date'],
    ['farmer_name', 'Farmer'],
    ['contact_number', 'Contact'],
    ['inahin', 'Inahin'],
    ['barako', 'Barako'],
    ['fattener', 'Fattener'],
    ['grower', 'Grower'],
    ['starter', 'Starter'],
    ['bulaw', 'Bulaw'],
    ['total_pigs', 'Total pigs'],
];

const headClass = 'whitespace-nowrap px-3 py-2 text-[10px] font-black uppercase tracking-widest text-stone-600';
const cellClass = 'whitespace-nowrap px-3 py-2 text-xs font-medium tabular-nums text-stone-800';

/** Modal for checking and uploading hog survey CSV files. */
const HogSurveyUploadModal = ({ isOpen, onClose }) => {
    const [file, setFile] = useState(null);
    const [preview, setPreview] = useState(null);
    const requestRef = useRef(0);
    const inputRef = useRef(null);
    const { mutate: upload, isPending, isSuccess, isError, error, data, reset } = useUploadHogSurvey();
    const {
        mutate: checkFile,
        isPending: isChecking,
        isError: checkFailed,
        error: checkError,
        reset: resetCheck,
    } = usePreviewHogSurvey();

    if (!isOpen) return null;

    const runPreview = (selectedFile) => {
        const request = ++requestRef.current;
        setPreview(null);
        resetCheck();
        checkFile(selectedFile, {
            onSuccess: (report) => {
                if (request === requestRef.current) setPreview(report);
            },
        });
    };

    const processSelectedFile = (selectedFile) => {
        if (!selectedFile) return;
        if (!selectedFile.name.toLowerCase().endsWith('.csv')) {
            toast.error('Please select a valid CSV file.');
            return;
        }
        setFile(selectedFile);
        reset();
        runPreview(selectedFile);
    };

    const handleFileChange = (event) => {
        const selectedFile = event.target.files?.[0];
        // Always reset input value so re-selecting a fixed CSV with the same filename triggers onChange
        event.target.value = '';
        processSelectedFile(selectedFile);
    };

    const handleDrop = (event) => {
        event.preventDefault();
        if (isPending) return;
        const droppedFile = event.dataTransfer?.files?.[0];
        processSelectedFile(droppedFile);
    };

    const handleUpload = () => {
        if (file && preview?.valid) upload(file);
    };

    const handleClose = () => {
        if (isPending) return;
        requestRef.current += 1;
        setFile(null);
        setPreview(null);
        if (inputRef.current) inputRef.current.value = '';
        reset();
        resetCheck();
        onClose();
    };

    const handleDownloadTemplate = () => {
        const headers = "barangay,survey_date,farmer_name,contact_number,inahin,barako,fattener,grower,starter,bulaw,total_pigs\n";
        const today = new Date();
        const mmddyyyy = `${String(today.getMonth() + 1).padStart(2, '0')}/${String(today.getDate()).padStart(2, '0')}/${today.getFullYear()}`;
        const sampleRow = `Balubal,${mmddyyyy},Juan Dela Cruz,09123456789,10,2,25,15,30,8,90\n`;
        const blob = new Blob([headers + sampleRow], { type: 'text/csv' });
        downloadBlob(blob, 'sariaya_hog_survey_template.csv');
    };

    const errorDetails = error?.response?.data?.errors || [];
    const mainErrorMessage = error?.response?.data?.error || error?.response?.data?.message || 'Something went wrong. Please check your CSV format.';
    const checkMessage = checkError?.response?.data?.error || checkError?.message || 'The file could not be checked. Try again.';
    const canUpload = Boolean(file && preview?.valid && !isChecking && !isPending);

    return (
        <div
            aria-busy={isPending}
            onClick={(e) => { if (e.target === e.currentTarget && !isPending) handleClose(); }}
            className="fixed inset-0 z-[2000] flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-3 sm:p-4"
        >
            <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-xl">
                <div className="flex shrink-0 items-center justify-between border-b border-stone-200 bg-stone-50/50 px-4 py-4 sm:px-6">
                    <div className="flex items-center gap-3">
                        <Upload size={18} className="text-green-700" aria-hidden="true" />
                        <h3 className="text-sm font-black uppercase tracking-widest text-stone-800">
                            Upload Hog Survey
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        disabled={isPending}
                        aria-label="Close upload dialog"
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-2 focus-visible:outline-green-700 disabled:opacity-40"
                    >
                        <X size={20} aria-hidden="true" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
                    {!isSuccess ? (
                        <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs font-medium text-stone-600">
                                    Select a CSV file containing hog survey records. Dates like 11/30/2026, November 30, 2026, and 2026-11-30 all work.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleDownloadTemplate}
                                    className="inline-flex min-h-11 items-center gap-1 text-[10px] font-black uppercase tracking-widest text-green-700 hover:underline focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    <Download size={11} aria-hidden="true" /> Template
                                </button>
                            </div>

                            <div className="relative">
                                <input
                                    ref={inputRef}
                                    type="file"
                                    accept=".csv"
                                    onChange={handleFileChange}
                                    className="peer sr-only"
                                    id="csv-upload"
                                    disabled={isPending}
                                    aria-label="Choose hog survey CSV file"
                                />
                                <label
                                    htmlFor="csv-upload"
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={handleDrop}
                                    className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-green-700 sm:p-8 ${
                                        file ? 'border-green-500 bg-green-50' : 'border-stone-200 bg-stone-50 hover:border-stone-300'
                                    } ${isPending ? 'opacity-50 cursor-not-allowed' : ''}`}
                                >
                                    {file ? (
                                        <>
                                            <FileText size={32} className="mb-2 text-green-600" aria-hidden="true" />
                                            <span className="text-xs font-black uppercase tracking-wider text-stone-800 break-all">
                                                {file.name}
                                            </span>
                                        </>
                                    ) : (
                                        <>
                                            <Upload size={32} className="mb-2 text-stone-300" aria-hidden="true" />
                                            <span className="text-[10px] font-black uppercase tracking-widest text-stone-500">
                                                Click to select file
                                            </span>
                                        </>
                                    )}
                                </label>
                            </div>

                            {file && (
                                <section aria-label="CSV file preview" className="space-y-3">
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                        <h4 className="text-sm font-black tracking-tight text-stone-800">Check your file</h4>
                                        {preview?.sample_rows?.length > 0 && (
                                            <p className="text-xs font-medium tabular-nums text-stone-600">
                                                Showing {preview.sample_rows.length} of {preview.record_count + preview.error_count} rows
                                                {preview.error_count > 0 && `, ${preview.error_count} need fixing`}
                                            </p>
                                        )}
                                    </div>

                                    {isChecking ? (
                                        <p role="status" className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 p-4 text-xs font-medium text-stone-600">
                                            <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none text-green-700" />
                                            Checking {file.name}...
                                        </p>
                                    ) : checkFailed ? (
                                        <div role="alert" className="flex items-start gap-3 rounded-lg border border-red-100 bg-red-50 p-4">
                                            <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
                                            <div className="space-y-2">
                                                <p className="text-[10px] font-black uppercase tracking-widest text-red-700">
                                                    Could not check the file
                                                </p>
                                                <p className="text-xs font-medium text-red-700">{checkMessage}</p>
                                                <button
                                                    type="button"
                                                    onClick={() => runPreview(file)}
                                                    className="min-h-11 rounded-lg border border-red-200 bg-white px-3 text-xs font-bold text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700"
                                                >
                                                    Check again
                                                </button>
                                            </div>
                                        </div>
                                    ) : preview ? (
                                        <>
                                            {preview.error_count > 0 && (
                                                <div role="alert" className="space-y-1 rounded-lg border border-red-100 bg-red-50 p-3">
                                                    <p className="text-[10px] font-black uppercase tracking-widest text-red-700">
                                                        {preview.error_count} {preview.error_count === 1 ? 'row needs' : 'rows need'} fixing before upload.
                                                    </p>
                                                    <ul className="list-disc space-y-1 pl-5 text-xs font-medium text-red-700">
                                                        {(preview.errors || []).map((message, index) => (
                                                            <li key={index}>{message}</li>
                                                        ))}
                                                        {preview.error_count > (preview.errors || []).length && (
                                                            <li>And {preview.error_count - (preview.errors || []).length} more.</li>
                                                        )}
                                                    </ul>
                                                </div>
                                            )}
                                            {preview.sample_rows.length > 0 ? (
                                                <div className="overflow-x-auto rounded-lg border border-stone-200">
                                                    <table className="w-full min-w-[1120px] border-collapse text-left">
                                                        <caption className="sr-only">
                                                            First {preview.sample_rows.length} rows of {file.name}
                                                        </caption>
                                                        <thead className="bg-stone-50">
                                                            <tr>
                                                                <th scope="col" className={headClass}>Row</th>
                                                                {PREVIEW_COLUMNS.map(([key, label]) => (
                                                                    <th key={key} scope="col" className={headClass}>{label}</th>
                                                                ))}
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-stone-200">
                                                            {preview.sample_rows.map((row) => (
                                                                <React.Fragment key={row.row}>
                                                                    <tr className={row.error ? 'bg-red-50/60' : undefined}>
                                                                        <td className={`${cellClass} text-stone-500`}>{row.row}</td>
                                                                        {PREVIEW_COLUMNS.map(([key]) => (
                                                                            <td key={key} className={cellClass}>{row[key] ?? ''}</td>
                                                                        ))}
                                                                    </tr>
                                                                    {row.error && (
                                                                        <tr className="bg-red-50/60">
                                                                            <td colSpan={PREVIEW_COLUMNS.length + 1} className="px-3 pb-2 text-xs font-medium text-red-700">
                                                                                Row {row.row}: {row.error}
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                </React.Fragment>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            ) : (
                                                <p className="rounded-lg border border-stone-200 bg-stone-50 p-4 text-xs font-medium text-stone-600">
                                                    No rows could be read from this file. Check the columns and choose the file again.
                                                </p>
                                            )}
                                        </>
                                    ) : null}
                                </section>
                            )}

                            {isError && (
                                <div role="alert" className="space-y-2 rounded-lg border border-red-100 bg-red-50 p-4">
                                    <div className="flex items-start gap-3">
                                        <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-600" aria-hidden="true" />
                                        <div className="space-y-1">
                                            <p className="text-[10px] font-black uppercase tracking-widest text-red-700">
                                                Upload Failed
                                            </p>
                                            <p className="text-xs font-medium text-red-700">{mainErrorMessage}</p>
                                        </div>
                                    </div>
                                    {errorDetails.length > 0 && (
                                        <div className="max-h-32 space-y-1 overflow-y-auto border-t border-red-200/40 pt-1 pl-7">
                                            {errorDetails.map((err, i) => (
                                                <p key={i} className="font-mono text-[10px] text-red-700">• {err}</p>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={handleUpload}
                                disabled={!canUpload}
                                className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-lg py-3 text-xs font-black uppercase tracking-widest transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                                    !canUpload
                                        ? 'cursor-not-allowed bg-stone-100 text-stone-400'
                                        : 'bg-green-700 text-white hover:bg-green-600'
                                }`}
                            >
                                {isPending ? (
                                    <>
                                        <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                                        Uploading...
                                    </>
                                ) : (
                                    'Upload Now'
                                )}
                            </button>
                        </>
                    ) : (
                        <div role="status" className="flex flex-col items-center justify-center py-8 text-center space-y-4">
                            <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-green-100 bg-green-50">
                                <CheckCircle2 size={32} className="text-green-600" aria-hidden="true" />
                            </div>
                            <div className="space-y-1">
                                <h4 className="text-lg font-black uppercase tracking-tight text-stone-800">Upload Successful</h4>
                                <p className="text-sm font-medium text-stone-500">
                                    {data?.message || 'The data has been imported successfully.'}
                                </p>
                            </div>

                            {data?.errors?.length > 0 && (
                                <div className="mt-4 max-h-40 w-full overflow-y-auto rounded-lg border border-amber-100 bg-amber-50 p-4 text-left">
                                    <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-amber-700">
                                        Some rows were skipped:
                                    </p>
                                    <ul className="space-y-1">
                                        {data.errors.map((err, i) => (
                                            <li key={i} className="text-[10px] font-medium text-amber-700">• {err}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={handleClose}
                                className="mt-6 min-h-11 w-full rounded-lg border border-stone-200 bg-white py-3 text-[10px] font-black uppercase tracking-widest text-stone-600 shadow-2xs hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-green-700"
                            >
                                Close
                            </button>
                        </div>
                    )}
                </div>

                {!isSuccess && (
                    <div className="shrink-0 border-t border-stone-200 bg-stone-50 px-4 py-4 sm:px-6">
                        <p className="text-[10px] font-medium uppercase tracking-wider text-stone-500 leading-relaxed">
                            Check the table before uploading. Rows in red must be fixed in the CSV first.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default withAnimatedDialog(HogSurveyUploadModal);
