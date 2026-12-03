import { useRef, useState } from 'react';
import {
    UploadCloud,
    FileText,
    X,
    ZoomIn,
    RefreshCw,
    AlertCircle,
} from 'lucide-react';
import { formatFileSize } from './verificationConfig';

const DocumentDropzone = ({
    id,
    label,
    file,
    preview,
    hasExistingFile,
    error,
    disabled,
    onFileSelect,
    onFileRemove,
    onPreviewStaged,
}) => {
    const inputRef = useRef(null);
    const [isDragging, setIsDragging] = useState(false);

    const handleDragOver = (e) => {
        e.preventDefault();
        if (disabled) return;
        if (!isDragging) setIsDragging(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        if (!e.currentTarget.contains(e.relatedTarget)) {
            setIsDragging(false);
        }
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        if (disabled) return;
        const droppedFile = e.dataTransfer?.files?.[0];
        if (droppedFile) {
            onFileSelect(droppedFile);
        }
    };

    const handleInputChange = (e) => {
        const picked = e.target.files?.[0];
        if (picked) {
            onFileSelect(picked);
        }
        // Reset so selecting the same file again still fires onChange
        e.target.value = '';
    };

    const handleRemove = () => {
        if (inputRef.current) {
            inputRef.current.value = '';
        }
        onFileRemove();
    };

    const isPdf = file?.type === 'application/pdf';

    return (
        <div className="space-y-2">
            <label
                htmlFor={id}
                className="block text-[10px] font-black uppercase tracking-widest text-stone-600"
            >
                {label}
            </label>

            <input
                ref={inputRef}
                id={id}
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                disabled={disabled}
                onChange={handleInputChange}
                className="peer sr-only"
            />

            {file ? (
                <div
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`rounded-lg border p-3 transition-colors ${
                        isDragging
                            ? 'border-green-700 bg-green-50/70'
                            : 'border-green-600/40 bg-green-50/40'
                    }`}
                >
                    <div className="flex items-center gap-3 min-w-0">
                        {preview && !isPdf ? (
                            <button
                                type="button"
                                onClick={onPreviewStaged}
                                className="group relative w-14 h-14 rounded-md overflow-hidden border border-stone-200 bg-white shrink-0 focus:outline-none focus:ring-2 focus:ring-green-700/40 cursor-zoom-in"
                                aria-label={`Zoom preview of ${file.name}`}
                            >
                                <img
                                    src={preview}
                                    alt={`Selected preview: ${file.name}`}
                                    className="w-full h-full object-cover group-hover:opacity-90 transition-opacity"
                                />
                                <span className="absolute inset-0 bg-stone-900/0 group-hover:bg-stone-900/35 flex items-center justify-center transition-colors">
                                    <ZoomIn
                                        size={16}
                                        className="text-white opacity-0 group-hover:opacity-100 transition-opacity"
                                    />
                                </span>
                            </button>
                        ) : (
                            <div className="w-14 h-14 rounded-md border border-stone-200 bg-white flex items-center justify-center shrink-0 text-green-700">
                                <FileText size={20} aria-hidden="true" />
                            </div>
                        )}

                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-stone-800 truncate" title={file.name}>
                                {file.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                <span className="text-xs font-medium text-stone-500">
                                    {formatFileSize(file.size)}
                                </span>
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-green-100 text-green-800 text-[10px] font-black uppercase tracking-wider">
                                    Ready to upload
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 mt-3 pt-2.5 border-t border-green-600/15">
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => inputRef.current?.click()}
                            className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                            <RefreshCw size={14} aria-hidden="true" />
                            Change file
                        </button>
                        {preview && !isPdf && (
                            <button
                                type="button"
                                onClick={onPreviewStaged}
                                className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                            >
                                <ZoomIn size={14} aria-hidden="true" />
                                Preview
                            </button>
                        )}
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={handleRemove}
                            className="ml-auto min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold text-red-700 hover:bg-red-50 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                        >
                            <X size={14} aria-hidden="true" />
                            Remove
                        </button>
                    </div>
                </div>
            ) : (
                <label
                    htmlFor={id}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`flex flex-col items-center justify-center text-center min-h-[124px] p-5 rounded-lg border-2 border-dashed transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-green-700/40 peer-focus-visible:border-green-700 ${
                        disabled
                            ? 'opacity-60 cursor-not-allowed border-stone-200 bg-stone-50'
                            : isDragging
                            ? 'cursor-pointer border-green-700 bg-green-50/60'
                            : error
                            ? 'cursor-pointer border-red-400 bg-red-50/30 hover:border-red-500'
                            : 'cursor-pointer border-stone-300 bg-stone-50/70 hover:border-green-700/60 hover:bg-green-50/30'
                    }`}
                >
                    <div
                        className={`w-10 h-10 rounded-lg flex items-center justify-center mb-2 transition-colors ${
                            isDragging
                                ? 'bg-green-100 text-green-700'
                                : 'bg-white border border-stone-200 text-stone-500'
                        }`}
                    >
                        <UploadCloud size={20} aria-hidden="true" />
                    </div>
                    <span className="text-sm font-bold text-stone-800">
                        {isDragging
                            ? 'Drop file to attach'
                            : hasExistingFile
                            ? 'Drop replacement photo or PDF, or tap to browse'
                            : 'Drop photo or PDF here, or tap to browse'}
                    </span>
                    <span className="text-xs text-stone-500 mt-1">
                        JPG, PNG, or PDF up to 10 MB
                    </span>
                </label>
            )}

            {error && (
                <p
                    role="alert"
                    className="flex items-center gap-1.5 text-xs font-medium text-red-700"
                >
                    <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                </p>
            )}
        </div>
    );
};

export default DocumentDropzone;
