import { useEffect, useState, useRef } from "react";
import { useMap } from '../../../../components/ui/map';
import { mapMotionOptions } from '../../../../lib/mapMotion';
import { getPolygonBoundsAndCenter } from './mapBounds';
import { computeGrowthTier, LAYER_FEATURE_PROP } from './mapTiers';

/**
 * Renders barangay choropleth polygons (2D fill or 3D extrusion), centroid labels, and hover/click interactions.
 */

const getColorExpression = (activeMapLayer, isCompareMode) => {
    if (activeMapLayer === 'growth' && isCompareMode) {
        return [
            'match',
            ['get', 'growthTier'],
            'no_data', '#e2e8f0',
            'growth_high', '#059669', // Deep Emerald
            'growth_mod', '#34d399',  // Mint Green
            'stable', '#94a3b8',      // Slate Grey
            'drop_mod', '#fb7185',    // Soft Coral
            'drop_high', '#e11d48',   // Deep Crimson
            '#94a3b8',
        ];
    }
    if (activeMapLayer === 'transport') {
        return [
            'match',
            ['get', 'transportLevel'],
            'Congested', '#075985', // Deep sky
            'Heavy', '#3b82f6',     // Blue
            'Moderate', '#06b6d4',  // Cyan
            'Light', '#10b981',     // Green
            '#cbd5e1',              // None / Stable
        ];
    }
    return [
        'match',
        ['get', 'density'],
        'Low', '#22c55e',       // Green
        'Medium', '#eab308',    // Amber
        'High', '#f97316',      // Orange
        'Very High', '#dc2626', // Crimson Red
        'No data', '#e2e8f0',
        '#94a3b8',              // Slate / None
    ];
};

const getHeightProp = (activeMapLayer, isCompareMode) => {
    if (activeMapLayer === 'growth' && isCompareMode) return 'growthHeight';
    if (activeMapLayer === 'transport') return 'transportHeight';
    return 'densityHeight';
};

