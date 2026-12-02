import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { AlertTriangle, LoaderCircle, MapPin, Search } from 'lucide-react';
import { publicApi } from '../../services/api.js';
import './transit-network-map.css';

const PAGE_SIZE = 5000;
const BENGALURU_BOUNDS = { south: 12.2, north: 13.8, west: 76.8, east: 78.2 };
const DEFAULT_CENTER = [12.9716, 77.5946];
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function hasBengaluruCoordinates(point) {
  return Number.isFinite(point.latitude)
    && Number.isFinite(point.longitude)
    && point.latitude >= BENGALURU_BOUNDS.south
    && point.latitude <= BENGALURU_BOUNDS.north
    && point.longitude >= BENGALURU_BOUNDS.west
    && point.longitude <= BENGALURU_BOUNDS.east;
}

function popupForStop(stop) {
  const content = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = stop.stop_name || 'Unnamed stop';
  const id = document.createElement('div');
  id.textContent = `Stop ID: ${stop.id}`;
  content.append(name, id);
  return content;
}

function TransitNetworkMap() {
  const mapElement = useRef(null);
  const map = useRef(null);
  const tileLayer = useRef(null);
  const stopLayer = useRef(null);
  const routeLayer = useRef(null);
  const didInitialFit = useRef(false);
  const [stops, setStops] = useState([]);
  const [stopTotal, setStopTotal] = useState(0);
  const [stopsLoading, setStopsLoading] = useState(true);
  const [stopsError, setStopsError] = useState('');
  const [routes, setRoutes] = useState([]);
  const [routeSearch, setRouteSearch] = useState('');
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [route, setRoute] = useState(null);
  const [shape, setShape] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [tilesUnavailable, setTilesUnavailable] = useState(false);

  const visibleStops = useMemo(() => stops.filter(hasBengaluruCoordinates), [stops]);
  const selectedPattern = useMemo(
    () => route?.patterns?.find((pattern) => pattern.shape_id) || route?.patterns?.[0] || null,
    [route]
  );
  const selectedStopIds = useMemo(
    () => new Set((selectedPattern?.stops || []).map((stop) => String(stop.stop_id))),
    [selectedPattern]
  );
  const selectedStops = useMemo(
    () => visibleStops.filter((stop) => selectedStopIds.has(String(stop.id))),
    [visibleStops, selectedStopIds]
  );
  const shapePoints = useMemo(
    () => (shape?.points || []).filter(hasBengaluruCoordinates),
    [shape]
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const data = await publicApi.getTransitRoutes({ search: routeSearch.trim(), page: 1, page_size: 100 });
        if (cancelled) return;
        setRoutes(data.items || []);
        if (selectedRouteId && !(data.items || []).some((item) => item.id === selectedRouteId)) {
          setSelectedRouteId('');
        }
      } catch (error) {
        if (!cancelled) setRouteError(error.message || 'Could not load route choices.');
      }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [routeSearch]);

  useEffect(() => {
    let cancelled = false;
    async function loadStops() {
      setStopsLoading(true);
      setStopsError('');
      try {
        const firstPage = await publicApi.getTransitStops({ page: 1, page_size: PAGE_SIZE });
        const remainingPages = Array.from(
          { length: Math.max(0, (firstPage.total_pages || 1) - 1) },
          (_, index) => index + 2
        );
        const otherPages = await Promise.all(
          remainingPages.map((page) => publicApi.getTransitStops({ page, page_size: PAGE_SIZE }))
        );
        if (cancelled) return;
        setStops([...(firstPage.items || []), ...otherPages.flatMap((page) => page.items || [])]);
        setStopTotal(firstPage.total || 0);
      } catch (error) {
        if (!cancelled) setStopsError(error.message || 'Could not load GTFS stop coordinates.');
      } finally {
        if (!cancelled) setStopsLoading(false);
      }
    }
    loadStops();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!selectedRouteId) {
      setRoute(null);
      setShape(null);
      return undefined;
    }
    let cancelled = false;
    async function loadRoute() {
      setRouteLoading(true);
      setRouteError('');
      setShape(null);
      try {
        const routeData = await publicApi.getTransitRoute(selectedRouteId, { pattern_page: 1, pattern_page_size: 10 });
        if (cancelled) return;
        setRoute(routeData);
        const pattern = routeData.patterns?.find((item) => item.shape_id);
        if (pattern?.shape_id) {
          const shapeData = await publicApi.getTransitRouteShape(selectedRouteId, pattern.shape_id);
          if (!cancelled) setShape(shapeData);
        }
      } catch (error) {
        if (!cancelled) setRouteError(error.message || 'Route shape is unavailable; stop markers are still shown.');
      } finally {
        if (!cancelled) setRouteLoading(false);
      }
    }
    loadRoute();
    return () => { cancelled = true; };
  }, [selectedRouteId]);

  useEffect(() => {
    if (!mapElement.current || map.current) return undefined;
    const instance = L.map(mapElement.current, { center: DEFAULT_CENTER, zoom: 11, preferCanvas: true });
    map.current = instance;
    tileLayer.current = L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(instance);
    tileLayer.current.on('tileerror', () => setTilesUnavailable(true));
    tileLayer.current.on('tileload', () => setTilesUnavailable(false));
    stopLayer.current = new MarkerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      maxClusterRadius: 48,
      iconCreateFunction: (cluster) => L.divIcon({
        html: `<span>${cluster.getChildCount()}</span>`,
        className: 'transit-stop-cluster',
        iconSize: L.point(38, 38),
      }),
    }).addTo(instance);
    routeLayer.current = L.layerGroup().addTo(instance);
    const resizeObserver = new ResizeObserver(() => instance.invalidateSize());
    resizeObserver.observe(mapElement.current);
    return () => {
      resizeObserver.disconnect();
      instance.remove();
      map.current = null;
      tileLayer.current = null;
      stopLayer.current = null;
      routeLayer.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current || !stopLayer.current) return;
    stopLayer.current.clearLayers();
    const markers = visibleStops.map((stop) => L.marker([stop.latitude, stop.longitude], {
      icon: L.divIcon({
        className: selectedStopIds.has(String(stop.id)) ? 'transit-stop-marker selected' : 'transit-stop-marker',
        html: '',
        iconSize: [12, 12],
        iconAnchor: [6, 6],
      }),
        title: stop.stop_name || `Stop ${stop.id}`,
        keyboard: true,
    }).bindPopup(popupForStop(stop)));
    stopLayer.current.addLayers(markers);
    if (!didInitialFit.current && visibleStops.length) {
      const bounds = L.latLngBounds(visibleStops.map((stop) => [stop.latitude, stop.longitude]));
      map.current.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 });
      didInitialFit.current = true;
    }
  }, [visibleStops, selectedStopIds]);

  useEffect(() => {
    if (!map.current || !routeLayer.current) return;
    routeLayer.current.clearLayers();
    const routeCoordinates = shapePoints.map((point) => [point.latitude, point.longitude]);
    if (routeCoordinates.length > 1) {
      L.polyline(routeCoordinates, { color: '#2459d3', weight: 4, opacity: 0.9 }).addTo(routeLayer.current);
    }
    selectedStops.forEach((stop) => {
      L.circleMarker([stop.latitude, stop.longitude], {
        radius: 5,
        color: '#fff',
        weight: 2,
        fillColor: '#e26332',
        fillOpacity: 1,
      }).bindPopup(popupForStop(stop)).addTo(routeLayer.current);
    });
    const bounds = routeCoordinates.length
      ? L.latLngBounds(routeCoordinates)
      : selectedStops.length ? L.latLngBounds(selectedStops.map((stop) => [stop.latitude, stop.longitude])) : null;
    if (bounds?.isValid()) map.current.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
  }, [shapePoints, selectedStops]);

  const chosenRoute = routes.find((item) => item.id === selectedRouteId);

  return (
    <section className="transit-map-page">
      <header className="transit-map-header">
        <div>
          <span className="eyebrow">GTFS network map</span>
          <h1>Bengaluru bus stops</h1>
          <p>Explore imported stop coordinates on a street map. Select a route to highlight its available feed shape and stops.</p>
        </div>
        <div className="transit-map-count"><MapPin size={17} /><strong>{visibleStops.length.toLocaleString()}</strong><span>stops on map</span></div>
      </header>

      <div className="transit-map-toolbar">
        <label className="transit-route-search"><Search size={16} /><input value={routeSearch} onChange={(event) => setRouteSearch(event.target.value)} placeholder="Search routes by number or name" aria-label="Search routes by number or name" /></label>
        <label className="transit-route-select"><span>Highlight route</span><select value={selectedRouteId} onChange={(event) => setSelectedRouteId(event.target.value)}>
          <option value="">All Bengaluru stops</option>
          {routes.map((item) => <option key={item.id} value={item.id}>{item.route_short_name || item.id} · {item.route_long_name || 'Unnamed route'}</option>)}
        </select></label>
        {stopsLoading && <span className="transit-map-status"><LoaderCircle size={15} className="transit-map-spinner" /> Loading stop coordinates…</span>}
        {!stopsLoading && <span className="transit-map-status">{visibleStops.length.toLocaleString()} of {stopTotal.toLocaleString()} feed stops have coordinates in the Bengaluru map area.</span>}
      </div>

      {stopsError && <div className="transit-map-alert" role="alert"><AlertTriangle size={16} />{stopsError}</div>}
      {tilesUnavailable && <div className="transit-map-alert" role="status"><AlertTriangle size={16} />Street-map tiles are unavailable. Stop coordinates remain visible; check your internet connection or tile provider configuration.</div>}
      {routeError && <p className="transit-map-note" role="status">{routeError}</p>}
      {chosenRoute && <p className="transit-map-note">Selected: <strong>{chosenRoute.route_short_name || chosenRoute.id}</strong> · {chosenRoute.route_long_name || 'Unnamed route'}{routeLoading ? ' · loading route geometry…' : shapePoints.length > 1 ? ' · blue line shows the feed shape' : ' · no route shape is available; selected stops are highlighted'}</p>}

      <div className="transit-map-frame">
        <div className="transit-map-canvas" ref={mapElement} role="application" aria-label="Interactive Bengaluru bus stop map" />
        {stopsLoading && <div className="transit-map-loading"><LoaderCircle size={20} className="transit-map-spinner" /> Loading map stops</div>}
      </div>
      <footer className="transit-map-footer">
        <span>Map tiles © OpenStreetMap contributors</span>
        <span>GTFS schedule and stop geometry · no live bus locations</span>
      </footer>
    </section>
  );
}

export default TransitNetworkMap;
