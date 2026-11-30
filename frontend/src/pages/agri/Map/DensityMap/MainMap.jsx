import { forwardRef, useEffect, useId, useMemo, useState } from 'react';
import { Map, MapControls, useMap } from '../../../../components/ui/map';
import MapDataHandler from './MapDataHandler';
import { getMunicipalBounds } from './mapBounds';
import { RotateCcw, ChevronUp, Layers, Check } from 'lucide-react';
import { m as M } from 'motion/react';
import AnimatedPopover from '../../../../components/motion/AnimatedPopover';
import { useInstantMotion } from '../../../../lib/motionPolicy';
import { motionTransition } from '../../../../lib/motionPresets';
import { mapMotionOptions } from '../../../../lib/mapMotion';

const CENTER = [121.5239, 13.9630];
const LEGENDS = {
    density: [
        ['Very High', '1,500+', '#dc2626'], ['High', '500–1,499', '#f97316'],
        ['Medium', '100–499', '#eab308'], ['Low', '1–99', '#22c55e'],
        ['None', 'Recorded zero', '#94a3b8'], ['No data', 'No observations', '#e2e8f0'],
    ],
    transport: [
        ['Very high', '300+ pigs', '#075985'], ['High', '100–299 pigs', '#3b82f6'],
        ['Moderate', '20–99 pigs', '#06b6d4'], ['Low', '1–19 pigs', '#10b981'], ['Zero', '0 pigs', '#cbd5e1'],
    ],
    growth: [
        ['Increase', '>50 pigs', '#059669'], ['Increase', '1–50 pigs', '#34d399'],
        ['Unchanged', '0 pigs', '#94a3b8'], ['Decrease', '1–50 pigs', '#fb7185'],
        ['Decrease', '>50 pigs', '#e11d48'], ['Unavailable', 'No comparison', '#e2e8f0'],
    ],
};

function ResizeMap() {
    const { map } = useMap();
    useEffect(() => {
        if (!map) return;
        const observer = new ResizeObserver(() => map.resize());
        observer.observe(map.getContainer());
        return () => observer.disconnect();
    }, [map]);
    return null;
}

