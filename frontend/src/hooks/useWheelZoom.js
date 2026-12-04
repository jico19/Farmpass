import { useEffect } from 'react';

/**
 * Enables Ctrl/Cmd + mouse wheel (and trackpad pinch-to-zoom) on a viewer canvas
 * without triggering browser-level page zoom.
 */
export const useWheelZoom = (
    ref,
    setZoom,
    { min = 0.5, max = 3, step = 0.15, enabled = true } = {},
) => {
    useEffect(() => {
        if (!enabled) return undefined;
        const element = ref?.current;
        if (!element) return undefined;

        const handleWheel = (event) => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            if (event.deltaY === 0) return;

            const direction = event.deltaY < 0 ? 1 : -1;
            setZoom((prev) => {
                const next = Math.round((prev + direction * step) * 100) / 100;
                return Math.min(max, Math.max(min, next));
            });
        };

        element.addEventListener('wheel', handleWheel, { passive: false });
        return () => element.removeEventListener('wheel', handleWheel);
    }, [ref, setZoom, min, max, step, enabled]);
};
