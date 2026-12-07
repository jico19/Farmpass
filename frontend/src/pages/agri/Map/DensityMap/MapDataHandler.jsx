import { useEffect, useState, useRef } from "react";
import { useMap } from '../../../../components/ui/map';
import { mapMotionOptions } from '../../../../lib/mapMotion';
import { getPolygonAreaKm2, getPolygonBoundsAndCenter } from './mapBounds';
import { computeGrowthTier, computeSpatialDensityTier, LAYER_FEATURE_PROP } from './mapTiers';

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
    if (activeMapLayer === 'spatial_density') {
        return [
            'match',
            ['get', 'spatialDensity'],
            'Low', '#22c55e',       // Green (<25/km²)
            'Medium', '#eab308',    // Amber (25–99/km²)
            'High', '#f97316',      // Orange (100–199/km²)
            'Very High', '#dc2626', // Crimson Red (200+/km²)
            'No data', '#e2e8f0',
            '#94a3b8',              // Slate / Zero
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
    if (activeMapLayer === 'spatial_density') return 'spatialDensityHeight';
    return 'densityHeight';
};

const SATELLITE_TILES = [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
];

const TERRARIUM_DEM_TILES = [
    'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
];

const MapDataHandler = ({ 
    mapData, 
    surveyData, 
    activeFilters = ['Low', 'Medium', 'High', 'Very High', 'None', 'No data'],
    selectedBarangay, 
    setSelectedBarangay,
    isCompareMode = false,
    compareSurveyData = [],
    unavailable = false,
    activeMapLayer = 'density', // 'density' | 'spatial_density' | 'transport' | 'growth'
    transportVolumeData = [],
    is3D = false,
    basemap = 'street', // 'street' | 'satellite' | 'terrain'
    showDataOverlay = true,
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
                    maxZoom: 15.2,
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

                const hasObservations = Boolean(surveyRecord.has_observations);
                const areaKm2 = surveyRecord.area_km2 != null
                    ? Number(surveyRecord.area_km2)
                    : item.area_km2 != null
                        ? Number(item.area_km2)
                        : getPolygonAreaKm2(item.geojson);
                const pigsPerKm2 = hasObservations
                    ? (surveyRecord.pigs_per_km2 != null
                        ? Number(surveyRecord.pigs_per_km2)
                        : (areaKm2 && areaKm2 > 0 ? Math.round((totalPigs / areaKm2) * 10) / 10 : null))
                    : null;
                const spatialDensity = surveyRecord.spatial_density_level || computeSpatialDensityTier(pigsPerKm2, hasObservations);

                const densityHeight = totalPigs > 0 ? Math.min(1800, Math.round(40 + Math.sqrt(totalPigs) * 32)) : 0;
                const spatialDensityHeight = pigsPerKm2 != null && pigsPerKm2 > 0
                    ? Math.min(1800, Math.round(40 + Math.sqrt(pigsPerKm2) * 75))
                    : 0;
                const transportHeight = transportedPigs > 0 ? Math.min(1800, Math.round(40 + Math.sqrt(transportedPigs) * 60)) : 0;
                const growthHeight = diff !== null && diff !== 0 ? Math.min(1800, Math.round(40 + Math.sqrt(Math.abs(diff)) * 55)) : 0;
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
                        spatialDensity,
                        areaKm2,
                        pigsPerKm2,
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
                        spatialDensityHeight,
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

            // 3D Extrusion Layer (placed before labels; fades out as 3D buildings fade in)
            map.addLayer({
                id: 'fields-extrusion',
                type: 'fill-extrusion',
                source: sourceId,
                maxzoom: 15,
                layout: {
                    visibility: 'none',
                },
                paint: {
                    'fill-extrusion-color': getColorExpression('density', false),
                    'fill-extrusion-color-transition': { duration: 250, delay: 0 },
                    'fill-extrusion-height': ['get', 'densityHeight'],
                    'fill-extrusion-height-transition': { duration: 300, delay: 0 },
                    'fill-extrusion-base': 0,
                    'fill-extrusion-opacity': [
                        'interpolate',
                        ['linear'],
                        ['zoom'],
                        13.8, 0.88,
                        14.8, 0,
                    ],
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

        // 3D OSM Buildings layer (neutral architectural stone, rises smoothly from zoom 14 -> 15 in 3D view)
        if (!map.getLayer('buildings-3d')) {
            const styleLayers = map.getStyle()?.layers || [];
            const existingBuildingLayer = styleLayers.find(
                (layer) => layer['source-layer'] === 'building' && layer.source
            );
            const buildingSourceId = existingBuildingLayer?.source || (map.getSource('openmaptiles') ? 'openmaptiles' : null);

            if (buildingSourceId) {
                const beforeId = map.getLayer('fields-labels') ? 'fields-labels' : undefined;
                map.addLayer(
                    {
                        id: 'buildings-3d',
                        type: 'fill-extrusion',
                        source: buildingSourceId,
                        'source-layer': 'building',
                        minzoom: 14,
                        layout: {
                            visibility: 'none',
                        },
                        paint: {
                            'fill-extrusion-color': [
                                'interpolate',
                                ['linear'],
                                ['coalesce', ['get', 'render_height'], 6],
                                0, '#e7e5e4',
                                15, '#d6d3d1',
                                40, '#a8a29e',
                            ],
                            'fill-extrusion-height': [
                                'interpolate',
                                ['linear'],
                                ['zoom'],
                                14, 0,
                                15, ['coalesce', ['get', 'render_height'], 6],
                            ],
                            'fill-extrusion-base': [
                                'interpolate',
                                ['linear'],
                                ['zoom'],
                                14, 0,
                                15, ['coalesce', ['get', 'render_min_height'], 0],
                            ],
                            'fill-extrusion-opacity': 0.85,
                            'fill-extrusion-vertical-gradient': true,
                        },
                    },
                    beforeId
                );
            }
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

        const isSatellite = basemap === 'satellite';
        const isTerrain = basemap === 'terrain';
        map.setPaintProperty('fields-fill', 'fill-opacity', [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            ['case', isMatch, isSatellite ? 0.50 : isTerrain ? 0.58 : 0.88, isSatellite ? 0.20 : isTerrain ? 0.24 : 0.38],
            ['boolean', ['feature-state', 'hover'], false],
            ['case', isMatch, isSatellite ? 0.42 : isTerrain ? 0.48 : 0.75, isSatellite ? 0.14 : isTerrain ? 0.18 : 0.25],
            ['case', isMatch, isSatellite ? 0.28 : isTerrain ? 0.36 : 0.54, isSatellite ? 0.04 : isTerrain ? 0.05 : 0.08],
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
            map.setPaintProperty('fields-outline', 'line-color', [
                'case',
                ['boolean', ['feature-state', 'selected'], false],
                isSatellite ? '#ffffff' : '#0f172a',
                ['boolean', ['feature-state', 'hover'], false],
                isSatellite ? '#f8fafc' : '#1e293b',
                isSatellite ? 'rgba(255, 255, 255, 0.75)' : '#cbd5e1',
            ]);
            map.setPaintProperty('fields-outline', 'line-width', [
                'case',
                ['boolean', ['feature-state', 'selected'], false],
                3,
                ['boolean', ['feature-state', 'hover'], false],
                2.2,
                isSatellite ? 1.1 : 0.8,
            ]);
            map.setPaintProperty('fields-outline', 'line-opacity', [
                'case',
                ['any', ['boolean', ['feature-state', 'selected'], false], ['boolean', ['feature-state', 'hover'], false]],
                1,
                ['case', isMatch, 0.9, 0.28],
            ]);
        }
    }, [map, isLoaded, activeFilters, activeMapLayer, isCompareMode, selectedBarangay, basemap]);

    // Basemap Switcher: Street (OpenFreeMap Bright), Satellite (Esri World Imagery), Terrain (AWS Terrarium DEM + 3D relief)
    useEffect(() => {
        if (!map || !isLoaded) return;

        const beforeId = map.getLayer('fields-fill') ? 'fields-fill' : undefined;

        if (basemap === 'satellite') {
            if (!map.getSource('basemap-satellite')) {
                map.addSource('basemap-satellite', {
                    type: 'raster',
                    tiles: SATELLITE_TILES,
                    tileSize: 256,
                    maxzoom: 19,
                    attribution: '© Esri, Maxar, Earthstar Geographics',
                });
            }
            if (!map.getLayer('basemap-satellite')) {
                map.addLayer(
                    {
                        id: 'basemap-satellite',
                        type: 'raster',
                        source: 'basemap-satellite',
                        paint: {
                            'raster-opacity': 1,
                            'raster-fade-duration': 200,
                        },
                    },
                    beforeId
                );
            } else {
                map.setLayoutProperty('basemap-satellite', 'visibility', 'visible');
                if (beforeId) {
                    try {
                        map.moveLayer('basemap-satellite', beforeId);
                    } catch {
                        // Layer order already valid
                    }
                }
            }
        } else if (map.getLayer('basemap-satellite')) {
            map.setLayoutProperty('basemap-satellite', 'visibility', 'none');
        }

        if (basemap === 'terrain') {
            if (!map.getSource('hillshade-dem')) {
                map.addSource('hillshade-dem', {
                    type: 'raster-dem',
                    tiles: TERRARIUM_DEM_TILES,
                    encoding: 'terrarium',
                    tileSize: 256,
                    maxzoom: 15,
                    attribution: '© Mapzen / AWS Open Data Terrain Tiles',
                });
            }
            if (!map.getLayer('basemap-hillshade')) {
                map.addLayer(
                    {
                        id: 'basemap-hillshade',
                        type: 'hillshade',
                        source: 'hillshade-dem',
                        paint: {
                            'hillshade-exaggeration': 0.72,
                            'hillshade-shadow-color': '#44403c',
                            'hillshade-highlight-color': '#fefce8',
                            'hillshade-accent-color': '#57534e',
                        },
                    },
                    beforeId
                );
            } else {
                map.setLayoutProperty('basemap-hillshade', 'visibility', 'visible');
                if (beforeId) {
                    try {
                        map.moveLayer('basemap-hillshade', beforeId);
                    } catch {
                        // Layer order already valid
                    }
                }
            }

            if (is3D) {
                if (!map.getSource('terrain-dem')) {
                    map.addSource('terrain-dem', {
                        type: 'raster-dem',
                        tiles: TERRARIUM_DEM_TILES,
                        encoding: 'terrarium',
                        tileSize: 256,
                        maxzoom: 15,
                    });
                }
                try {
                    map.setTerrain({ source: 'terrain-dem', exaggeration: 2.0 });
                } catch {
                    // Graceful fallback if WebGL terrain mesh is unsupported
                }
            } else {
                try {
                    map.setTerrain(null);
                } catch {
                    // Safe guard
                }
            }
        } else {
            if (map.getLayer('basemap-hillshade')) {
                map.setLayoutProperty('basemap-hillshade', 'visibility', 'none');
            }
            try {
                map.setTerrain(null);
            } catch {
                // Safe guard
            }
        }
    }, [map, isLoaded, basemap, is3D, mapData]);

    useEffect(() => {
        if (!map || !isLoaded) return;
        const showChoropleth = !unavailable && showDataOverlay;
        const useExtrusion = showChoropleth && is3D && basemap === 'street';
        if (map.getLayer('fields-fill')) {
            map.setLayoutProperty('fields-fill', 'visibility', showChoropleth ? 'visible' : 'none');
            map.setLayerZoomRange('fields-fill', useExtrusion ? 14 : 0, 24);
        }
        if (map.getLayer('fields-extrusion')) {
            map.setLayoutProperty('fields-extrusion', 'visibility', useExtrusion ? 'visible' : 'none');
        }
        if (map.getLayer('fields-outline')) {
            map.setLayoutProperty('fields-outline', 'visibility', showChoropleth ? 'visible' : 'none');
            map.setLayerZoomRange('fields-outline', useExtrusion ? 14 : 0, 24);
        }
        if (map.getLayer('buildings-3d')) {
            map.setLayoutProperty('buildings-3d', 'visibility', is3D ? 'visible' : 'none');
        }
        if (map.getLayer('fields-labels')) {
            map.setLayoutProperty('fields-labels', 'visibility', unavailable ? 'none' : 'visible');
        }
    }, [map, isLoaded, unavailable, is3D, basemap, showDataOverlay, mapData, surveyData]);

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
                    spatialDensity: feature.properties.spatialDensity || 'No data',
                    areaKm2: feature.properties.areaKm2 != null ? Number(feature.properties.areaKm2) : null,
                    pigsPerKm2: feature.properties.pigsPerKm2 != null ? Number(feature.properties.pigsPerKm2) : null,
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
            {!unavailable && showDataOverlay && hoveredFeature && (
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
                                    : activeMapLayer === 'spatial_density'
                                        ? (hoveredFeature.spatialDensity === 'Low' ? '#22c55e' : hoveredFeature.spatialDensity === 'Medium' ? '#eab308' : hoveredFeature.spatialDensity === 'High' ? '#f97316' : hoveredFeature.spatialDensity === 'Very High' ? '#dc2626' : '#94a3b8')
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
                                    : activeMapLayer === 'spatial_density'
                                        ? (hoveredFeature.spatialDensity === 'No data' || hoveredFeature.pigsPerKm2 === null
                                            ? <>No observations{hoveredFeature.reconciliationStatus === 'unreported_outflow' && <span className="text-amber-700"> · {hoveredFeature.transportedPigs.toLocaleString()} shipped</span>}</>
                                            : <>
                                                <span className="text-green-700">{hoveredFeature.pigsPerKm2.toLocaleString()} pigs/km²</span> · {hoveredFeature.spatialDensity === 'None' ? 'Zero' : hoveredFeature.spatialDensity}
                                                {hoveredFeature.areaKm2 != null && <span className="font-normal text-stone-500"> ({hoveredFeature.totalPigs.toLocaleString()} · {hoveredFeature.areaKm2.toFixed(2)} km²)</span>}
                                            </>)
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