const MapDataHandler = ({ 
    mapData, 
    surveyData, 
    activeFilters = ['Low', 'Medium', 'High', 'Very High', 'None', 'No data'],
    selectedBarangay, 
    setSelectedBarangay,
    isCompareMode = false,
    compareSurveyData = [],
    unavailable = false,
    activeMapLayer = 'density', // 'density' | 'transport' | 'growth'
    transportVolumeData = [],
    is3D = false,
}) => {
    const { map, isLoaded } = useMap();

    // Synchronous refs to prevent stale closure race conditions in high-frequency mouse events
    const hoveredIdRef = useRef(null);
    const selectedIdRef = useRef(null);

    const [hoveredFeature, setHoveredFeature] = useState(null);

    // --- 1. SEARCH OR EXTERNAL FOCUS TRIGGER (ACCURATE BOUNDS ZOOM) ---
    useEffect(() => {
        const sourceId = 'agri-fields';

        if (!selectedBarangay) {
            if (selectedIdRef.current !== null && map && isLoaded) {
                try {
                    map.setFeatureState({ source: sourceId, id: selectedIdRef.current }, { selected: false });
                } catch {
                    // map or source might be tearing down
                }
            }
            selectedIdRef.current = null;
            return;
        }

        if (!isLoaded || !mapData || !map) return;

        const item = mapData.find(b => b.name.toLowerCase() === selectedBarangay.toLowerCase());
        
        if (item) {
            
            // Accurately compute polygon bounds from GeoJSON rather than stored lat/lng
            const geoInfo = getPolygonBoundsAndCenter(item.geojson);
            const lng = geoInfo ? geoInfo.center[0] : Number(item.longitude);
            const lat = geoInfo ? geoInfo.center[1] : Number(item.latitude);

            if (geoInfo) {
                map.fitBounds(geoInfo.bounds, {
                    padding: 80,
                    maxZoom: 14.2,
                    ...mapMotionOptions(),
                });
            } else if (!isNaN(lng) && !isNaN(lat)) {
                map.easeTo({
                    center: [lng, lat],
                    zoom: 13.8,
                    ...mapMotionOptions(),
                });
            }

            const rafId = requestAnimationFrame(() => {
                if (selectedIdRef.current !== null && selectedIdRef.current !== item.id) {
                    map.setFeatureState({ source: sourceId, id: selectedIdRef.current }, { selected: false });
                }
                selectedIdRef.current = item.id;
                map.setFeatureState({ source: sourceId, id: item.id }, { selected: true });

            });

            return () => {
                cancelAnimationFrame(rafId);
            };
        }
    }, [selectedBarangay, isLoaded, mapData, map]);

    // --- 2. SETUP GEOJSON DATA SOURCE ---
    useEffect(() => {
        if (!map || !isLoaded || !mapData) return;

        const sourceId = 'agri-fields';

        const geojson = {
            type: 'FeatureCollection',
            features: mapData.map((item) => {
                const surveyRecord = surveyData?.find(s => s.barangay.toLowerCase() === item.name.toLowerCase()) || {};
                const density = surveyRecord.density_level || 'No data';
                const totalPigs = Number(surveyRecord.total_pigs || 0);
                const breakdown = surveyRecord.breakdown || {};

                const compareRecord = compareSurveyData?.find(s => s.barangay.toLowerCase() === item.name.toLowerCase()) || {};
                const compareDensity = compareRecord.density_level || 'No data';
                const compareTotalPigs = Number(compareRecord.total_pigs || 0);
                const compareBreakdown = compareRecord.breakdown || {};

                const transportRecord = transportVolumeData?.find(t => t.barangay.toLowerCase() === item.name.toLowerCase()) || {};
                const transportedPigs = Number(transportRecord.total_transported || 0);
                const transportLevel = transportRecord.volume_level || 'Stable';

                const diff = surveyRecord.has_observations && compareRecord.has_observations ? totalPigs - compareTotalPigs : null;
                const growthTier = computeGrowthTier(diff);

                const densityHeight = totalPigs > 0 ? Math.min(1800, Math.round(40 + Math.sqrt(totalPigs) * 32)) : 0;
                const transportHeight = transportedPigs > 0 ? Math.min(1800, Math.round(40 + Math.sqrt(transportedPigs) * 60)) : 0;
                const growthHeight = diff !== null && diff !== 0 ? Math.min(1800, Math.round(40 + Math.sqrt(Math.abs(diff)) * 55)) : 0;
                const hasObservations = Boolean(surveyRecord.has_observations);
                const reconciliationStatus = transportedPigs <= 0
                    ? 'no_outflows'
                    : (!hasObservations || totalPigs <= 0)
                        ? 'unreported_outflow'
                        : transportedPigs > totalPigs
                            ? 'exceeds_stock'
                            : (transportedPigs / totalPigs) >= 0.5
                                ? 'high_drawdown'
                                : 'aligned';

                return {
                    type: 'Feature',
                    id: item.id,
                    properties: {
                        name: item.name,
                        density,
                        totalPigs,
                        breakdown: JSON.stringify(breakdown),
                        compareDensity,
                        compareTotalPigs,
                        compareBreakdown: JSON.stringify(compareBreakdown),
                        transportedPigs,
                        transportLevel,
                        growthTier,
                        diffPigs: diff,
                        hasComparison: diff !== null,
                        densityHeight,
                        transportHeight,
                        growthHeight,
                        reconciliationStatus,
                    },
                    geometry: {
                        type: 'Polygon',
                        coordinates: item.geojson
                    }
                };
            })
        };

        const existingSource = map.getSource(sourceId);
        if (!existingSource) {
            map.addSource(sourceId, {
                type: 'geojson',
                data: geojson,
                generateId: false
            });

            // Base Fill Layer (2D)
            map.addLayer({
                id: 'fields-fill',
                type: 'fill',
                source: sourceId,
                paint: {
                    'fill-opacity': [
                        'case',
                        ['boolean', ['feature-state', 'selected'], false],
                        0.88,
                        ['boolean', ['feature-state', 'hover'], false],
                        0.75, 
                        0.48  
                    ],
                    'fill-color': getColorExpression('density', false),
                }
            });

            // 3D Extrusion Layer (placed before labels)
            map.addLayer({
                id: 'fields-extrusion',
                type: 'fill-extrusion',
                source: sourceId,
                layout: {
                    visibility: 'none',
                },
                paint: {
                    'fill-extrusion-color': getColorExpression('density', false),
                    'fill-extrusion-color-transition': { duration: 250, delay: 0 },
                    'fill-extrusion-height': ['get', 'densityHeight'],
                    'fill-extrusion-height-transition': { duration: 300, delay: 0 },
                    'fill-extrusion-base': 0,
                    'fill-extrusion-opacity': 0.88,
                    'fill-extrusion-vertical-gradient': true,
                }
            });

            // Boundary Outline Layer
            map.addLayer({
                id: 'fields-outline',
                type: 'line',
                source: sourceId,
                paint: {
                    'line-color': [
                        'case',
                        ['boolean', ['feature-state', 'selected'], false],
                        '#0f172a',
                        ['boolean', ['feature-state', 'hover'], false],
                        '#1e293b',
                        '#cbd5e1'  
                    ],
                    'line-width': [
                        'case',
                        ['boolean', ['feature-state', 'selected'], false],
                        3,
                        ['boolean', ['feature-state', 'hover'], false],
                        2.2,
                        0.8
                    ]
                }
            });
        } else {
            existingSource.setData(geojson);
        }
        const labelSourceId = 'agri-labels';
        const labelGeojson = {
            type: 'FeatureCollection',
            features: mapData.flatMap((item) => {
                const info = getPolygonBoundsAndCenter(item.geojson);
                const coords = info?.center || (
                    !isNaN(Number(item.longitude)) && !isNaN(Number(item.latitude))
                        ? [Number(item.longitude), Number(item.latitude)]
                        : null
                );
                if (!coords) return [];
                return [{
                    type: 'Feature',
                    id: item.id,
                    properties: { name: item.name },
                    geometry: { type: 'Point', coordinates: coords },
                }];
            }),
        };

        const existingLabelSource = map.getSource(labelSourceId);
        if (!existingLabelSource) {
            map.addSource(labelSourceId, { type: 'geojson', data: labelGeojson });
            map.addLayer({
                id: 'fields-labels',
                type: 'symbol',
                source: labelSourceId,
                minzoom: 12.2,
                layout: {
                    'text-field': ['get', 'name'],
                    'text-font': ['Noto Sans Regular'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 14.5, 12],
                    'text-anchor': 'center',
                    'text-allow-overlap': false,
                    'text-padding': 6,
                },
                paint: {
                    'text-color': '#292524',
                    'text-halo-color': '#ffffff',
                    'text-halo-width': 1.5,
                },
            });
        } else {
            existingLabelSource.setData(labelGeojson);
        }
    }, [map, isLoaded, mapData, surveyData, compareSurveyData, transportVolumeData]);

    // --- 3. DYNAMIC COLOR LAYER SWITCHING (Density vs Transport vs Growth Delta) ---
    useEffect(() => {
        if (!map || !isLoaded || !map.getLayer('fields-fill')) return;

        const colorExpr = getColorExpression(activeMapLayer, isCompareMode);
        map.setPaintProperty('fields-fill', 'fill-color', colorExpr);
        if (map.getLayer('fields-extrusion')) {
            const hasSelection = Boolean(selectedBarangay);
            map.setPaintProperty(
                'fields-extrusion',
                'fill-extrusion-color',
                hasSelection
                    ? [
                        'case',
                        ['boolean', ['feature-state', 'selected'], false],
                        colorExpr,
                        ['boolean', ['feature-state', 'hover'], false],
                        colorExpr,
                        '#e2e8f0',
                    ]
                    : colorExpr
            );
        }
    }, [map, isLoaded, activeMapLayer, isCompareMode, selectedBarangay, mapData, surveyData, compareSurveyData, transportVolumeData]);

    // Dim non-matching barangays across all layers while keeping geographic outlines
    useEffect(() => {
        if (!map || !isLoaded || !map.getLayer('fields-fill')) return;

        map.setFilter('fields-fill', null);
        map.setFilter('fields-outline', null);

        const propName = LAYER_FEATURE_PROP[activeMapLayer] || 'density';
        const isMatch = ['in', ['get', propName], ['literal', activeFilters]];

        map.setPaintProperty('fields-fill', 'fill-opacity', [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            ['case', isMatch, 0.88, 0.38],
            ['boolean', ['feature-state', 'hover'], false],
            ['case', isMatch, 0.75, 0.25],
            ['case', isMatch, 0.54, 0.08],
        ]);

        if (map.getLayer('fields-extrusion')) {
            const heightProp = getHeightProp(activeMapLayer, isCompareMode);
            const baseHeight = ['get', heightProp];
            const hasSelection = Boolean(selectedBarangay);
            const lift = [
                'case',
                ['boolean', ['feature-state', 'selected'], false],
                140,
                ['boolean', ['feature-state', 'hover'], false],
                90,
                0,
            ];
            const matchedHeight = hasSelection
                ? [
                    'case',
                    ['boolean', ['feature-state', 'selected'], false],
                    ['case', ['>', baseHeight, 0], ['+', baseHeight, 140], 35],
                    ['boolean', ['feature-state', 'hover'], false],
                    ['case', ['>', baseHeight, 0], ['+', ['*', baseHeight, 0.45], 60], 0],
                    ['*', baseHeight, 0.22],
                ]
                : [
                    'case',
                    ['>', baseHeight, 0],
                    ['+', baseHeight, lift],
                    ['case', ['boolean', ['feature-state', 'selected'], false], 35, 0],
                ];

            map.setPaintProperty('fields-extrusion', 'fill-extrusion-height', [
                'case',
                isMatch,
                matchedHeight,
                0,
            ]);
        }

        if (map.getLayer('fields-outline')) {
            map.setPaintProperty('fields-outline', 'line-opacity', [
                'case',
                ['any', ['boolean', ['feature-state', 'selected'], false], ['boolean', ['feature-state', 'hover'], false]],
                1,
                ['case', isMatch, 0.9, 0.28],
            ]);
        }
    }, [map, isLoaded, activeFilters, activeMapLayer, isCompareMode, selectedBarangay]);

    useEffect(() => {
        if (!map || !isLoaded) return;
        const show2D = !unavailable && !is3D;
        const show3D = !unavailable && is3D;
        if (map.getLayer('fields-fill')) {
            map.setLayoutProperty('fields-fill', 'visibility', show2D ? 'visible' : 'none');
        }
        if (map.getLayer('fields-extrusion')) {
            map.setLayoutProperty('fields-extrusion', 'visibility', show3D ? 'visible' : 'none');
        }
        if (map.getLayer('fields-outline')) {
            map.setLayoutProperty('fields-outline', 'visibility', show2D ? 'visible' : 'none');
        }
        if (map.getLayer('fields-labels')) {
            map.setLayoutProperty('fields-labels', 'visibility', unavailable ? 'none' : 'visible');
        }
    }, [map, isLoaded, unavailable, is3D, mapData, surveyData]);

    // --- 4. MAP INTERACTION EVENTS (SYNCHRONOUS REF TRACKING) ---
    useEffect(() => {
        if (!map || !isLoaded) return;

        const sourceId = 'agri-fields';

        const clearHoverState = () => {
            if (hoveredIdRef.current !== null) {
                try {
                    map.setFeatureState({ source: sourceId, id: hoveredIdRef.current }, { hover: false });
                } catch {
                    // Safe guard during layer unmount
                }
                hoveredIdRef.current = null;
            }
            setHoveredFeature(null);
        };

        const onMouseMove = (e) => {
            if (e.features && e.features.length > 0) {
                map.getCanvas().style.cursor = 'pointer';
                const feature = e.features[0];
                const newHoveredId = feature.id;

                // Synchronously clear previous hover state
                if (hoveredIdRef.current !== null && hoveredIdRef.current !== newHoveredId) {
                    map.setFeatureState({ source: sourceId, id: hoveredIdRef.current }, { hover: false });
                }

                hoveredIdRef.current = newHoveredId;
                map.setFeatureState({ source: sourceId, id: newHoveredId }, { hover: true });

                const container = map.getContainer();
                const maxX = Math.max(120, (container?.clientWidth || 600) - 120);
                const minY = 56;
                setHoveredFeature({
                    id: newHoveredId,
                    name: feature.properties.name,
                    totalPigs: Number(feature.properties.totalPigs || 0),
                    density: feature.properties.density,
                    diffPigs: Number(feature.properties.diffPigs || 0),
                    hasComparison: feature.properties.hasComparison,
                    transportedPigs: Number(feature.properties.transportedPigs || 0),
                    reconciliationStatus: feature.properties.reconciliationStatus,
                    x: Math.min(Math.max(120, e.point.x), maxX),
                    y: Math.max(minY, e.point.y),
                });
            }
        };

        const onMouseLeave = () => {
            map.getCanvas().style.cursor = '';
            clearHoverState();
        };

        const onCanvasMouseLeave = () => {
            map.getCanvas().style.cursor = '';
            clearHoverState();
        };

        const onClick = (e) => {
            if (e.originalEvent) {
                e.originalEvent._polygonClicked = true;
            }
            const feature = e.features && e.features[0];
            if (feature) {
                const bName = feature.properties.name;

                if (selectedIdRef.current !== null && selectedIdRef.current !== feature.id) {
                    map.setFeatureState({ source: sourceId, id: selectedIdRef.current }, { selected: false });
                }

                selectedIdRef.current = feature.id;
                map.setFeatureState({ source: sourceId, id: feature.id }, { selected: true });

                if (setSelectedBarangay) {
                    setSelectedBarangay(bName);
                }

            }
        };

        const onMapClick = (e) => {
            // If the click originated from a polygon feature, skip deselecting
            if (e.originalEvent?._polygonClicked) return;

            // Deselect when clicking outside any polygon on the map canvas
            if (selectedIdRef.current !== null) {
                try {
                    map.setFeatureState({ source: sourceId, id: selectedIdRef.current }, { selected: false });
                } catch {
                    // Safe guard
                }
            }
            selectedIdRef.current = null;
            if (setSelectedBarangay) {
                setSelectedBarangay(null);
            }
        };

        const onKeyDown = (e) => {
            if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
                if (selectedIdRef.current !== null) {
                    try {
                        map.setFeatureState({ source: sourceId, id: selectedIdRef.current }, { selected: false });
                    } catch {
                        // Safe guard
                    }
                }
                selectedIdRef.current = null;
                if (setSelectedBarangay) {
                    setSelectedBarangay(null);
                }
            }
        };

        const canvas = map.getCanvas();
        window.addEventListener('keydown', onKeyDown);
        if (canvas) {
            canvas.addEventListener('mouseleave', onCanvasMouseLeave);
        }

        const interactiveLayers = ['fields-fill', 'fields-extrusion'];
        for (const layerId of interactiveLayers) {
            map.on('mousemove', layerId, onMouseMove);
            map.on('mouseleave', layerId, onMouseLeave);
            map.on('click', layerId, onClick);
        }
        map.on('click', onMapClick);

        return () => {
            clearHoverState();
            window.removeEventListener('keydown', onKeyDown);
            if (canvas) {
                canvas.removeEventListener('mouseleave', onCanvasMouseLeave);
            }
            for (const layerId of interactiveLayers) {
                map.off('mousemove', layerId, onMouseMove);
                map.off('mouseleave', layerId, onMouseLeave);
                map.off('click', layerId, onClick);
            }
            map.off('click', onMapClick);
        };
    }, [map, isLoaded, setSelectedBarangay, mapData]);

    return (
        <>
            {/* Quick Floating Cursor Tooltip */}
            {!unavailable && hoveredFeature && (
                <div 
                    className="pointer-events-none absolute z-[1500] flex -translate-x-1/2 -translate-y-full items-center gap-2.5 rounded-xl border border-stone-200 bg-white px-3 py-2 font-sans text-stone-800 shadow-sm"
                    style={{ left: `${hoveredFeature.x}px`, top: `${hoveredFeature.y - 12}px` }}
                >
                    <span 
                        className="size-3 shrink-0 rounded-sm border border-stone-300/80" 
                        style={{ 
                            backgroundColor: activeMapLayer === 'growth'
                                ? (hoveredFeature.diffPigs > 0 ? '#059669' : hoveredFeature.diffPigs < 0 ? '#e11d48' : '#94a3b8')
                                : activeMapLayer === 'transport'
                                    ? (hoveredFeature.transportedPigs > 0 ? '#3b82f6' : '#cbd5e1')
                                    : (hoveredFeature.density === 'Low' ? '#22c55e' : hoveredFeature.density === 'Medium' ? '#eab308' : hoveredFeature.density === 'High' ? '#f97316' : hoveredFeature.density === 'Very High' ? '#dc2626' : '#94a3b8')
                        }} 
                    />
                    <div className="min-w-0">
                        <p className="whitespace-nowrap text-xs font-bold leading-tight text-stone-800">
                            {hoveredFeature.name}
                        </p>
                        <p className="mt-0.5 whitespace-nowrap text-[11px] font-semibold tabular-nums leading-tight text-stone-600">
                            {activeMapLayer === 'growth' && isCompareMode
                                ? (hoveredFeature.hasComparison
                                    ? <span className={hoveredFeature.diffPigs > 0 ? 'text-green-700' : hoveredFeature.diffPigs < 0 ? 'text-red-700' : 'text-stone-600'}>{hoveredFeature.diffPigs > 0 ? '+' : ''}{hoveredFeature.diffPigs.toLocaleString()} pigs</span>
                                    : 'No comparison data')
                                : activeMapLayer === 'transport'
                                    ? <>
                                        <span className="text-sky-700">{hoveredFeature.transportedPigs.toLocaleString()} shipped</span>
                                        {hoveredFeature.reconciliationStatus === 'exceeds_stock' && <span className="text-red-700"> · Exceeds census</span>}
                                        {hoveredFeature.reconciliationStatus === 'unreported_outflow' && <span className="text-amber-700"> · Unreported</span>}
                                    </>
                                    : (hoveredFeature.density === 'No data'
                                        ? <>No observations{hoveredFeature.reconciliationStatus === 'unreported_outflow' && <span className="text-amber-700"> · {hoveredFeature.transportedPigs.toLocaleString()} shipped</span>}</>
                                        : <>
                                            <span className="text-green-700">{hoveredFeature.totalPigs.toLocaleString()} pigs</span> · {hoveredFeature.density === 'None' ? 'Zero' : hoveredFeature.density}
                                            {hoveredFeature.reconciliationStatus === 'exceeds_stock' && <span className="text-red-700"> · Exceeds census</span>}
                                        </>)
                            }
                        </p>
                    </div>
                </div>
            )}

        </>
    );
};

export default MapDataHandler;