const MainMap = forwardRef(function MainMap({
    activeMapLayer = 'density',
    activeFilters,
    toggleFilter,
    onResetDensityFilters,
    setSelectedBarangay,
    unavailableMessage,
    mapData,
    ...props
}, ref) {
    const [legendOpen, setLegendOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches);
    const instant = useInstantMotion();
    const legendId = useId();
    const municipalBounds = useMemo(() => getMunicipalBounds(mapData || []), [mapData]);
    const isFiltered = activeMapLayer === 'density' && activeFilters.length < LEGENDS.density.length;

    const handleResetBounds = () => {
        if (municipalBounds && ref.current?.fitBounds) {
            ref.current.fitBounds(municipalBounds, { padding: 36, ...mapMotionOptions() });
        } else {
            ref.current?.jumpTo({ center: CENTER, zoom: 12 });
        }
        setSelectedBarangay(null);
    };

    return (
        <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1 overflow-hidden">
                <Map ref={ref} center={CENTER} zoom={12} theme="light" style="https://tiles.openfreemap.org/styles/bright">
                    <ResizeMap />
                    <MapControls position="top-right" />
                    <MapDataHandler
                        {...props}
                        mapData={mapData}
                        unavailable={Boolean(unavailableMessage)}
                        activeMapLayer={activeMapLayer}
                        activeFilters={activeFilters}
                        setSelectedBarangay={setSelectedBarangay}
                    />
                </Map>

                {unavailableMessage && (
                    <div role="status" className="absolute top-3 left-3 right-14 z-10 max-w-md rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-sm">
                        {unavailableMessage}
                    </div>
                )}

                <div className="absolute right-3 bottom-9 z-10 w-[220px] max-w-[calc(100%-80px)]">
                    <AnimatedPopover id={legendId} open={legendOpen}
                        className="absolute right-0 bottom-full mb-1.5 w-full rounded-xl border border-stone-200 bg-white p-2 shadow-sm">
                        <div className="flex items-center justify-between gap-2 border-b border-stone-200 px-1 pb-1.5">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                                {activeMapLayer === 'density' ? 'Population tiers' : activeMapLayer === 'transport' ? 'Pigs transported' : 'Population change'}
                            </p>
                            {isFiltered && onResetDensityFilters && (
                                <button
                                    type="button"
                                    onClick={onResetDensityFilters}
                                    className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-green-700 transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-green-700"
                                >
                                    Show all
                                </button>
                            )}
                        </div>
                        <div className="max-h-[min(260px,34dvh)] space-y-0.5 overflow-y-auto pt-1.5">
                            {LEGENDS[activeMapLayer].map(([name, range, color], index) => {
                                const isActive = activeFilters.includes(name);
                                const label = name === 'None' ? 'Zero' : name;
                                const isLightSwatch = color === '#e2e8f0' || color === '#eab308';
                                if (activeMapLayer === 'density') {
                                    return (
                                        <button
                                            type="button"
                                            key={name}
                                            aria-pressed={isActive}
                                            onClick={() => toggleFilter(name)}
                                            className={`flex min-h-10 md:min-h-7 w-full items-center gap-2 rounded-md border px-1.5 py-1 text-left text-[11px] transition-[color,background-color,border-color] duration-150 ease-[var(--ease-smooth)] motion-reduce:transition-none motion-safe:active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-green-700 ${
                                                isActive
                                                    ? 'border-transparent bg-white text-stone-800 hover:bg-stone-50'
                                                    : 'border-transparent bg-white text-stone-400 hover:bg-stone-50'
                                            }`}
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={`flex size-3.5 shrink-0 items-center justify-center rounded-sm border border-stone-300/80 transition-opacity ${
                                                    isActive ? 'opacity-100' : 'opacity-35'
                                                }`}
                                                style={{ backgroundColor: color }}
                                            >
                                                {isActive && <Check size={10} strokeWidth={3} className={isLightSwatch ? 'text-stone-900' : 'text-white'} />}
                                            </span>
                                            <span className={`flex-1 truncate font-medium ${isActive ? 'text-stone-800' : 'text-stone-500'}`}>{label}</span>
                                            <span className="shrink-0 text-[11px] tabular-nums text-stone-500">{range}</span>
                                        </button>
                                    );
                                }
                                return (
                                    <div key={index} className="flex min-h-7 items-center gap-2 px-1.5 py-0.5 text-[11px] text-stone-800">
                                        <span className="size-3 shrink-0 rounded-sm border border-stone-300" style={{ backgroundColor: color }} />
                                        <span className="flex-1 truncate font-medium">{label}</span>
                                        <span className="shrink-0 text-[11px] tabular-nums text-stone-500">{range}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </AnimatedPopover>
                    <button
                        type="button"
                        aria-controls={legendId}
                        aria-expanded={legendOpen}
                        onClick={() => setLegendOpen(open => !open)}
                        className="flex min-h-11 md:min-h-9 w-full items-center gap-2 rounded-lg border border-stone-200 bg-white px-2.5 text-left text-xs font-semibold text-stone-800 shadow-sm transition-[background-color,border-color] duration-150 ease-[var(--ease-smooth)] hover:bg-stone-50 motion-reduce:transition-none motion-safe:active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-green-700"
                    >
                        <Layers size={14} aria-hidden="true" className="shrink-0 text-green-700" />
                        <span className="flex-1 truncate">
                            {activeMapLayer === 'density' ? 'Population level' : activeMapLayer === 'transport' ? 'Permit outflows' : 'Population change'}
                            {isFiltered ? ` (${activeFilters.length}/6)` : ''}
                        </span>
                        <M.span className="flex shrink-0" initial={false} animate={{ rotate: legendOpen ? 180 : 0 }} transition={motionTransition('popover', legendOpen, instant)}>
                            <ChevronUp size={14} aria-hidden="true" />
                        </M.span>
                    </button>
                </div>

                <button
                    type="button"
                    onClick={handleResetBounds}
                    aria-label="Reset Bounds"
                    className="absolute bottom-9 left-3 z-10 inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-semibold text-stone-700 shadow-sm transition-colors hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-green-700"
                >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span className="sr-only sm:not-sr-only">Reset Bounds</span>
                </button>
            </div>
        </div>
    );
});

export default MainMap;
