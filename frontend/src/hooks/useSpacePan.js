import { useEffect, useRef, useState } from 'react';

const isInteractiveTarget = (target) => {
    if (!target || typeof target.tagName !== 'string') return false;
    const tag = target.tagName.toUpperCase();
    return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        tag === 'A' ||
        Boolean(target.isContentEditable)
    );
};

/**
 * Enables Space + click-and-drag panning on a document viewer canvas.
 * Safely ignores Space when focus is inside form inputs or buttons.
 */
export const useSpacePan = (ref, { enabled = true } = {}) => {
    const [isSpacePressed, setIsSpacePressed] = useState(false);
    const [isPanning, setIsPanning] = useState(false);
    const spaceRef = useRef(false);
    const dragRef = useRef(null);

    useEffect(() => {
        if (!enabled) return undefined;
        const element = ref?.current;
        if (!element) return undefined;

        const resetPan = () => {
            spaceRef.current = false;
            dragRef.current = null;
            setIsSpacePressed(false);
            setIsPanning(false);
        };

        const handleKeyDown = (event) => {
            if (event.code !== 'Space') return;
            if (isInteractiveTarget(event.target)) return;
            event.preventDefault();
            if (!spaceRef.current) {
                spaceRef.current = true;
                setIsSpacePressed(true);
            }
        };

        const handleKeyUp = (event) => {
            if (event.code !== 'Space') return;
            resetPan();
        };

        const handleMouseDown = (event) => {
            if (!spaceRef.current || event.button !== 0) return;
            event.preventDefault();
            const scrollTarget = element.querySelector('[data-pan-scroll="true"]') || element;
            dragRef.current = {
                target: scrollTarget,
                startX: event.clientX,
                startY: event.clientY,
                startScrollLeft: scrollTarget.scrollLeft,
                startScrollTop: scrollTarget.scrollTop,
            };
            setIsPanning(true);
        };

        const handleMouseMove = (event) => {
            const drag = dragRef.current;
            if (!drag) return;
            drag.target.scrollLeft = drag.startScrollLeft - (event.clientX - drag.startX);
            drag.target.scrollTop = drag.startScrollTop - (event.clientY - drag.startY);
        };

        const handleMouseUp = () => {
            if (!dragRef.current) return;
            dragRef.current = null;
            setIsPanning(false);
        };

        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('keyup', handleKeyUp);
        window.addEventListener('blur', resetPan);
        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);
        element.addEventListener('mousedown', handleMouseDown);

        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keyup', handleKeyUp);
            window.removeEventListener('blur', resetPan);
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            element.removeEventListener('mousedown', handleMouseDown);
            spaceRef.current = false;
            dragRef.current = null;
        };
    }, [ref, enabled]);

    return {
        isSpacePressed: enabled && isSpacePressed,
        isPanning: enabled && isPanning,
    };
};
