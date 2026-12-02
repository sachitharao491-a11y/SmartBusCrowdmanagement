import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Activity, AlertTriangle, LoaderCircle, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { publicApi } from '../../services/api.js';
import './crowd-heatmap.css';

const CENTER = [12.9716, 77.5946];
const PAGE_LIMIT = 100;
const normalize = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const areaMatchesStop = (stopName, areaName) => {
  const stop = normalize(stopName); const area = normalize(areaName);
  const stopBase = stop.endsWith('a') ? stop.slice(0, -1) : stop;
  const areaBase = area.endsWith('a') ? area.slice(0, -1) : area;
  return stop === area || stop.includes(area) || area.includes(stop) || stopBase.includes(areaBase);
};
const crowdColor = (percent) => percent >= 90 ? '#b42318' : percent >= 75 ? '#ea580c' : percent >= 50 ? '#f59e0b' : '#2563eb';

function PublicHeatmapPage() {
  const mapElement = useRef(null); const mapRef = useRef(null); const markerLayerRef = useRef(null);
  const [records, setRecords] = useState([]); const [stopsByArea, setStopsByArea] = useState({});
  const [dataLoading, setDataLoading] = useState(true); const [stopsLoading, setStopsLoading] = useState(false);
  const [error, setError] = useState(''); const [day, setDay] = useState('All days'); const [hour, setHour] = useState('All hours');
  const [tilesUnavailable, setTilesUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    import('../../data/crowdDataset.js')
      .then(({ crowdDataset }) => { if (active) setRecords(crowdDataset); })
      .catch(() => { if (active) setError('The demonstration crowd dataset could not be loaded.'); })
      .finally(() => { if (active) setDataLoading(false); });
    return () => { active = false; };
  }, []);

  const areas = useMemo(() => [...new Set(records.map((row) => row.bus_stop).filter(Boolean))].sort(), [records]);
  const days = useMemo(() => [...new Set(records.map((row) => row.day_of_week).filter(Boolean))].sort(), [records]);
  const hours = useMemo(() => [...new Set(records.map((row) => row.hour).filter(Number.isFinite))].sort((a, b) => a - b), [records]);

  useEffect(() => {
    if (!areas.length) return undefined;
    let active = true;
    setStopsLoading(true); setError('');
    Promise.all(areas.map(async (area) => {
      const result = await publicApi.getTransitStops({ search: area, page: 1, page_size: PAGE_LIMIT });
      return [area, (result.items || []).filter((stop) => areaMatchesStop(stop.stop_name, area)
        && Number.isFinite(Number(stop.latitude)) && Number.isFinite(Number(stop.longitude))
        && Number(stop.latitude) >= 12.2 && Number(stop.latitude) <= 13.8
        && Number(stop.longitude) >= 76.8 && Number(stop.longitude) <= 78.2)];
    })).then((entries) => { if (active) setStopsByArea(Object.fromEntries(entries)); })
      .catch((requestError) => { if (active) setError(requestError.message || 'Could not load stop coordinates from the active transit feed.'); })
      .finally(() => { if (active) setStopsLoading(false); });
    return () => { active = false; };
  }, [areas]);

  const visibleRecords = useMemo(() => records.filter((row) => (day === 'All days' || row.day_of_week === day)
    && (hour === 'All hours' || row.hour === Number(hour))), [records, day, hour]);
  const areaPoints = useMemo(() => areas.flatMap((area) => {
    const crowdRows = visibleRecords.filter((row) => row.bus_stop === area);
    const stops = stopsByArea[area] || [];
    if (!crowdRows.length || !stops.length) return [];
    const occupancy = crowdRows.reduce((sum, row) => sum + Number(row.occupancy || 0), 0) / crowdRows.length;
    const groups = new Map();
    stops.forEach((stop) => {
      const key = `${Number(stop.latitude).toFixed(3)},${Number(stop.longitude).toFixed(3)}`;
      const group = groups.get(key) || { latitude: 0, longitude: 0, count: 0 };
      group.latitude += Number(stop.latitude); group.longitude += Number(stop.longitude); group.count += 1; groups.set(key, group);
    });
    return [...groups.values()].map((group) => ({ area, occupancy, matchedStops: stops.length, latitude: group.latitude / group.count, longitude: group.longitude / group.count }));
  }), [areas, visibleRecords, stopsByArea]);
  const meanOccupancy = visibleRecords.length ? visibleRecords.reduce((sum, row) => sum + Number(row.occupancy || 0), 0) / visibleRecords.length : 0;
  const mappedAreas = [...new Set(areaPoints.map((point) => point.area))];

  useEffect(() => {
    if (!mapElement.current || mapRef.current) return undefined;
    const map = L.map(mapElement.current, { scrollWheelZoom: true }).setView(CENTER, 11);
    const tiles = L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    tiles.on('tileerror', () => setTilesUnavailable(true));
    tiles.on('load', () => setTilesUnavailable(false));
    markerLayerRef.current = L.layerGroup().addTo(map); mapRef.current = map;
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 100);
    return () => { window.clearTimeout(resizeTimer); map.remove(); mapRef.current = null; markerLayerRef.current = null; };
  }, []);

  useEffect(() => {
    const layer = markerLayerRef.current; const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    const markers = areaPoints.map((point) => L.circleMarker([point.latitude, point.longitude], {
      radius: 7 + Math.min(7, point.occupancy / 15), color: '#fff', weight: 1.5,
      fillColor: crowdColor(point.occupancy), fillOpacity: 0.78,
    }).bindPopup(`<strong>${point.area}</strong><br/>Sample crowd: ${point.occupancy.toFixed(1)}%<br/>Matched feed stops: ${point.matchedStops}<br/><small>Synthetic demonstration estimate</small>`));
    markers.forEach((marker) => marker.addTo(layer));
    if (markers.length) map.fitBounds(L.featureGroup(markers).getBounds().pad(0.12), { maxZoom: 13 });
    else map.setView(CENTER, 11);
  }, [areaPoints]);

  return <div className="public-feature-page public-heatmap-page">
    <div className="page-breadcrumb"><Link to="/">Home</Link><span>/</span><span>Crowd heatmap</span></div>
    <section className="public-feature-heading"><div><span className="eyebrow">Crowd intensity</span><h1>Crowd heatmap</h1><p>Explore stop areas on the map with the supplied demonstration crowd sample.</p></div><span className="heatmap-data-pill"><Activity size={14} /> Synthetic sample</span></section>
    <section className="heatmap-filters" aria-label="Crowd sample filters">
      <label>Day<select value={day} onChange={(event) => setDay(event.target.value)}><option>All days</option>{days.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Hour<select value={hour} onChange={(event) => setHour(event.target.value)}><option>All hours</option>{hours.map((item) => <option key={item} value={item}>{String(item).padStart(2, '0')}:00</option>)}</select></label>
      <div className="heatmap-kpi"><MapPin size={16} /><strong>{mappedAreas.length}</strong><span>areas mapped</span></div>
      <div className="heatmap-kpi"><Activity size={16} /><strong>{meanOccupancy.toFixed(1)}%</strong><span>sample average</span></div>
    </section>
    {(error || tilesUnavailable) && <div className={`heatmap-alert ${error ? 'is-error' : ''}`} role={error ? 'alert' : 'status'}><AlertTriangle size={16} />{error || 'Street map tiles are unavailable; crowd markers remain visible.'}</div>}
    <div className="heatmap-map-shell"><div ref={mapElement} className="public-heatmap-map" aria-label="Map of stops colored by synthetic sample crowd level" />
      {(dataLoading || stopsLoading) && <div className="heatmap-loading"><LoaderCircle size={17} className="heatmap-spinner" />{dataLoading ? 'Loading crowd sample…' : 'Matching sample areas to stop coordinates…'}</div>}
      <div className="heatmap-legend"><strong>Sample crowd level</strong><span><i style={{ background: '#2563eb' }} />Low</span><span><i style={{ background: '#f59e0b' }} />Moderate</span><span><i style={{ background: '#ea580c' }} />High</span><span><i style={{ background: '#b42318' }} />Over 90%</span></div>
    </div>
    <p className="heatmap-disclaimer">Crowd values are simulated and are not live passenger counts. Areas without a matching stop name and coordinate in the imported feed are omitted. Map circles show matching stop locations and their area’s sample average.</p>
    {!dataLoading && !stopsLoading && !error && !areaPoints.length && <div className="card heatmap-empty">No sample areas could be matched to stops in the active feed. Confirm that a GTFS feed with Bengaluru stop coordinates is active.</div>}
  </div>;
}

export default PublicHeatmapPage;
