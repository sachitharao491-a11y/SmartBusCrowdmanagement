import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowDown, ArrowUp, CheckCircle2, Download, FileUp, MapPin, Radio, RefreshCw, ShieldAlert, TrendingUp } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { adminApi, publicApi } from '../../services/api.js';
import { useApi, useAutoRefresh } from '../../hooks/useApi.js';
import { EmptyState, ErrorState, LoadingSpinner } from '../../components/common/StatusStates.jsx';
import { getCrowdInfo } from '../../utils/helpers.js';

const rowsOf = (result) => Array.isArray(result) ? result : (result?.items || []);
const percent = (value) => Number.isFinite(Number(value)) ? `${Number(value).toFixed(1)}%` : '—';
const nameOf = (bus) => bus?.display_name || bus?.fleet_number || bus?.registration_number || 'Unknown bus';
const toCsv = (rows, fileName) => {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]);
  const escape = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const csv = [columns.map(escape).join(','), ...rows.map((row) => columns.map((column) => escape(row[column])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = fileName; anchor.click(); URL.revokeObjectURL(url);
};
const toHourlyCounts = (events) => Object.values((events || []).reduce((groups, event) => {
  const hour = event.hour || 'Unknown';
  if (!groups[hour]) groups[hour] = { hour, ENTRY: 0, EXIT: 0 };
  groups[hour][event.event_type] = Number(event.count || 0);
  return groups;
}, {}));

function Metric({ label, value, note, icon: Icon = Activity }) {
  return <article className="admin-metric"><span className="admin-metric-icon"><Icon size={17} /></span><small>{label}</small><strong>{value}</strong>{note && <span>{note}</span>}</article>;
}

function AdminLivePage() {
  const [layout, setLayout] = useState('table');
  const [query, setQuery] = useState('');
  const { data: snapshots, loading, error, refetch } = useAutoRefresh(() => adminApi.getSnapshots(), 15000);
  const { data: buses } = useApi(() => adminApi.getBuses({ page_size: 100 }));
  const { data: assignments } = useApi(() => adminApi.getAssignments({ page_size: 100 }));
  const { data: routes } = useApi(() => adminApi.getRoutes({ page_size: 100 }));
  const busById = Object.fromEntries(rowsOf(buses).map((bus) => [bus.id, bus]));
  const routeNames = Object.fromEntries(rowsOf(routes).map((route) => [route.id, route.route_number]));
  const routeByBus = Object.fromEntries(rowsOf(assignments).filter((assignment) => assignment.is_active).map((assignment) => [assignment.bus_id, routeNames[assignment.route_id] || assignment.route_id]));
  const items = (snapshots || []).map((snapshot) => ({ ...snapshot, bus: busById[snapshot.bus_id] })).filter((snapshot) => `${nameOf(snapshot.bus)} ${routeByBus[snapshot.bus_id] || ''}`.toLowerCase().includes(query.toLowerCase()));
  if (loading && !snapshots) return <LoadingSpinner message="Loading current fleet occupancy…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  const exportRows = items.map((item) => ({ bus: nameOf(item.bus), route: routeByBus[item.bus_id] || '', passengers: item.current_occupancy, capacity: item.capacity, occupancy: item.occupancy_percentage, status: item.data_quality, last_update: item.updated_at }));
  return <div className="admin-feature-page">
    <section className="admin-filterbar"><label className="admin-filter-search">Search fleet<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Bus number or route" /></label><div className="admin-view-switch"><button className={layout === 'table' ? 'active' : ''} onClick={() => setLayout('table')}>Table</button><button className={layout === 'cards' ? 'active' : ''} onClick={() => setLayout('cards')}>Cards</button></div><button className="btn btn-secondary" onClick={() => refetch()}><RefreshCw size={14} /> Refresh</button><button className="btn btn-secondary" onClick={() => toCsv(exportRows, 'live-fleet.csv')}><Download size={14} /> Export</button></section>
    <div className="admin-metric-grid"><Metric label="Buses in view" value={items.length} icon={Activity} /><Metric label="Over 90% capacity" value={items.filter((item) => Number(item.occupancy_percentage) > 90).length} icon={ShieldAlert} /><Metric label="Sensor reporting" value={items.filter((item) => ['LIVE', 'DELAYED'].includes(item.data_quality)).length} note="Live or delayed data" icon={Radio} /><Metric label="No current data" value={items.filter((item) => item.data_quality === 'UNAVAILABLE').length} icon={CheckCircle2} /></div>
    {!items.length ? <EmptyState title="No fleet snapshots" message="Occupancy snapshots will appear when active buses report passenger counts." /> : layout === 'table' ? <div className="card"><div className="table-container"><table className="table"><thead><tr><th>Bus no.</th><th>Route</th><th>Onboard / capacity</th><th>Occupancy</th><th>Remaining</th><th>Crowd level</th><th>Sensor</th><th>Last update</th></tr></thead><tbody>{items.map((item) => { const crowd = getCrowdInfo(item.crowd_level); const value = Number(item.occupancy_percentage) || 0; return <tr key={item.id}><td><strong>{nameOf(item.bus)}</strong></td><td>{routeByBus[item.bus_id] || 'Unassigned'}</td><td>{item.current_occupancy} / {item.capacity}</td><td><span className="inline-occupancy"><i style={{ width: `${Math.min(value, 100)}%` }} />{percent(value)}</span></td><td>{Math.max(0, item.capacity - item.current_occupancy)}</td><td><span className={`badge ${crowd.className}`}>{crowd.label}</span></td><td><span className={`badge badge-${String(item.data_quality).toLowerCase()}`}>{item.data_quality}</span></td><td>{item.updated_at ? new Date(item.updated_at).toLocaleString() : '—'}</td></tr>; })}</tbody></table></div><p className="table-source">Source: occupancy snapshots · refreshes every 15 seconds</p></div> : <div className="admin-live-grid">{items.map((item) => { const crowd = getCrowdInfo(item.crowd_level); return <article className="card live-bus-card" key={item.id}><div><strong>{nameOf(item.bus)}</strong><span>{routeByBus[item.bus_id] || 'Route unassigned'}</span></div><span className={`badge ${crowd.className}`}>{crowd.label}</span><b>{percent(item.occupancy_percentage)}</b><div className="occupancy-bar"><div className="occupancy-bar-fill" style={{ width: `${Math.min(Number(item.occupancy_percentage) || 0, 100)}%`, background: 'var(--color-primary)' }} /></div><small>{item.current_occupancy} of {item.capacity} passengers · {item.data_quality}</small></article>; })}</div>}
  </div>;
}

function RouteMappingPage() {
  const { data: systemRoutes, loading: routesLoading, error: routesError, refetch: refetchRoutes } = useApi(() => adminApi.getRoutes({ page_size: 100 }));
  const { data: sourceRoutes, loading: sourceLoading, error: sourceError, refetch: refetchSource } = useApi(() => publicApi.getTransitRoutes({ page_size: 100 }));
  const internal = rowsOf(systemRoutes); const external = rowsOf(sourceRoutes);
  const normalize = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const mapping = external.map((source) => {
    const short = normalize(source.route_short_name); const long = normalize(source.route_long_name);
    const match = internal.find((route) => normalize(route.route_number) === short || normalize(route.route_number) === long || normalize(route.name) === long);
    return { source, match, status: match ? 'Matched' : internal.length && (short || long) && internal.some((route) => normalize(route.name).includes(short) || long.includes(normalize(route.route_number))) ? 'Partial' : 'Unmatched' };
  });
  const loading = routesLoading || sourceLoading; const error = routesError || sourceError;
  return <div className="admin-feature-page"><section className="admin-feature-intro"><div><h2>Transit feed to system route comparison</h2><p>Suggested matches compare route names and numbers from the active imported feed with system routes.</p></div><button className="btn btn-secondary" onClick={() => { refetchRoutes(); refetchSource(); }}><RefreshCw size={14} /> Refresh sources</button></section>
    {loading ? <LoadingSpinner /> : error ? <ErrorState message={error} onRetry={() => { refetchRoutes(); refetchSource(); }} /> : <><div className="admin-metric-grid"><Metric label="Source routes" value={external.length} icon={MapPin} /><Metric label="Matched" value={mapping.filter((row) => row.status === 'Matched').length} icon={CheckCircle2} /><Metric label="Partial" value={mapping.filter((row) => row.status === 'Partial').length} icon={Activity} /><Metric label="Unmatched" value={mapping.filter((row) => row.status === 'Unmatched').length} icon={ShieldAlert} /></div><div className="card"><div className="table-container"><table className="table"><thead><tr><th>BMTC source route</th><th>Feed route name</th><th>System route</th><th>Match status</th></tr></thead><tbody>{mapping.map(({ source, match, status }) => <tr key={source.id}><td><strong>{source.route_short_name || source.id}</strong></td><td>{source.route_long_name || '—'}</td><td>{match ? `${match.route_number} · ${match.name}` : 'No suggested match'}</td><td><span className={`admin-match-badge ${status.toLowerCase()}`}>{status}</span></td></tr>)}</tbody></table></div><p className="table-source">Source: active transit feed and internal route registry. Suggestions are based on exact or partial name matches.</p></div></>}
  </div>;
}

function IntegrityPage() {
  const { data: events, loading: eventsLoading, error: eventsError, refetch: refetchEvents } = useApi(() => adminApi.getEvents({ page_size: 200 }));
  const { data: snapshots, loading: snapshotsLoading, error: snapshotsError, refetch: refetchSnapshots } = useApi(() => adminApi.getSnapshots());
  const items = rowsOf(events); const snapshotItems = rowsOf(snapshots);
  const duplicateEvents = items.filter((event) => event.processing_status === 'duplicate'); const rejectedEvents = items.filter((event) => event.processing_status === 'rejected');
  const overCapacity = snapshotItems.filter((item) => Number(item.current_occupancy) > Number(item.capacity));
  const stale = snapshotItems.filter((item) => ['STALE', 'UNAVAILABLE'].includes(item.data_quality));
  const loading = eventsLoading || snapshotsLoading; const error = eventsError || snapshotsError;
  return <div className="admin-feature-page"><section className="admin-feature-intro"><div><h2>Validation checks on received data</h2><p>Checks below use the latest 200 received events and current occupancy snapshots.</p></div><button className="btn btn-secondary" onClick={() => { refetchEvents(); refetchSnapshots(); }}><RefreshCw size={14} /> Refresh checks</button></section>
    {loading ? <LoadingSpinner /> : error ? <ErrorState message={error} onRetry={() => { refetchEvents(); refetchSnapshots(); }} /> : <><div className="integrity-grid">{[
      { label: 'Rejected events', count: rejectedEvents.length, detail: 'Sensor events rejected by validation', rows: rejectedEvents },
      { label: 'Duplicate events', count: duplicateEvents.length, detail: 'Repeated event identifiers', rows: duplicateEvents },
      { label: 'Occupancy over capacity', count: overCapacity.length, detail: 'Snapshots above registered bus capacity', rows: overCapacity },
      { label: 'Stale or unavailable', count: stale.length, detail: 'Buses without a current sensor report', rows: stale },
    ].map((check) => <article className={`integrity-card ${check.count ? 'has-issues' : 'is-clear'}`} key={check.label}><div className="integrity-card-top"><span>{check.count ? <ShieldAlert size={17} /> : <CheckCircle2 size={17} />}</span><strong>{check.count ? 'Review needed' : 'No issues found'}</strong></div><b>{check.count}</b><h3>{check.label}</h3><p>{check.detail}</p></article>)}</div><div className="card integrity-detail"><h3 className="card-title">Event validation detail</h3>{!rejectedEvents.length && !duplicateEvents.length ? <EmptyState title="No event exceptions" message="No received records currently match these validation checks." /> : <div className="table-container"><table className="table"><thead><tr><th>Event</th><th>Bus</th><th>Type</th><th>Quantity</th><th>Status</th><th>Reason</th><th>Received</th></tr></thead><tbody>{[...rejectedEvents, ...duplicateEvents].map((event) => <tr key={event.id}><td>{event.event_id}</td><td>{event.bus_id}</td><td>{event.event_type}</td><td>{event.quantity}</td><td>{event.processing_status}</td><td>{event.rejection_reason || '—'}</td><td>{event.server_timestamp ? new Date(event.server_timestamp).toLocaleString() : '—'}</td></tr>)}</tbody></table></div>}</div></>}
  </div>;
}

function HeatmapsPage() {
  const [view, setView] = useState('routes');
  const [crowdDataset, setCrowdDataset] = useState([]);
  const [datasetLoading, setDatasetLoading] = useState(false);
  const [datasetDay, setDatasetDay] = useState('All days');
  const [datasetHour, setDatasetHour] = useState('All hours');
  const [datasetRoute, setDatasetRoute] = useState('All routes');
  const { data: snapshots, loading: snapshotLoading, error: snapshotError, refetch: refetchSnapshots } = useApi(() => adminApi.getSnapshots());
  const { data: assignments, loading: assignmentLoading, error: assignmentError } = useApi(() => adminApi.getAssignments({ page_size: 100 }));
  const { data: routes } = useApi(() => adminApi.getRoutes({ page_size: 100 }));
  const { data: events, loading: eventLoading, error: eventError } = useApi(() => adminApi.getEventAnalytics({ hours: 24 }));
  useEffect(() => {
    if (view !== 'stops' || crowdDataset.length) return;
    let cancelled = false;
    setDatasetLoading(true);
    import('../../data/crowdDataset.js').then(({ crowdDataset: records }) => {
      if (!cancelled) setCrowdDataset(records);
    }).finally(() => { if (!cancelled) setDatasetLoading(false); });
    return () => { cancelled = true; };
  }, [view, crowdDataset.length]);
  const hourlyEvents = toHourlyCounts(events);
  const routeNames = Object.fromEntries(rowsOf(routes).map((route) => [route.id, route.route_number]));
  const assignmentsByBus = Object.fromEntries(rowsOf(assignments).filter((row) => row.is_active).map((row) => [row.bus_id, routeNames[row.route_id] || row.route_id]));
  const routeRows = Object.entries((snapshots || []).reduce((map, snapshot) => { const route = assignmentsByBus[snapshot.bus_id] || 'Unassigned'; (map[route] ||= []).push(snapshot); return map; }, {})).map(([route, buses]) => ({ route, buses: buses.length, average: buses.reduce((sum, bus) => sum + Number(bus.occupancy_percentage || 0), 0) / buses.length }));
  const datasetRoutes = [...new Set(crowdDataset.map((row) => row.route))].sort();
  const datasetDays = [...new Set(crowdDataset.map((row) => row.day_of_week))].sort();
  const filteredDataset = crowdDataset.filter((row) => (datasetDay === 'All days' || row.day_of_week === datasetDay) && (datasetHour === 'All hours' || row.hour === Number(datasetHour)) && (datasetRoute === 'All routes' || row.route === datasetRoute));
  const stopHeatRows = Object.values(filteredDataset.reduce((groups, row) => {
    const stop = groups[row.bus_stop] || (groups[row.bus_stop] = { stop: row.bus_stop, records: 0, average: 0 });
    stop.records += 1; stop.average += row.occupancy;
    return groups;
  }, {})).map((row) => ({ ...row, average: row.average / row.records })).sort((a, b) => b.average - a.average);
  const datasetAverage = filteredDataset.length ? filteredDataset.reduce((sum, row) => sum + row.occupancy, 0) / filteredDataset.length : 0;
  const datasetMax = Math.max(1, ...stopHeatRows.map((row) => row.average));
  const maxValue = Math.max(1, ...routeRows.map((row) => row.average));
  const loading = view !== 'stops' && (snapshotLoading || assignmentLoading || eventLoading);
  const error = view !== 'stops' && (snapshotError || assignmentError || eventError);
  return <div className="admin-feature-page">
    <section className="admin-feature-intro"><div><h2>Network crowd intensity</h2><p>Compare live fleet snapshots with the uploaded synthetic stop demand data.</p></div><button className="btn btn-secondary" onClick={refetchSnapshots}><RefreshCw size={14} /> Refresh</button></section>
    <div className="admin-tabs">{[{ id: 'routes', label: 'Route intensity' }, { id: 'hours', label: 'Passenger events by hour' }, { id: 'stops', label: 'Dataset stop intensity' }].map((tab) => <button className={view === tab.id ? 'active' : ''} onClick={() => setView(tab.id)} key={tab.id}>{tab.label}</button>)}</div>
    {view === 'stops' ? datasetLoading ? <LoadingSpinner message="Loading crowd dataset..." /> : <>
      <section className="admin-filterbar">
        <label className="admin-filter-select">Day<select value={datasetDay} onChange={(event) => setDatasetDay(event.target.value)}><option>All days</option>{datasetDays.map((day) => <option key={day}>{day}</option>)}</select></label>
        <label className="admin-filter-select">Hour<select value={datasetHour} onChange={(event) => setDatasetHour(event.target.value)}><option>All hours</option>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}</select></label>
        <label className="admin-filter-select">Route<select value={datasetRoute} onChange={(event) => setDatasetRoute(event.target.value)}><option>All routes</option>{datasetRoutes.map((route) => <option key={route}>{route}</option>)}</select></label>
        <span className="model-info"><MapPin size={15} /> Synthetic dataset | {filteredDataset.length.toLocaleString()} records</span>
      </section>
      <div className="admin-metric-grid"><Metric label="Records in view" value={filteredDataset.length.toLocaleString()} icon={Activity} /><Metric label="Stops in view" value={stopHeatRows.length} icon={MapPin} /><Metric label="Mean occupancy" value={percent(datasetAverage)} icon={TrendingUp} /><Metric label="High / very high" value={filteredDataset.filter((row) => ['High', 'Very High', 'Over Capacity'].includes(row.crowd_level)).length.toLocaleString()} note="Records in current filter" icon={ShieldAlert} /></div>
      <div className="card"><h3 className="card-title">Average simulated occupancy by stop</h3>{!stopHeatRows.length ? <EmptyState title="No records match these filters" message="Choose a different day, hour, or route." /> : <div className="heat-route-list">{stopHeatRows.map((row) => <div className="heat-route-row" key={row.stop}><strong>{row.stop}</strong><span>{row.records.toLocaleString()} samples</span><div className="heat-cell"><i className={row.average > 90 ? 'hot' : row.average > 75 ? 'warm' : row.average > 50 ? 'moderate' : 'cool'} style={{ width: `${Math.min(100, Math.max(4, row.average / datasetMax * 100))}%` }} /></div><b>{percent(row.average)}</b></div>)}</div>}<p className="table-source">Source: manyata_synthetic_bmtc_crowd_dataset.csv | mean simulated occupancy; no stop coordinates or live readings are included.</p></div>
    </> : loading ? <LoadingSpinner /> : error ? <ErrorState message={error} onRetry={refetchSnapshots} /> : view === 'routes' ? <div className="card"><h3 className="card-title">Average occupancy by assigned route</h3>{!routeRows.length ? <EmptyState title="No route occupancy data" message="Assigned routes with current sensor snapshots will appear here." /> : <div className="heat-route-list">{routeRows.sort((a, b) => b.average - a.average).map((row) => <div className="heat-route-row" key={row.route}><strong>{row.route}</strong><span>{row.buses} {row.buses === 1 ? 'bus' : 'buses'}</span><div className="heat-cell"><i className={row.average > 90 ? 'hot' : row.average > 75 ? 'warm' : row.average > 50 ? 'moderate' : 'cool'} style={{ width: `${Math.min(100, Math.max(4, row.average / maxValue * 100))}%` }} /></div><b>{percent(row.average)}</b></div>)}</div>}<p className="table-source">Current snapshot average | buses without a route assignment are grouped as Unassigned.</p></div> : <div className="card"><h3 className="card-title">Entry and exit event activity | last 24 hours</h3>{!hourlyEvents.length ? <EmptyState title="No hourly event data" message="Hourly sensor activity will appear when events have been received." /> : <div className="chart-wrap"><ResponsiveContainer width="100%" height={300}><AreaChart data={hourlyEvents}><CartesianGrid stroke="#e5ebf4" strokeDasharray="3 3" /><XAxis dataKey="hour" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Area type="monotone" dataKey="ENTRY" stroke="#1e4fd8" fill="#dce8ff" name="Boarding events" /><Area type="monotone" dataKey="EXIT" stroke="#ea580c" fill="#fff0e6" name="Deboarding events" /></AreaChart></ResponsiveContainer></div>}<p className="table-source">Sensor activity is a proxy for network demand.</p></div>}
  </div>;
}

function PredictionsPage() {
  const [range, setRange] = useState('24');
  const { data, loading, error, refetch } = useApi(() => adminApi.getEventAnalytics({ hours: Number(range) }), [range]);
  const historical = toHourlyCounts(data).map((row) => ({ ...row, label: String(row.hour || '').split(' ').at(-1), demand: Number(row.ENTRY || 0) + Number(row.EXIT || 0) }));
  const windowSize = Math.min(3, historical.length);
  const average = windowSize ? historical.slice(-windowSize).reduce((sum, row) => sum + row.demand, 0) / windowSize : 0;
  const chartData = [...historical, ...(historical.length ? Array.from({ length: 3 }, (_, index) => ({ label: `+${index + 1}h`, forecast: Math.round(average), actual: null })) : [])].map((row) => ({ ...row, actual: row.demand ?? null }));
  return <div className="admin-feature-page"><section className="admin-filterbar"><label className="admin-filter-select">Historical window<select value={range} onChange={(event) => setRange(event.target.value)}><option value="24">Last 24 hours</option><option value="72">Last 3 days</option><option value="168">Last 7 days</option></select></label><span className="model-info"><TrendingUp size={15} /> Moving average · based on sensor event volume</span><button className="btn btn-secondary" onClick={refetch}><RefreshCw size={14} /> Refresh</button></section>
    <div className="admin-metric-grid"><Metric label="Observed hours" value={historical.length} icon={Activity} /><Metric label="Recent event average" value={windowSize ? Math.round(average) : '—'} note="Entry + exit events per hour" icon={TrendingUp} /><Metric label="Forecast window" value={historical.length ? '3 hours' : '—'} icon={Radio} /><Metric label="Method" value="Moving avg." icon={Activity} /></div>
    {loading ? <LoadingSpinner /> : error ? <ErrorState message={error} onRetry={refetch} /> : <div className="card"><h3 className="card-title">Passenger event trend and short-term estimate</h3>{!historical.length ? <EmptyState title="Not enough history to forecast" message="Predictions will appear after the system has received hourly passenger sensor events." /> : <div className="chart-wrap"><ResponsiveContainer width="100%" height={330}><LineChart data={chartData}><CartesianGrid stroke="#e5ebf4" strokeDasharray="3 3" /><XAxis dataKey="label" tick={{ fontSize: 10 }} /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Line type="monotone" dataKey="actual" stroke="#1e4fd8" strokeWidth={2} dot={false} connectNulls={false} name="Observed events" /><Line type="monotone" dataKey="forecast" stroke="#3b82f6" strokeWidth={2} strokeDasharray="6 5" dot name="Moving average estimate" /></LineChart></ResponsiveContainer></div>}<p className="table-source">Forecast is a simple event-volume estimate, not a validated passenger count or service-demand model.</p></div>}
  </div>;
}

function AllocationPage() {
  const { data: snapshots, loading: snapshotLoading, error: snapshotError, refetch } = useApi(() => adminApi.getSnapshots());
  const { data: assignments, loading: assignmentLoading, error: assignmentError } = useApi(() => adminApi.getAssignments({ page_size: 100 }));
  const { data: routes } = useApi(() => adminApi.getRoutes({ page_size: 100 }));
  const routeNames = Object.fromEntries(rowsOf(routes).map((route) => [route.id, route.route_number]));
  const activeAssignments = rowsOf(assignments).filter((row) => row.is_active);
  const routeByBus = Object.fromEntries(activeAssignments.map((row) => [row.bus_id, routeNames[row.route_id] || row.route_id]));
  const assignedRouteIds = new Set(activeAssignments.map((row) => row.route_id));
  const routeData = Object.entries((snapshots || []).reduce((map, row) => { const route = routeByBus[row.bus_id] || 'Unassigned'; (map[route] ||= []).push(row); return map; }, {})).map(([route, buses]) => ({ route, buses: buses.length, average: buses.reduce((sum, bus) => sum + Number(bus.occupancy_percentage || 0), 0) / buses.length, peak: Math.max(...buses.map((bus) => Number(bus.occupancy_percentage || 0))) })).sort((a, b) => b.average - a.average);
  const loading = snapshotLoading || assignmentLoading; const error = snapshotError || assignmentError;
  return <div className="admin-feature-page"><section className="admin-feature-intro"><div><h2>Route demand compared with active fleet</h2><p>Suggestions use current occupancy snapshots as a planning signal. Confirm schedules and staffing before reallocating buses.</p></div><button className="btn btn-secondary" onClick={refetch}><RefreshCw size={14} /> Refresh</button></section>
    <div className="admin-metric-grid"><Metric label="Routes with buses" value={routeData.filter((row) => row.route !== 'Unassigned').length} icon={MapPin} /><Metric label="Routes above 75% avg" value={routeData.filter((row) => row.average > 75).length} icon={TrendingUp} /><Metric label="Routes without assignments" value={rowsOf(routes).filter((route) => !assignedRouteIds.has(route.id)).length} icon={Activity} /><Metric label="Data window" value="Current" note="Latest reported snapshots" icon={Radio} /></div>
    {loading ? <LoadingSpinner /> : error ? <ErrorState message={error} onRetry={refetch} /> : <div className="card"><h3 className="card-title">Route supply and occupancy</h3>{!routeData.length ? <EmptyState title="No route demand data" message="Occupancy data linked to active bus assignments will appear here." /> : <div className="table-container"><table className="table"><thead><tr><th>Route</th><th>Assigned buses</th><th>Average occupancy</th><th>Peak occupancy</th><th>Planning signal</th><th>Action</th></tr></thead><tbody>{routeData.map((row) => <tr key={row.route}><td><strong>{row.route}</strong></td><td>{row.buses}</td><td>{percent(row.average)}</td><td>{percent(row.peak)}</td><td><span className={`admin-match-badge ${row.average > 90 ? 'unmatched' : row.average > 75 ? 'partial' : 'matched'}`}>{row.average > 90 ? 'High pressure' : row.average > 75 ? 'Monitor' : 'Within capacity'}</span></td><td><Link className="btn btn-secondary btn-sm" to="/admin/assignments">Review allocation</Link></td></tr>)}</tbody></table></div>}<p className="table-source">An automated add-bus recommendation needs schedules and a validated demand forecast, which are not available in the current data source.</p></div>}
  </div>;
}

function UploadPage() {
  const [step, setStep] = useState(0); const [file, setFile] = useState(null); const [rows, setRows] = useState([]); const [issues, setIssues] = useState([]); const [message, setMessage] = useState('');
  const template = [{ bus_id: 'registered-bus-id', event_id: 'unique-event-id', event_type: 'ENTRY', quantity: '1', event_timestamp: '2026-01-30T08:30:00Z' }];
  const readFile = async (selected) => {
    if (!selected) return;
    setFile(selected); setMessage('');
    const text = await selected.text(); const [headerLine, ...lines] = text.split(/\r?\n/).filter(Boolean); const headers = (headerLine || '').split(',').map((value) => value.trim());
    const required = ['bus_id', 'event_id', 'event_type', 'quantity', 'event_timestamp']; const missing = required.filter((column) => !headers.includes(column));
    const parsed = lines.map((line, index) => Object.fromEntries(line.split(',').map((value, column) => [headers[column], value.trim()]))).filter((row) => Object.keys(row).length);
    const problems = [];
    if (missing.length) problems.push({ row: 'Header', issue: `Missing required columns: ${missing.join(', ')}` });
    parsed.forEach((row, index) => { if (!row.bus_id || !row.event_id) problems.push({ row: index + 2, issue: 'Bus ID and event ID are required' }); if (!['ENTRY', 'EXIT'].includes(row.event_type)) problems.push({ row: index + 2, issue: 'Event type must be ENTRY or EXIT' }); if (!(Number(row.quantity) > 0)) problems.push({ row: index + 2, issue: 'Quantity must be a positive number' }); if (Number.isNaN(Date.parse(row.event_timestamp))) problems.push({ row: index + 2, issue: 'Timestamp is not a valid date' }); });
    setRows(parsed); setIssues(problems); setStep(1);
  };
  const downloadTemplate = () => toCsv(template, 'smart-bus-event-template.csv');
  return <div className="admin-feature-page"><div className="upload-stepper">{['Upload', 'Validate', 'Import'].map((label, index) => <button key={label} className={`${step === index ? 'active' : ''} ${step > index ? 'complete' : ''}`} onClick={() => index < step && setStep(index)}><span>{step > index ? '✓' : index + 1}</span>{label}</button>)}</div>
    {step === 0 && <section className="card upload-panel"><div className="upload-icon"><FileUp size={24} /></div><h2>Upload historical sensor events</h2><p>Choose a CSV with event identifiers, registered bus IDs, entry or exit type, quantity, and an ISO timestamp.</p><label className="upload-drop"><input type="file" accept=".csv,text/csv" onChange={(event) => readFile(event.target.files?.[0])} /><FileUp size={19} /><strong>{file ? file.name : 'Choose a CSV file'}</strong><small>CSV format · maximum 20 MB</small></label><button className="btn btn-secondary" onClick={downloadTemplate}><Download size={14} /> Download CSV template</button></section>}
    {step === 1 && <section className="card"><div className="admin-feature-intro"><div><h2>Validate imported rows</h2><p>{file?.name || 'Selected CSV'} · {rows.length} data rows</p></div><span className={`admin-match-badge ${issues.length ? 'unmatched' : 'matched'}`}>{issues.length ? `${issues.length} issue(s)` : 'All rows valid'}</span></div><div className="admin-metric-grid"><Metric label="Rows read" value={rows.length} icon={FileUp} /><Metric label="Valid rows" value={Math.max(0, rows.length - issues.filter((issue) => Number.isInteger(issue.row)).length)} icon={CheckCircle2} /><Metric label="Warnings and errors" value={issues.length} icon={ShieldAlert} /></div>{issues.length > 0 && <div className="table-container"><table className="table"><thead><tr><th>Row</th><th>Issue</th></tr></thead><tbody>{issues.map((issue, index) => <tr key={`${issue.row}-${index}`}><td>{issue.row}</td><td>{issue.issue}</td></tr>)}</tbody></table></div>}<div className="modal-actions"><button className="btn btn-secondary" onClick={() => setStep(0)}>Back</button><button className="btn btn-primary" disabled={!rows.length || issues.length > 0} onClick={() => setStep(2)}>Continue to import</button></div></section>}
    {step === 2 && <section className="card upload-panel"><div className="upload-icon"><CheckCircle2 size={24} /></div><h2>Ready to import {rows.length} rows</h2><p>The current backend accepts sensor events from configured device gateways and does not provide a historical bulk-import endpoint. Your file has been validated but has not been written to the database.</p>{message && <div className="alert alert-warning">{message}</div>}<div className="modal-actions"><button className="btn btn-secondary" onClick={() => setStep(1)}>Back to validation</button><button className="btn btn-primary" onClick={() => setMessage('Import is unavailable until a protected historical bulk-import endpoint is configured.')}>Import data</button></div></section>}
  </div>;
}

export { AdminLivePage, RouteMappingPage, IntegrityPage, HeatmapsPage, PredictionsPage, AllocationPage, UploadPage };
