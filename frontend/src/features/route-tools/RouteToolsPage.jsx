import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bus, Compass, Filter, Footprints, MapPin, Search, Sparkles } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { publicApi } from '../../services/api.js';

const modes = {
  '/compare': { title: 'Route comparison', subtitle: 'Compare scheduled route coverage, distance, and available demand estimates.', icon: Filter },
  '/recommend/route': { title: 'Crowd-aware route planner', subtitle: 'Find scheduled trips that serve your origin and destination in order.', icon: Sparkles },
  '/recommend/boarding': { title: 'Smart boarding', subtitle: 'Choose a nearby stop using stop coordinates and available crowd estimates.', icon: Compass },
};
const rowsOf = (data) => data?.items || [];
const km = (a, b) => {
  const rad = (v) => v * Math.PI / 180;
  const dLat = rad(b.latitude - a.latitude); const dLon = rad(b.longitude - a.longitude);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
};
function StopPicker({ label, value, onChange }) {
  const [query, setQuery] = useState(''); const [results, setResults] = useState([]); const [busy, setBusy] = useState(false); const [searchError, setSearchError] = useState('');
  useEffect(() => {
    let active = true;
    if (query.trim().length < 2) { setResults([]); setSearchError(''); return () => { active = false; }; }
    const timer = setTimeout(async () => {
      setBusy(true); setSearchError('');
      try { const data = await publicApi.getTransitStops({ search: query.trim(), page: 1, page_size: 12 }); if (active) setResults(rowsOf(data)); }
      catch (error) { if (active) { setResults([]); setSearchError(error.message || 'Could not load transit stops.'); } }
      finally { if (active) setBusy(false); }
    }, 220);
    return () => { active = false; clearTimeout(timer); };
  }, [query]);
  return <label className="route-tool-picker">{label}{value ? <span className="route-tool-selected">{value.stop_name}<button type="button" onClick={() => { onChange(null); setQuery(''); }}>Change</button></span> : <><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Type a stop name" autoComplete="off" /><small>{busy ? 'Searching stops…' : searchError || 'Type at least two letters to search the imported stop directory'}</small>{results.length > 0 && <div className="route-tool-suggestions">{results.map((stop) => <button type="button" key={stop.id} onClick={() => { onChange(stop); setQuery(''); setResults([]); }}>{stop.stop_name}</button>)}</div>}</>}</label>;
}

function useCrowdDataset() {
  const [records, setRecords] = useState([]);
  useEffect(() => { import('../../data/crowdDataset.js').then(({ crowdDataset }) => setRecords(crowdDataset)); }, []);
  const byStop = useMemo(() => {
    const map = new Map();
    records.forEach((row) => { const key = String(row.bus_stop || '').trim().toLowerCase(); if (!key) return; const list = map.get(key) || []; list.push(Number(row.occupancy)); map.set(key, list); });
    return (name) => { const values = map.get(String(name || '').trim().toLowerCase()); return values?.length ? values.reduce((a, b) => a + b, 0) / values.length : null; };
  }, [records]);
  const byRoute = useMemo(() => {
    const map = new Map();
    records.forEach((row) => { const key = String(row.route || '').trim().toLowerCase(); if (!key) return; const list = map.get(key) || []; list.push(Number(row.occupancy)); map.set(key, list); });
    return (name) => { const values = map.get(String(name || '').trim().toLowerCase()); return values?.length ? values.reduce((a, b) => a + b, 0) / values.length : null; };
  }, [records]);
  return { byStop, byRoute };
}

function RouteToolsPage() {
  const location = useLocation(); const admin = location.pathname.startsWith('/admin');
  const rawModePath = admin ? location.pathname.replace(/^\/admin/, '') : location.pathname;
  const modePath = ({ '/planner': '/recommend/route', '/boarding': '/recommend/boarding' })[rawModePath] || rawModePath;
  const mode = modes[modePath] || modes['/recommend/route']; const Icon = mode.icon;
  const { byStop: getCrowd, byRoute: getRouteCrowd } = useCrowdDataset();
  const [from, setFrom] = useState(null); const [to, setTo] = useState(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [journeys, setJourneys] = useState([]); const [nearby, setNearby] = useState([]);
  const [journeySearched, setJourneySearched] = useState(false); const [nearbySearched, setNearbySearched] = useState(false);
  const [routeQuery, setRouteQuery] = useState(''); const [routeMatches, setRouteMatches] = useState([]); const [selectedRoutes, setSelectedRoutes] = useState([]); const [routeSummaries, setRouteSummaries] = useState([]);
  useEffect(() => { setFrom(null); setTo(null); setJourneys([]); setNearby([]); setJourneySearched(false); setNearbySearched(false); setError(''); setSelectedRoutes([]); setRouteQuery(''); }, [modePath]);
  useEffect(() => {
    let active = true; const term = routeQuery.trim();
    if (term.length < 1) { setRouteMatches([]); return () => { active = false; }; }
    const timer = setTimeout(async () => { try { const data = await publicApi.getTransitRoutes({ search: term, page: 1, page_size: 15 }); if (active) setRouteMatches(rowsOf(data)); } catch { if (active) setRouteMatches([]); } }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [routeQuery]);
  const searchJourneys = async () => {
    setBusy(true); setError(''); setJourneys([]); setJourneySearched(true);
    try { const data = await publicApi.getJourneyOptions(from.id, to.id); setJourneys(rowsOf(data)); }
    catch (e) { setError(e.message || 'Could not calculate scheduled route options.'); }
    finally { setBusy(false); }
  };
  const findNearby = async () => {
    setBusy(true); setError(''); setNearby([]); setNearbySearched(true);
    try { const data = await publicApi.getNearbyTransitStops(from.id, 25); setNearby(rowsOf(data)); }
    catch (e) { setError(e.message || 'Could not load nearby stops.'); }
    finally { setBusy(false); }
  };
  const toggleRoute = (route) => setSelectedRoutes((items) => items.some((item) => item.id === route.id) ? items.filter((item) => item.id !== route.id) : items.length < 3 ? [...items, route] : items);
  useEffect(() => {
    let active = true;
    if (modePath !== '/compare' || !selectedRoutes.length) { setRouteSummaries([]); return () => { active = false; }; }
    Promise.all(selectedRoutes.map(async (route) => {
      const detail = await publicApi.getTransitRoute(route.id, { pattern_page: 1, pattern_page_size: 1 });
      const stops = detail.patterns?.[0]?.stops || [];
      const distance = stops.slice(1).reduce((sum, stop, i) => sum + (Number.isFinite(Number(stop.latitude)) && Number.isFinite(Number(stops[i].latitude)) ? km(stops[i], stop) : 0), 0);
      const demand = stops.map((stop) => getCrowd(stop.name)).filter((value) => value != null);
      return { route, stops: stops.length, distance, demand: demand.length ? demand.reduce((a, b) => a + b, 0) / demand.length : null };
    })).then((items) => { if (active) setRouteSummaries(items); }).catch((e) => { if (active) setError(e.message || 'Could not load route details.'); });
    return () => { active = false; };
  }, [selectedRoutes, modePath, getCrowd]);
  const rankedNearby = useMemo(() => [...nearby].map((stop) => ({ ...stop, crowd: getCrowd(stop.stop_name) })).sort((a, b) => (a.crowd ?? 101) - (b.crowd ?? 101) || a.distance_km - b.distance_km), [nearby, getCrowd]);
  const rankedJourneys = useMemo(() => [...journeys].map((journey) => ({ ...journey, crowd: getRouteCrowd(journey.route_short_name) })).sort((a, b) => (a.crowd ?? 101) - (b.crowd ?? 101) || a.stop_count - b.stop_count), [journeys, getRouteCrowd]);

  return <div className={admin ? 'admin-feature-page route-tools-page' : 'public-feature-page route-tools-page'}>
    {!admin && <div className="page-breadcrumb"><Link to="/">Home</Link><span>/</span><span>{mode.title}</span></div>}
    <section className={admin ? 'admin-feature-intro' : 'public-feature-heading'}><div><span className="eyebrow"><Icon size={14} /> {mode.title}</span><h2>{mode.title}</h2><p>{mode.subtitle}</p></div><span className="feature-live-pill"><MapPin size={14} /> GTFS stop coordinates</span></section>
    {modePath === '/compare' ? <>
      <div className="route-tool-search"><label>Find a route<input value={routeQuery} onChange={(event) => setRouteQuery(event.target.value)} placeholder="Route number or name" /></label><span>Select up to three routes to compare.</span></div>
      {!!routeMatches.length && <div className="route-tool-matches">{routeMatches.map((route) => <button type="button" key={route.id} className={selectedRoutes.some((item) => item.id === route.id) ? 'selected' : ''} onClick={() => toggleRoute(route)}>{route.route_short_name || route.id} · {route.route_long_name || 'Unnamed route'}{selectedRoutes.some((item) => item.id === route.id) ? ' ✓' : ' +'}</button>)}</div>}
      {!!routeSummaries.length && <div className="route-tool-results comparison-grid">{routeSummaries.map(({ route, stops, distance, demand }) => <article className="card" key={route.id}><h3>{route.route_short_name || route.id}</h3><p>{route.route_long_name}</p><dl><dt>Stops in sample trip</dt><dd>{stops}</dd><dt>Coordinate distance</dt><dd>{distance.toFixed(1)} km</dd><dt>Sample crowd estimate</dt><dd>{demand == null ? 'No matching sample' : `${demand.toFixed(0)}% · synthetic dataset`}</dd></dl></article>)}</div>}
      {!selectedRoutes.length && <p className="route-tool-note">Route length is estimated from the ordered GTFS stop coordinates. Crowd estimates are shown only where the supplied synthetic dataset matches a stop name.</p>}
    </> : <>
      <div className="feature-controls planner-controls route-tool-controls"><StopPicker label={modePath === '/recommend/boarding' ? 'Choose a boarding area' : 'From stop'} value={from} onChange={(stop) => { setFrom(stop); setJourneys([]); setNearby([]); setJourneySearched(false); setNearbySearched(false); }} />{modePath === '/recommend/route' && <><ArrowRight size={17} /><StopPicker label="To stop" value={to} onChange={(stop) => { setTo(stop); setJourneys([]); setJourneySearched(false); }} /></>}
        <button className="btn btn-primary" disabled={busy || !from || (modePath === '/recommend/route' && (!to || from.id === to.id))} onClick={modePath === '/recommend/boarding' ? findNearby : searchJourneys}>{modePath === '/recommend/boarding' ? <Compass size={15} /> : <Search size={15} />}{busy ? 'Finding…' : modePath === '/recommend/boarding' ? 'Find nearby stops' : 'Find route options'}</button></div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {modePath === '/recommend/route' && journeys.length > 0 && <div className="card route-tool-results"><h3 className="card-title">Scheduled direct routes</h3>{rankedJourneys.map((journey, i) => <article className="route-tool-row" key={`${journey.route_id}-${journey.departure_time}-${i}`}><Bus size={18} /><div><strong>Route {journey.route_short_name || journey.route_id}</strong><span>{journey.route_long_name} {journey.headsign ? `· ${journey.headsign}` : ''}</span></div><span>{journey.stop_count} stops</span><span>{journey.crowd == null ? 'No sample' : `${journey.crowd.toFixed(0)}% synthetic sample`}</span><span>{journey.departure_time || '—'} → {journey.arrival_time || '—'}</span></article>)}<p className="route-tool-note">Trips serving both selected stops in order are ranked by the supplied synthetic route crowd sample where available, then fewer stops. Schedule times may not be live.</p></div>}
      {modePath === '/recommend/route' && journeySearched && !busy && journeys.length === 0 && from && to && from.id !== to.id && !error && <div className="card"><p>No direct scheduled trip serves both stops in that order. Try nearby stops or another destination.</p></div>}
      {modePath === '/recommend/boarding' && rankedNearby.length > 0 && <div className="card route-tool-results"><h3 className="card-title">Nearby boarding options</h3>{rankedNearby.map((stop) => <article className="route-tool-row" key={stop.id}><Footprints size={18} /><div><strong>{stop.stop_name}</strong><span>{stop.distance_km.toFixed(2)} km away</span></div><span>{stop.crowd == null ? 'No sample' : `${stop.crowd.toFixed(0)}% sample crowd`}</span><span>{stop.crowd == null ? 'Distance ranked' : 'Synthetic crowd data'}</span></article>)}<p className="route-tool-note">Nearby stops are ordered by the sample crowd level when available, then distance. The crowd CSV is synthetic and is not a live occupancy feed.</p></div>}
      {modePath === '/recommend/boarding' && nearbySearched && !busy && nearby.length === 0 && from && !error && <div className="card"><p>No nearby stops with coordinates were found for this boarding area.</p></div>}
    </>}
    {admin && <p className="route-tool-note">Source: active imported GTFS feed. Schedule and crowd estimates include the limitations described above.</p>}
  </div>;
}
export default RouteToolsPage;
