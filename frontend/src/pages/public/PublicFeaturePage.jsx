import React, { useState } from 'react';
import { ArrowRight, Compass, Info, Map, Navigation, Search, ShieldCheck, Sparkles, Users, Wifi } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { EmptyState, LoadingSpinner } from '../../components/common/StatusStates.jsx';

const pageConfig = {
  '/tracking': ['Live fleet positions', 'See buses on the map', 'Live GPS positions are shown only when an authorized location feed is connected.', Navigation],
  '/live-map': ['Live fleet positions', 'See buses on the map', 'Live GPS positions are shown only when an authorized location feed is connected.', Navigation],
  '/stops/crowd': ['Stop crowd monitor', 'How busy is each stop?', 'Stop-level crowd data will appear when passenger events include stop identifiers.', Users],
  '/recommend/boarding': ['Smart boarding', 'Choose a calmer place to board', 'Recommendations require live locations, schedules, and stop-level occupancy.', Compass],
  '/recommend/route': ['Crowd-aware route planner', 'Find a more comfortable route', 'Route recommendations require schedules and validated occupancy history.', Sparkles],
  '/compare': ['Route comparison', 'Compare routes side by side', 'Comparison results require route frequency and occupancy history.', Sparkles],
  '/heatmap': ['Crowd intensity', 'See busy areas at a glance', 'Heatmaps require time-stamped stop or route occupancy records.', Map],
  '/predictions': ['Crowd outlook', 'Plan around expected demand', 'Predictions require validated historical occupancy records.', Sparkles],
};

function crowdInfo(value) {
  if (value > 90) return ['Overcrowded', 'crowd-over'];
  if (value > 75) return ['High', 'crowd-high'];
  if (value > 50) return ['Moderate', 'crowd-moderate'];
  return ['Low', 'crowd-low'];
}

function BusTile({ bus }) {
  const percentage = Number(bus.occupancy_percentage);
  const [label, tone] = crowdInfo(percentage);
  const remaining = Number(bus.capacity) - Number(bus.current_occupancy);
  return <Link className="public-bus-tile" to={`/buses/${encodeURIComponent(bus.bus_id)}`}>
    <div className="public-bus-top"><span className="bus-number">{bus.bus_registration || bus.bus_display_name || bus.bus_id}</span><span className={`public-crowd ${tone}`}><span />{label}</span></div>
    <div className="bus-route"><strong>{Number.isFinite(percentage) ? `${Math.round(percentage)}%` : '—'}</strong><span>Current occupancy</span></div>
    <div className="public-occupancy"><div className="public-bar"><i className={tone} style={{ width: `${Math.min(100, Math.max(0, percentage || 0))}%` }} /></div><strong>{Number.isFinite(remaining) ? `${remaining}` : '—'}</strong></div>
    <div className="public-bus-meta"><span>Remaining <b>{Number.isFinite(remaining) ? `${remaining} seats` : '—'}</b></span><span>{bus.data_quality || 'Unknown freshness'}</span></div>
  </Link>;
}

function PublicFeaturePage() {
  const location = useLocation();
  const config = pageConfig[location.pathname] || pageConfig['/tracking'];
  const Icon = config[3];
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const isLiveFleet = location.pathname === '/tracking' || location.pathname === '/live-map';
  const isPlanner = location.pathname === '/recommend/boarding' || location.pathname === '/recommend/route';
  return <div className="public-feature-page">
    <div className="page-breadcrumb"><Link to="/">Home</Link><span>/</span><span>{config[1]}</span></div>
    <section className="public-feature-heading"><div><span className="eyebrow">{config[0]}</span><h1>{config[1]} <button className="help-button" aria-label={`About ${config[1]}`} title="About this feature"><Info size={15} /></button></h1><p>{config[2]}</p></div><span className="feature-live-pill"><Wifi size={14} /> Connected data only</span></section>
    {isPlanner && <div className="feature-controls planner-controls"><label>From<input value={from} onChange={(event) => setFrom(event.target.value)} placeholder="Enter starting stop" /></label><ArrowRight size={17} /><label>To<input value={to} onChange={(event) => setTo(event.target.value)} placeholder="Enter destination" /></label><button className="btn btn-primary" disabled={!from.trim() || !to.trim()}><Search size={15} /> Find options</button></div>}
    {isLiveFleet ? <div className="network-map"><div className="map-empty"><Navigation size={26} /><strong>No live bus positions available</strong><small>An authorized GPS/AVL feed is required. GTFS shapes provide scheduled geometry only.</small></div></div> : <>
      {location.pathname === '/stops/crowd' && <EmptyState title="No stop crowd data available" message="The connected occupancy records do not include stop identifiers." />}
      {!isPlanner && location.pathname !== '/stops/crowd' && <EmptyState title="No data available" message={config[2]} />}
      {isPlanner && <EmptyState title="No recommendations available" message={config[2]} />}
    </>}
    <div className="feature-source"><ShieldCheck size={15} /><span>Only connected backend records are displayed.</span></div>
  </div>;
}

export default PublicFeaturePage;
