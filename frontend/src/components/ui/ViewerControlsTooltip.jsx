import { useEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';

const SHORTCUTS = [
    { keys: ['Ctrl', 'Scroll'], label: 'Zoom in / out' },
    { keys: ['Space', 'Drag'], label: 'Pan document' },
    { keys: ['Esc'], label: 'Close viewer' },
];

/**
 * Compact toolbar indicator showing viewer keyboard & mouse controls on hover, focus, or click.
 */
const ViewerControlsTooltip = ({ align = 'right' }) => {
    const [open, setOpen] = useState(false);
    const wrapperRef = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const handleOutside = (event) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [open]);

    return (
        <div
            ref={wrapperRef}
            className="relative inline-flex"
            onMouseEnter={() => setOpen(true)}
            onMouseLeave={() => setOpen(false)}
        >
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                onFocus={() => setOpen(true)}
                onBlur={(event) => {
                    if (!wrapperRef.current?.contains(event.relatedTarget)) {
                        setOpen(false);
                    }
                }}
                aria-label="Viewer controls and shortcuts"
                aria-expanded={open}
                title="Viewer controls"
                className="p-1.5 bg-white border border-stone-200 text-stone-500 hover:text-stone-900 hover:bg-stone-100 rounded-lg shadow-2xs transition-colors cursor-pointer"
            >
                <HelpCircle size={15} aria-hidden="true" />
            </button>

            {open && (
                <div
                    role="tooltip"
                    className={`absolute top-full mt-2 z-30 w-56 bg-white border border-stone-200 rounded-xl shadow-md p-3 space-y-2 text-left ${
                        align === 'left' ? 'left-0' : 'right-0'
                    }`}
                >
                    <p className="text-[10px] font-black uppercase tracking-widest text-stone-400">
                        Viewer Controls
                    </p>
                    <ul className="space-y-1.5">
                        {SHORTCUTS.map(({ keys, label }) => (
                            <li key={label} className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-stone-600 font-medium">{label}</span>
                                <span className="inline-flex items-center gap-1 shrink-0">
                                    {keys.map((key, idx) => (
                                        <span key={key} className="inline-flex items-center gap-1">
                                            {idx > 0 && (
                                                <span className="text-[10px] text-stone-400">+</span>
                                            )}
                                            <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-stone-700 bg-stone-100 border border-stone-200 rounded-md">
                                                {key}
                                            </kbd>
                                        </span>
                                    ))}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
};

export default ViewerControlsTooltip;
