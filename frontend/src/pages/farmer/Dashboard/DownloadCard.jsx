import Skeleton from 'react-loading-skeleton';
import { useContentLoading } from '../../../components/ui/loadingContext';
import { useState } from "react";
import { Download, ExternalLink, Eye, Loader2 } from "lucide-react";
import FileViewerModal from "../../../components/ui/FileViewerModal";
import { getAuthenticatedMediaUrl } from "../../../lib/utils";

// Shows a download option for a specific document.
// Props:
//   title — document name
//   description — what the document is for
//   url — link to the file
//   fileName — suggested name for download
//   icon — Lucide icon component
//   isPrimary — if true, uses the green brand styling
//   isGenerating — if true and url is not yet ready, shows a generating indicator
const DownloadCard = ({ title, description, url, fileName, icon: Icon, isPrimary = false, isGenerating = false }) => {
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [isDownloading, setIsDownloading] = useState(false);

    const isLoading = useContentLoading();
    if (!url && !isLoading && !isGenerating) return null;

    const authenticatedUrl = getAuthenticatedMediaUrl(url);

    const isPdf = isLoading ? fileName.toLowerCase().endsWith('.pdf') : typeof authenticatedUrl === 'string' && (
        authenticatedUrl.toLowerCase().endsWith('.pdf') || 
        authenticatedUrl.includes('application/pdf') ||
        authenticatedUrl.includes('.pdf?')
    );

    const handlePreview = () => {
        if (isPdf) {
            window.open(authenticatedUrl, '_blank', 'noopener,noreferrer');
        } else {
            setIsPreviewOpen(true);
        }
    };

    const handleDownload = async () => {
        if (!authenticatedUrl || isLoading || isDownloading) return;
        const isCrossOrigin = /^https?:\/\//i.test(authenticatedUrl) && !authenticatedUrl.startsWith(window.location.origin);
        if (!isCrossOrigin) {
            const link = document.createElement('a');
            link.href = authenticatedUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            link.remove();
            return;
        }

        setIsDownloading(true);
        try {
            const response = await fetch(authenticatedUrl);
            if (!response.ok) throw new Error('Download failed');
            const blob = await response.blob();
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        } catch {
            window.open(authenticatedUrl, '_blank', 'noopener,noreferrer');
        } finally {
            setIsDownloading(false);
        }
    };

    return (
        <>
            <div aria-disabled={isLoading || undefined} className={`ui-card border rounded-xl shadow-xs p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 ${
                isPrimary 
                ? 'border-green-600 bg-green-50/30' 
                : 'border-stone-200 bg-white'
            }`}>
                <div className="flex gap-4 items-start">
                    <div className={`ui-card-icon p-3 shrink-0 rounded-lg ${
                        isPrimary ? 'bg-green-700 text-white' : 'bg-stone-100 text-stone-600'
                    }`}>
                        <Icon size={20} />
                    </div>
                    <div className="space-y-1">
                        <h3 className="text-sm font-black uppercase tracking-tight text-stone-800">
                            {title}
                        </h3>
                        <p className="text-xs text-stone-600 font-medium max-w-sm leading-relaxed">
                            {description}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap gap-2 w-full md:w-auto" inert={isLoading ? true : undefined}>
                    {!url && isGenerating && !isLoading ? (
                        <span role="status" className="inline-flex items-center gap-2 border border-amber-200 bg-amber-50 text-amber-800 font-bold text-[10px] uppercase tracking-widest px-4 py-2 rounded-md">
                            <Loader2 size={14} className="animate-spin" />
                            Generating PDF…
                        </span>
                    ) : (
                        <>
                            <button
                                type="button"
                                onClick={handlePreview}
                                disabled={isLoading}
                                className="relative flex-1 md:flex-none inline-flex items-center justify-center gap-2 border border-stone-200 bg-white text-stone-700 font-medium text-[10px] uppercase tracking-widest px-4 py-2 rounded-lg shadow-2xs hover:bg-stone-100 transition-colors cursor-pointer"
                            >
                                {isLoading && <span aria-hidden="true" className="absolute inset-0"><Skeleton height="100%" containerClassName="block h-full leading-none" /></span>}
                                {isPdf ? <ExternalLink size={14} className="text-green-700" /> : <Eye size={14} className="text-green-700" />}
                                {isPdf ? "Open PDF" : "Preview"}
                            </button>
                            <button
                                type="button"
                                onClick={handleDownload}
                                disabled={isLoading || isDownloading}
                                className={`relative flex-1 md:flex-none inline-flex items-center justify-center gap-2 font-black uppercase tracking-widest text-[10px] px-6 py-2 rounded-lg shadow-xs transition-colors cursor-pointer disabled:opacity-60 ${
                                    isPrimary 
                                    ? 'bg-green-700 text-white hover:bg-green-600' 
                                    : 'bg-stone-800 text-white hover:bg-stone-700'
                                }`}
                            >
                                {isLoading && <span aria-hidden="true" className="absolute inset-0"><Skeleton height="100%" containerClassName="block h-full leading-none" /></span>}
                                {isDownloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                                {isDownloading ? "Downloading…" : "Download"}
                            </button>
                        </>
                    )}
                </div>
            </div>

            <FileViewerModal
                isOpen={isPreviewOpen}
                onClose={() => setIsPreviewOpen(false)}
                fileUrl={url}
                title={title}
                subtitle={description}
            />
        </>
    );
};


export default DownloadCard;
