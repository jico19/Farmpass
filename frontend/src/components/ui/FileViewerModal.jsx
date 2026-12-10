import { useRef, useState } from 'react';
import { withAnimatedDialog } from '../../lib/withAnimatedDialog';
import { 
    X, 
    ZoomIn, 
    ZoomOut, 
    RotateCw, 
    Download, 
    ExternalLink, 
    FileText, 
    Maximize2, 
    Minimize2 
} from 'lucide-react';
import { getAuthenticatedMediaUrl, isPdfFile } from '../../lib/utils';
import { useWheelZoom } from '../../hooks/useWheelZoom';
import { useSpacePan } from '../../hooks/useSpacePan';
import PdfDocumentViewer from './PdfDocumentViewer';
import ViewerControlsTooltip from './ViewerControlsTooltip';

/**
 * Universal In-App Document Viewer Modal
 * Supports both Image and PDF files.
 * Provides controls for zoom, rotation, reset, download, and external view.
 * Uses React Portal to prevent CSS transform containing block trapping from parent modals.
 */
const FileViewerModal = ({ isOpen, onClose, fileUrl, fileName, documentType, title = "Document Preview", subtitle }) => {

    const [imageFailed, setImageFailed] = useState(false);
    const [imageAttempt, setImageAttempt] = useState(0);
    const [zoom, setZoom] = useState(1);
    const [rotation, setRotation] = useState(0);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const canvasRef = useRef(null);

    useWheelZoom(canvasRef, setZoom, { enabled: Boolean(isOpen && fileUrl) });
    const { isSpacePressed, isPanning } = useSpacePan(canvasRef, { enabled: Boolean(isOpen && fileUrl) });

    if (!isOpen || !fileUrl || typeof document === 'undefined') return null;

    const resolvedUrl = getAuthenticatedMediaUrl(fileUrl);
    const isPdf = isPdfFile(resolvedUrl, { fileName, documentType });

    const handleZoomIn = () => setZoom((prev) => Math.min(prev + 0.25, 3));
    const handleZoomOut = () => setZoom((prev) => Math.max(prev - 0.25, 0.5));
    const handleRotate = () => setRotation((prev) => (prev + 90) % 360);
    const handleReset = () => {
        setZoom(1);
        setRotation(0);
    };

    return (
        <div 
            onClick={onClose}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-stone-900/50 backdrop-blur-xs p-2 sm:p-6"
        >
            <div 
                onClick={(e) => e.stopPropagation()}
                className={`bg-white border border-stone-200 flex flex-col shadow-xl ${
                    isFullscreen 
                        ? 'w-screen h-screen max-w-none max-h-none rounded-none' 
                        : 'w-full max-w-5xl h-[88vh] rounded-xl overflow-hidden'
                }`}
            >
                {/* Top Control Bar */}
                <div className="flex flex-wrap items-center justify-between px-4 py-3 border-b border-stone-200 bg-white gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <FileText size={18} className="text-green-700 flex-shrink-0" />
                        <div className="min-w-0">
                            <h3 className="text-xs sm:text-sm font-bold text-stone-900 uppercase tracking-tight truncate">
                                {title}
                            </h3>
                            {subtitle && (
                                <p className="text-[10px] text-stone-500 truncate">{subtitle}</p>
                            )}
                        </div>
                    </div>


                    {/* Toolbar Actions */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                            type="button"
                            onClick={handleZoomOut}
                            title="Zoom Out"
                            aria-label="Zoom out"
                            className="p-1.5 text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 rounded-lg shadow-2xs transition-colors"
                        >
                            <ZoomOut size={16} aria-hidden="true" />
                        </button>
                        <span className="text-[10px] font-mono text-stone-600 w-10 text-center select-none">
                            {Math.round(zoom * 100)}%
                        </span>
                        <button
                            type="button"
                            onClick={handleZoomIn}
                            title="Zoom In"
                            aria-label="Zoom in"
                            className="p-1.5 text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 rounded-lg shadow-2xs transition-colors"
                        >
                            <ZoomIn size={16} aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={handleRotate}
                            title="Rotate Clockwise"
                            aria-label="Rotate clockwise"
                            className="p-1.5 text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 rounded-lg shadow-2xs transition-colors"
                        >
                            <RotateCw size={16} aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={handleReset}
                            className="px-2 py-1 text-[9px] font-black uppercase tracking-wider text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 rounded-lg shadow-2xs transition-colors"
                        >
                            Reset
                        </button>

                        <ViewerControlsTooltip align="right" />

                        <button
                            type="button"
                            onClick={() => setIsFullscreen(!isFullscreen)}
                            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                            className="p-1.5 text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 rounded-lg shadow-2xs transition-colors hidden sm:inline-flex"
                        >
                            {isFullscreen ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                        </button>

                        <a
                            href={resolvedUrl}
                            download
                            target="_blank"
                            rel="noreferrer"
                            title="Download Original"
                            aria-label="Download original file"
                            className="p-1.5 text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 rounded-lg shadow-2xs transition-colors"
                        >
                            <Download size={16} aria-hidden="true" />
                        </a>

                        <a
                            href={resolvedUrl}
                            target="_blank"
                            rel="noreferrer"
                            title="Open in New Tab"
                            aria-label="Open file in new tab"
                            className="p-1.5 text-stone-600 hover:text-stone-900 hover:bg-stone-100 border border-stone-200 rounded-lg shadow-2xs transition-colors"
                        >
                            <ExternalLink size={16} aria-hidden="true" />
                        </a>

                        <div className="h-5 w-px bg-stone-200 mx-1" />

                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close document preview"
                            className="p-1.5 text-stone-500 hover:text-stone-900 hover:bg-stone-100 rounded-lg transition-colors"
                        >
                            <X size={20} aria-hidden="true" />
                        </button>
                    </div>
                </div>

                {/* Content Canvas */}
                <div
                    ref={canvasRef}
                    className={`flex-1 overflow-auto scrollbar-none bg-stone-100 flex items-center justify-center p-4 relative ${
                        isPanning
                            ? 'cursor-grabbing select-none [&_*]:select-none'
                            : isSpacePressed
                                ? 'cursor-grab select-none [&_*]:select-none'
                                : isPdf
                                    ? ''
                                    : 'select-none'
                    }`}
                >
                    {isPdf ? (
                        <PdfDocumentViewer
                            fileUrl={fileUrl}
                            fallbackUrl={resolvedUrl}
                            zoom={zoom}
                            rotation={rotation}
                            fileName={fileName || title}
                            maxWidth={isFullscreen ? 1100 : 820}
                        />
                    ) : (
                        <div 
                            className="transition-transform duration-100 ease-out inline-block max-w-full max-h-full"
                            style={{
                                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                                transformOrigin: 'center center',
                            }}
                        >
                            {imageFailed && (
                                <div role="alert" className="bg-white border border-stone-200 rounded-xl p-6 text-center text-stone-800 space-y-3 shadow-xs">
                                    <p className="text-xs font-semibold">
                                        {navigator.onLine ? "The document could not be loaded." : "You're offline. Check your internet connection."}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => { setImageFailed(false); setImageAttempt(n => n + 1); }}
                                        className="px-4 py-2 bg-stone-800 hover:bg-stone-900 text-white text-xs font-bold uppercase tracking-wider rounded-lg transition-colors"
                                    >
                                        Try again
                                    </button>
                                </div>
                            )}
                            <img
                                key={`${resolvedUrl}-${imageAttempt}`}
                                onError={() => setImageFailed(true)}
                                onLoad={() => setImageFailed(false)}
                                hidden={imageFailed}
                                src={resolvedUrl}
                                alt={title}
                                className="max-w-full max-h-[70vh] object-contain shadow-md border border-stone-300 bg-white"
                                draggable={false}
                            />
                        </div>
                    )}
                </div>

                {/* Footer status */}
                <div className="px-4 py-2 bg-stone-50 border-t border-stone-200 flex justify-between items-center text-[10px] text-stone-500 font-mono">
                    <span>{isPdf ? "PDF Document" : "Image Document Viewer"}</span>
                    <span>Ctrl + Scroll to zoom • Space + Drag to pan • Press ESC to dismiss</span>
                </div>
            </div>
        </div>
    );
};

export default withAnimatedDialog(FileViewerModal, { when: (props) => props.isOpen && Boolean(props.fileUrl), portal: true });

