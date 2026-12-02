import { forwardRef, useEffect, useMemo } from 'react';
import { Map, MapControls, useMap } from '../../../../components/ui/map';
import MapDataHandler from './MapDataHandler';
import { getMunicipalBounds } from './mapBounds';
import { RotateCcw } from 'lucide-react';
import { mapMotionOptions } from '../../../../lib/mapMotion';

const CENTER = [121.5239, 13.9630];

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
                    <div role="status" className="absolute top-14 left-3 right-14 xl:top-3 z-10 max-w-md rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-sm">
                        {unavailableMessage}
                    </div>
                )}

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
