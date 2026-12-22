import { forwardRef, useEffect, useMemo, useState } from 'react';
import { Map, MapControls, useMap } from '../../../../components/ui/map';
import MapDataHandler from './MapDataHandler';
import { getMunicipalBounds } from './mapBounds';
import { getActiveTiers, getLayerLabel } from './mapTiers';
import { RotateCcw, ChevronDown, ChevronUp, Box, Map as MapIcon, Satellite, Mountain, Eye, EyeOff } from 'lucide-react';
import { mapMotionOptions } from '../../../../lib/mapMotion';

const CENTER = [121.5239, 13.9630];
const VIEW_3D = { pitch: 52, bearing: -18 };
const VIEW_2D = { pitch: 0, bearing: 0 };

const BASEMAP_OPTIONS = [
    { key: 'street', label: 'Street', icon: MapIcon },
    { key: 'satellite', label: 'Satellite', icon: Satellite },
    { key: 'terrain', label: 'Terrain', icon: Mountain },
];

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
    setSelectedBarangay,
    unavailableMessage,
    mapData,
    ...props
}, ref) {
    const municipalBounds = useMemo(() => getMunicipalBounds(mapData || []), [mapData]);
    const [legendOpen, setLegendOpen] = useState(true);
    const [is3D, setIs3D] = useState(true);
    const [basemap, setBasemap] = useState('street');
    const [showDataOverlay, setShowDataOverlay] = useState(true);
    const activeTiers = getActiveTiers(activeMapLayer, props.isCompareMode);
    const activeLayerLabel = getLayerLabel(activeMapLayer, props.isCompareMode);

    const handleToggle3D = () => {
        const next3D = !is3D;
        setIs3D(next3D);
        ref.current?.easeTo({
            ...(next3D ? VIEW_3D : VIEW_2D),
            ...mapMotionOptions(),
        });
    };

    const handleResetBounds = () => {
        const viewAngle = is3D ? VIEW_3D : VIEW_2D;
        if (municipalBounds && ref.current?.fitBounds) {
            ref.current.fitBounds(municipalBounds, { padding: 36, ...viewAngle, ...mapMotionOptions() });
        } else {
            ref.current?.easeTo({ center: CENTER, zoom: 12, ...viewAngle, ...mapMotionOptions() });
        }
        setSelectedBarangay(null);
    };

    return (
        <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1 overflow-hidden">
                <Map
                    ref={ref}
                    center={CENTER}
                    zoom={12}
                    pitch={VIEW_3D.pitch}
                    bearing={VIEW_3D.bearing}
                    maxPitch={70}
                    theme="light"
                    style="https://tiles.openfreemap.org/styles/bright"
                >
                    <ResizeMap />
                    <MapControls position="top-right" showCompass />
                    <MapDataHandler
                        {...props}
                        mapData={mapData}
                        unavailable={Boolean(unavailableMessage)}
                        activeMapLayer={activeMapLayer}
                        activeFilters={activeFilters}
                        setSelectedBarangay={setSelectedBarangay}
                        is3D={is3D}
                        basemap={basemap}
                        showDataOverlay={showDataOverlay}
                    />
                </Map>

                {unavailableMessage && (
                    <div role="status" className="absolute top-14 left-3 right-14 xl:top-3 z-10 max-w-md rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-sm">
                        {unavailableMessage}
                    </div>
                )}

                <div className="absolute bottom-9 left-3 z-10 flex flex-wrap items-center gap-2 max-w-[calc(100%-240px)]">
                    <div
                        role="group"
                        aria-label="Basemap style"
                        className="inline-flex items-center rounded-lg border border-stone-200 bg-white p-0.5 shadow-sm"
                    >
                        {BASEMAP_OPTIONS.map(({ key, label, icon: Icon }) => {
                            const active = basemap === key;
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => setBasemap(key)}
                                    aria-pressed={active}
                                    aria-label={`${label} basemap`}
                                    title={`${label} basemap`}
                                    className={`inline-flex min-h-10 md:min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                                        active
                                            ? 'bg-green-700 text-white shadow-2xs'
                                            : 'text-stone-700 hover:bg-stone-100'
                                    }`}
                                >
                                    <Icon size={13} aria-hidden="true" />
                                    <span className="sr-only sm:not-sr-only">{label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <button
                        type="button"
                        onClick={handleToggle3D}
                        aria-pressed={is3D}
                        aria-label={is3D ? 'Switch to 2D view' : 'Switch to 3D view'}
                        className={`inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            is3D
                                ? 'border-green-700 bg-green-700 text-white hover:bg-green-600'
                                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                    >
                        <Box size={14} aria-hidden="true" />
                        <span>{is3D ? '3D' : '2D'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setShowDataOverlay((visible) => !visible)}
                        aria-pressed={!showDataOverlay}
                        aria-label={showDataOverlay ? 'Hide data overlay' : 'Show data overlay'}
                        title={showDataOverlay ? 'Hide data overlay to inspect basemap' : 'Show data overlay'}
                        className={`inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-green-700 ${
                            showDataOverlay
                                ? 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                                : 'border-amber-500/50 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                    >
                        {showDataOverlay ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                        <span className="sr-only sm:not-sr-only">{showDataOverlay ? 'Overlay' : 'Hidden'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleResetBounds}
                        aria-label="Reset Bounds"
                        className="inline-flex min-h-11 md:min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-semibold text-stone-700 shadow-sm transition-colors hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-green-700"
                    >
                        <RotateCcw size={14} aria-hidden="true" />
                        <span className="sr-only md:not-sr-only">Reset Bounds</span>
                    </button>
                </div>

                {/* Always-visible collapsible Choropleth Legend dock */}
                <section
                    aria-label={`${activeLayerLabel} legend`}
                    className="absolute bottom-9 right-3 z-10 max-w-[220px] rounded-xl border border-stone-200 bg-white shadow-sm overflow-hidden"
                >
                    <button
                        type="button"
                        onClick={() => setLegendOpen((open) => !open)}
                        aria-expanded={legendOpen}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[10px] font-black uppercase tracking-widest text-stone-700 hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-green-700"
                    >
                        <span className="truncate">{activeLayerLabel} Legend</span>
                        {legendOpen ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronUp size={13} aria-hidden="true" />}
                    </button>
                    {legendOpen && (
                        <ul className="border-t border-stone-100 px-3 py-2 space-y-1.5">
                            {activeTiers.map((tier) => (
                                <li key={tier.key} className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="flex items-center gap-1.5 min-w-0 font-semibold text-stone-700">
                                        <span
                                            aria-hidden="true"
                                            className="size-2.5 shrink-0 rounded-sm border border-stone-300"
                                            style={{ backgroundColor: tier.color }}
                                        />
                                        <span className="truncate">{tier.label}</span>
                                    </span>
                                    <span className="shrink-0 font-mono text-[10px] text-stone-500">
                                        {tier.range}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>
        </div>
    );
});

export default MainMap;
