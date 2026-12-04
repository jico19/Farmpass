import { Component, useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import Skeleton from 'react-loading-skeleton';
import {
    AlertCircle,
    ChevronLeft,
    ChevronRight,
    Download,
    ExternalLink,
    RefreshCw,
} from 'lucide-react';
import { api } from '../../lib/api';
import { isBackendMediaUrl, stripMediaQueryToken } from '../../lib/utils';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
).toString();

class PdfErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error) {
        this.props.onError?.(error);
    }

    render() {
        if (this.state.hasError) {
            return this.props.fallback;
        }
        return this.props.children;
    }
}

const PdfFallbackAlert = ({ message, fallbackUrl, fileName, onRetry }) => (
    <div
        role="alert"
        className="flex flex-col items-center justify-center p-6 sm:p-8 text-center max-w-md bg-white border border-stone-200 rounded-xl shadow-xs space-y-4 my-auto"
    >
        <div className="p-3 bg-red-50 text-red-600 border border-red-100 rounded-xl">
            <AlertCircle size={28} aria-hidden="true" />
        </div>
        <div className="space-y-1">
            <h4 className="text-sm font-bold text-stone-900 tracking-tight">
                Unable to render PDF preview
            </h4>
            <p className="text-xs text-stone-500 leading-relaxed">
                {message ||
                    (typeof navigator !== 'undefined' && !navigator.onLine
                        ? "You're offline. Check your internet connection and try again."
                        : 'You can retry loading the preview, open it in a new tab, or download a copy.')}
            </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 w-full pt-1">
            <button
                type="button"
                onClick={onRetry}
                className="btn-tactile inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-stone-800 hover:bg-stone-900 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer"
            >
                <RefreshCw size={13} aria-hidden="true" />
                Try again
            </button>
            {fallbackUrl && (
                <>
                    <a
                        href={fallbackUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-tactile inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-green-700 hover:bg-green-600 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
                    >
                        <ExternalLink size={13} aria-hidden="true" />
                        Open in Browser
                    </a>
                    <a
                        href={fallbackUrl}
                        download={fileName || true}
                        className="btn-tactile inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold border border-stone-200 rounded-lg shadow-2xs transition-colors"
                    >
                        <Download size={13} aria-hidden="true" />
                        Download PDF
                    </a>
                </>
            )}
        </div>
    </div>
);

const PdfLoadingState = ({ width }) => (
    <div
        role="status"
        aria-label="Loading PDF document..."
        className="w-full flex flex-col items-center justify-center py-6"
    >
        <div
            className="bg-white border border-stone-200 rounded-lg p-4 shadow-xs w-full"
            style={{ maxWidth: width || 560 }}
        >
            <Skeleton height={420} />
        </div>
    </div>
);

/**
 * Shared in-app PDF viewer built on react-pdf.
 * Handles authenticated backend media fetching via Axios (auto-refreshing JWTs),
 * responsive container sizing, zoom, rotation, multi-page navigation, and error fallback.
 */
const PdfDocumentViewer = ({
    fileUrl,
    fallbackUrl,
    zoom = 1,
    rotation = 0,
    fileName,
    maxWidth = 780,
    onDocumentLoad,
}) => {
    const containerRef = useRef(null);
    const [containerWidth, setContainerWidth] = useState(0);
    const [retryKey, setRetryKey] = useState(0);

    const needsAuthFetch = isBackendMediaUrl(fileUrl);
    const cleanUrl = needsAuthFetch ? stripMediaQueryToken(fileUrl) : fileUrl;
    const fetchKey = `${cleanUrl || ''}|${retryKey}`;

    const [fetchState, setFetchState] = useState({
        key: '',
        blobUrl: null,
        error: null,
    });

    const [docState, setDocState] = useState({
        key: '',
        numPages: null,
        pageNumber: 1,
        error: null,
    });

    useEffect(() => {
        const el = containerRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;

        const updateWidth = () => {
            const width = el.clientWidth;
            if (width > 0) setContainerWidth(width);
        };
        updateWidth();

        const observer = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (entry && entry.contentRect.width > 0) {
                setContainerWidth(Math.floor(entry.contentRect.width));
            }
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!needsAuthFetch || !cleanUrl) return undefined;

        const controller = new AbortController();
        let objectUrl = null;
        let active = true;

        api.get(cleanUrl, {
            responseType: 'blob',
            signal: controller.signal,
        })
            .then((res) => {
                if (!active) return;
                const blob =
                    res.data instanceof Blob
                        ? res.data
                        : new Blob([res.data], { type: 'application/pdf' });
                objectUrl = URL.createObjectURL(blob);
                setFetchState({ key: fetchKey, blobUrl: objectUrl, error: null });
            })
            .catch((err) => {
                if (!active || err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') {
                    return;
                }
                const message =
                    err?.userMessage ||
                    (err?.response?.status === 403
                        ? 'You do not have permission to view this PDF.'
                        : err?.response?.status === 404
                            ? 'This PDF document could not be found.'
                            : 'Could not load the PDF document from the server.');
                setFetchState({ key: fetchKey, blobUrl: null, error: message });
            });

        return () => {
            active = false;
            controller.abort();
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };
    }, [needsAuthFetch, cleanUrl, fetchKey]);

    const isFetching = needsAuthFetch && fetchState.key !== fetchKey;
    const fetchError = needsAuthFetch && fetchState.key === fetchKey ? fetchState.error : null;
    const resolvedSource = needsAuthFetch
        ? fetchState.key === fetchKey
            ? fetchState.blobUrl
            : null
        : fileUrl;

    const activeDocKey = `${resolvedSource || ''}|${retryKey}`;
    const isCurrentDoc = docState.key === activeDocKey;
    const numPages = isCurrentDoc ? docState.numPages : null;
    const pageNumber = isCurrentDoc ? docState.pageNumber : 1;
    const renderError = isCurrentDoc ? docState.error : null;

    const normalizedRotation = ((rotation % 360) + 360) % 360;
    const baseWidth = containerWidth > 0
        ? Math.max(240, Math.min(containerWidth - 16, maxWidth))
        : Math.min(560, maxWidth);

    const handleRetry = () => {
        setRetryKey((prev) => prev + 1);
    };

    const handleLoadSuccess = ({ numPages: total }) => {
        setDocState({
            key: activeDocKey,
            numPages: total,
            pageNumber: 1,
            error: null,
        });
        onDocumentLoad?.({ numPages: total });
    };

    const handleLoadError = (err) => {
        setDocState({
            key: activeDocKey,
            numPages: null,
            pageNumber: 1,
            error: err?.message || 'Failed to parse this PDF document.',
        });
    };

    const goToPrevPage = () => {
        setDocState((prev) => ({
            ...prev,
            key: activeDocKey,
            pageNumber: Math.max(1, (prev.key === activeDocKey ? prev.pageNumber : 1) - 1),
        }));
    };

    const goToNextPage = () => {
        setDocState((prev) => {
            const total = prev.key === activeDocKey && prev.numPages ? prev.numPages : 1;
            const current = prev.key === activeDocKey ? prev.pageNumber : 1;
            return {
                ...prev,
                key: activeDocKey,
                pageNumber: Math.min(total, current + 1),
            };
        });
    };

    const effectiveFallbackUrl = fallbackUrl || fileUrl;

    return (
        <div
            ref={containerRef}
            className="w-full h-full flex flex-col items-center gap-3 select-text"
        >
            {isFetching ? (
                <PdfLoadingState width={baseWidth} />
            ) : fetchError || renderError || !resolvedSource ? (
                <PdfFallbackAlert
                    message={fetchError || renderError}
                    fallbackUrl={effectiveFallbackUrl}
                    fileName={fileName}
                    onRetry={handleRetry}
                />
            ) : (
                <>
                    <div
                        data-pan-scroll="true"
                        className="w-full flex-1 flex items-start overflow-auto scrollbar-none"
                    >
                        <div className="mx-auto">
                            <PdfErrorBoundary
                                key={activeDocKey}
                                fallback={
                                    <PdfFallbackAlert
                                        fallbackUrl={effectiveFallbackUrl}
                                        fileName={fileName}
                                        onRetry={handleRetry}
                                    />
                                }
                            >
                                <Document
                                    file={resolvedSource}
                                    suspense={false}
                                    onLoadSuccess={handleLoadSuccess}
                                    onLoadError={handleLoadError}
                                    onSourceError={handleLoadError}
                                    loading={<PdfLoadingState width={baseWidth} />}
                                    error={
                                        <PdfFallbackAlert
                                            fallbackUrl={effectiveFallbackUrl}
                                            fileName={fileName}
                                            onRetry={handleRetry}
                                        />
                                    }
                                >
                                    <div className="bg-white border border-stone-200 rounded-lg shadow-xs overflow-hidden inline-block">
                                        <Page
                                            pageNumber={pageNumber}
                                            width={baseWidth}
                                            scale={zoom}
                                            rotate={normalizedRotation}
                                            suspense={false}
                                            loading={<PdfLoadingState width={baseWidth} />}
                                            onRenderError={handleLoadError}
                                        />
                                    </div>
                                </Document>
                            </PdfErrorBoundary>
                        </div>
                    </div>

                    {numPages && numPages > 1 && (
                        <nav
                            aria-label="PDF page navigation"
                            className="sticky bottom-2 z-10 inline-flex items-center gap-1.5 bg-white/95 backdrop-blur-xs border border-stone-200 rounded-lg px-2 py-1.5 shadow-sm"
                        >
                            <button
                                type="button"
                                onClick={goToPrevPage}
                                disabled={pageNumber <= 1}
                                aria-label="Previous page"
                                className="p-1.5 text-stone-700 hover:bg-stone-100 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                                <ChevronLeft size={15} aria-hidden="true" />
                            </button>
                            <span className="text-xs font-mono font-semibold text-stone-700 px-2 select-none">
                                Page {pageNumber} of {numPages}
                            </span>
                            <button
                                type="button"
                                onClick={goToNextPage}
                                disabled={pageNumber >= numPages}
                                aria-label="Next page"
                                className="p-1.5 text-stone-700 hover:bg-stone-100 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                                <ChevronRight size={15} aria-hidden="true" />
                            </button>
                        </nav>
                    )}
                </>
            )}
        </div>
    );
};

export default PdfDocumentViewer;
