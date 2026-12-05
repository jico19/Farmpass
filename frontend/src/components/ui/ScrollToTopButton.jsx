import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

/**
 * Floating button that appears after scrolling down and returns the user to the top of the page.
 */
export default function ScrollToTopButton({ threshold = 300 }) {
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const onScroll = () => {
            setVisible(window.scrollY > threshold);
        };

        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, [threshold]);

    if (!visible) return null;

    const handleClick = () => {
        const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({
            top: 0,
            behavior: prefersReducedMotion ? "auto" : "smooth",
        });
    };

    return (
        <button
            type="button"
            onClick={handleClick}
            aria-label="Back to top"
            title="Back to top"
            className="fixed bottom-6 right-6 z-40 inline-flex h-11 w-11 items-center justify-center rounded-full bg-brand-primary text-white shadow-lg border border-white/20 cursor-pointer transition-[opacity,transform,background-color] duration-150 ease-smooth motion-reduce:transition-none hover:bg-brand-primary/90 motion-safe:active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-amber"
        >
            <ArrowUp className="h-5 w-5" aria-hidden="true" />
        </button>
    );
}
