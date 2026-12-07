/** Shared tier definitions and helpers across map layers, filters, legend, and insights. */

export const LAYER_TIERS = {
    density: [
        { key: 'Very High', label: 'Very High', range: '1,500+', color: '#dc2626' },
        { key: 'High', label: 'High', range: '500–1,499', color: '#f97316' },
        { key: 'Medium', label: 'Medium', range: '100–499', color: '#eab308' },
        { key: 'Low', label: 'Low', range: '1–99', color: '#22c55e' },
        { key: 'None', label: 'Zero', range: 'Recorded zero', color: '#94a3b8' },
        { key: 'No data', label: 'No data', range: 'No observations', color: '#e2e8f0' },
    ],
    spatial_density: [
        { key: 'Very High', label: 'Very High', range: '200+/km²', color: '#dc2626' },
        { key: 'High', label: 'High', range: '100–199/km²', color: '#f97316' },
        { key: 'Medium', label: 'Medium', range: '25–99/km²', color: '#eab308' },
        { key: 'Low', label: 'Low', range: '<25/km²', color: '#22c55e' },
        { key: 'None', label: 'Zero', range: '0/km²', color: '#94a3b8' },
        { key: 'No data', label: 'No data', range: 'No observations', color: '#e2e8f0' },
    ],
    transport: [
        { key: 'Congested', label: 'Very high', range: '300+ pigs', color: '#075985' },
        { key: 'Heavy', label: 'High', range: '100–299 pigs', color: '#3b82f6' },
        { key: 'Moderate', label: 'Moderate', range: '20–99 pigs', color: '#06b6d4' },
        { key: 'Light', label: 'Low', range: '1–19 pigs', color: '#10b981' },
        { key: 'Stable', label: 'Zero', range: '0 pigs', color: '#cbd5e1' },
    ],
    growth: [
        { key: 'growth_high', label: 'Increase (>50)', range: '>50 pigs', color: '#059669' },
        { key: 'growth_mod', label: 'Increase (1–50)', range: '1–50 pigs', color: '#34d399' },
        { key: 'stable', label: 'Unchanged', range: '0 pigs', color: '#94a3b8' },
        { key: 'drop_mod', label: 'Decrease (1–50)', range: '1–50 pigs', color: '#fb7185' },
        { key: 'drop_high', label: 'Decrease (>50)', range: '>50 pigs', color: '#e11d48' },
        { key: 'no_data', label: 'Unavailable', range: 'No comparison', color: '#e2e8f0' },
    ],
};

export const LAYER_LABELS = {
    density: 'Population',
    spatial_density: 'True density',
    transport: 'Permit outflows',
    growth: 'Population change',
};

export const LAYER_FEATURE_PROP = {
    density: 'density',
    spatial_density: 'spatialDensity',
    transport: 'transportLevel',
    growth: 'growthTier',
};

export function getTierKeys(layer) {
    return (LAYER_TIERS[layer] || LAYER_TIERS.density).map(t => t.key);
}

export function computeSpatialDensityTier(pigsPerKm2, hasObservations = true) {
    if (!hasObservations || pigsPerKm2 === null || pigsPerKm2 === undefined) return 'No data';
    if (pigsPerKm2 <= 0) return 'None';
    if (pigsPerKm2 < 25) return 'Low';
    if (pigsPerKm2 < 100) return 'Medium';
    if (pigsPerKm2 < 200) return 'High';
    return 'Very High';
}

export function computeGrowthTier(diff) {
    if (diff === null || diff === undefined) return 'no_data';
    if (diff > 50) return 'growth_high';
    if (diff > 0) return 'growth_mod';
    if (diff < -50) return 'drop_high';
    if (diff < 0) return 'drop_mod';
    return 'stable';
}
