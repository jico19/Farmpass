export const getPolygonBoundsAndCenter = (geojson) => {
    if (!geojson) return null;
    let coords = [];
    if (Array.isArray(geojson) && geojson.length > 0) {
        if (Array.isArray(geojson[0]) && Array.isArray(geojson[0][0])) {
            coords = geojson[0];
        } else if (Array.isArray(geojson[0])) {
            coords = geojson;
        }
    }
    if (!coords.length) return null;

    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    for (const pt of coords) {
        if (Array.isArray(pt) && pt.length >= 2) {
            const lng = Number(pt[0]);
            const lat = Number(pt[1]);
            if (!isNaN(lng) && !isNaN(lat)) {
                if (lng < minLng) minLng = lng;
                if (lng > maxLng) maxLng = lng;
                if (lat < minLat) minLat = lat;
                if (lat > maxLat) maxLat = lat;
            }
        }
    }

    if (minLng === Infinity || maxLng === -Infinity) return null;

    return {
        bounds: [[minLng, minLat], [maxLng, maxLat]],
        center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2],
    };
};

export const getMunicipalBounds = (mapData = []) => {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    for (const item of mapData) {
        const info = getPolygonBoundsAndCenter(item.geojson);
        if (!info) continue;
        minLng = Math.min(minLng, info.bounds[0][0]);
        minLat = Math.min(minLat, info.bounds[0][1]);
        maxLng = Math.max(maxLng, info.bounds[1][0]);
        maxLat = Math.max(maxLat, info.bounds[1][1]);
    }

    if (minLng === Infinity || maxLng === -Infinity) return null;
    return [[minLng, minLat], [maxLng, maxLat]];
};
