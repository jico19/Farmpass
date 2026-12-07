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

const EARTH_RADIUS_KM = 6371.0088;

const ringAreaKm2 = (ring) => {
    if (!Array.isArray(ring) || ring.length < 3) return 0;
    const points = [];
    for (const pt of ring) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const lon = Number(pt[0]);
        const lat = Number(pt[1]);
        if (Number.isFinite(lon) && Number.isFinite(lat)) {
            points.push([(lon * Math.PI) / 180, (lat * Math.PI) / 180]);
        }
    }
    if (points.length < 3) return 0;
    let total = 0;
    for (let i = 0; i < points.length; i += 1) {
        const [lon1, lat1] = points[i];
        const [lon2, lat2] = points[(i + 1) % points.length];
        total += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
    }
    return Math.abs((total * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2);
};

export const getPolygonAreaKm2 = (geojson) => {
    if (!geojson) return null;
    const coords = Array.isArray(geojson) ? geojson : geojson?.coordinates;
    if (!Array.isArray(coords) || coords.length === 0) return null;

    const first = coords[0];
    if (!Array.isArray(first) || first.length === 0) return null;

    let area = 0;
    if (typeof first[0] === 'number') {
        area = ringAreaKm2(coords);
    } else if (Array.isArray(first[0]) && typeof first[0][0] === 'number') {
        const outer = ringAreaKm2(coords[0]);
        const holes = coords.slice(1).reduce((sum, hole) => sum + ringAreaKm2(hole), 0);
        area = Math.max(0, outer - holes);
    } else if (Array.isArray(first[0]) && Array.isArray(first[0][0])) {
        area = coords.reduce((sum, poly) => {
            if (!Array.isArray(poly) || !poly.length) return sum;
            const outer = ringAreaKm2(poly[0]);
            const holes = poly.slice(1).reduce((hSum, hole) => hSum + ringAreaKm2(hole), 0);
            return sum + Math.max(0, outer - holes);
        }, 0);
    } else {
        return null;
    }

    return area > 0 ? Math.round(area * 1000) / 1000 : null;
};
