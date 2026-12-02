import React, { useEffect, useState } from 'react';
import { adminApi } from '../../services/api.js';
import { useApi, useAutoRefresh } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { formatDateTime } from '../../utils/helpers.js';
import { ArrowDown, ArrowUp, Minus, Plus, Trash2 } from 'lucide-react';
import './events-stop-counts.css';

function stopCountMessage(saved, source) {
  if (saved.previous_passenger_count == null) {
    return `${source}: saved ${saved.passenger_count} onboard at ${saved.stop_name}. This is the first count for this bus at this stop, so there is no earlier count to compare.`;
  }
  if (saved.passenger_change > 0) {
    return `${source}: ${saved.passenger_change} passengers boarded at ${saved.stop_name} (${saved.previous_passenger_count} before, ${saved.passenger_count} now).`;
  }
  if (saved.passenger_change < 0) {
    return `${source}: ${Math.abs(saved.passenger_change)} passengers deboarded at ${saved.stop_name} (${saved.previous_passenger_count} before, ${saved.passenger_count} now).`;
  }
  return `${source}: no passenger change at ${saved.stop_name}; the onboard count remains ${saved.passenger_count}.`;
}

function EventsPage() {
  const [page, setPage] = useState(1);
  const [busFilter, setBusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [countBusId, setCountBusId] = useState('');
  const [countStopId, setCountStopId] = useState('');
  const [passengerCount, setPassengerCount] = useState('');
  const [countError, setCountError] = useState('');
  const [countFeedback, setCountFeedback] = useState('');
  const [countSaving, setCountSaving] = useState(false);
  const [deletingCountId, setDeletingCountId] = useState('');
  const [quickAddBus, setQuickAddBus] = useState(null);
  const [quickAddStops, setQuickAddStops] = useState([]);
  const [quickAddStopId, setQuickAddStopId] = useState('');
  const [quickAddLoading, setQuickAddLoading] = useState(false);
  const [quickAddSaving, setQuickAddSaving] = useState(false);
  const [quickAddError, setQuickAddError] = useState('');
  const [assignedStops, setAssignedStops] = useState([]);
  const [assignedStopsLoading, setAssignedStopsLoading] = useState(false);
  const [assignedStopsError, setAssignedStopsError] = useState('');

  const { data: buses } = useApi(() => adminApi.getBuses({ page_size: 100, is_active: true }));
  const { data: assignments } = useApi(() => adminApi.getAssignments({ page_size: 100, is_active: true }));
  const { data: gateways } = useAutoRefresh(() => adminApi.getGateways({ page_size: 100 }), 10000);
  const { data: snapshots, loading: snapshotsLoading, error: snapshotsError, refetch: refetchSnapshots } = useAutoRefresh(
    () => adminApi.getSnapshots(), 10000
  );
  const { data: stopCounts, loading: stopCountsLoading, error: stopCountsError, refetch: refetchStopCounts } = useApi(
    () => adminApi.getStopCounts({ page: 1, page_size: 25 })
  );
  const activeAssignment = (assignments?.items || []).find((item) => item.bus_id === countBusId && item.is_active);
  const snapshotByBus = Object.fromEntries((snapshots || []).map((snapshot) => [snapshot.bus_id, snapshot]));
  const selectedSnapshot = snapshotByBus[countBusId];
  const liveSensorGatewayFor = (busId) => (gateways?.items || []).filter((gateway) => {
    const age = Date.now() - new Date(gateway.last_count_at).getTime();
    return gateway.bus_id === busId && gateway.connection_state === 'connected'
      && Number.isInteger(gateway.last_count) && gateway.last_count_at && age >= -5000 && age <= 30000;
  })
    .sort((a, b) => new Date(b.last_count_at) - new Date(a.last_count_at))[0];
  const sensorGateway = liveSensorGatewayFor(countBusId);
  const quickAddSensorGateway = liveSensorGatewayFor(quickAddBus?.id);

  useEffect(() => {
    let cancelled = false;
    if (!activeAssignment?.route_id) {
      setAssignedStops([]);
      setAssignedStopsLoading(false);
      setAssignedStopsError('');
      return () => { cancelled = true; };
    }
    setAssignedStopsLoading(true);
    setAssignedStopsError('');
    adminApi.getRouteStops(activeAssignment.route_id)
      .then((items) => { if (!cancelled) setAssignedStops(items); })
      .catch((err) => { if (!cancelled) setAssignedStopsError(err.message); })
      .finally(() => { if (!cancelled) setAssignedStopsLoading(false); });
    return () => { cancelled = true; };
  }, [activeAssignment?.route_id]);

  const { data, loading, error, refetch } = useApi(
    () => adminApi.getEvents({
      page, page_size: 30,
      ...(busFilter && { bus_id: busFilter }),
      ...(typeFilter && { event_type: typeFilter }),
      ...(statusFilter && { processing_status: statusFilter }),
    }),
    [page, busFilter, typeFilter, statusFilter]
  );

  const recordCount = async (event) => {
    event.preventDefault();
    setCountError(''); setCountFeedback('');
    setCountSaving(true);
    try {
      const useSensorReading = passengerCount.trim() === '' && Boolean(sensorGateway);
      const countToSave = useSensorReading ? null : Number(passengerCount);
      if (!useSensorReading && (!Number.isInteger(countToSave) || countToSave < 0 || countToSave > 10000)) {
        throw new Error('Enter a valid onboard count or wait for a live sensor reading.');
      }
      const saved = await adminApi.recordStopCount({
        bus_id: countBusId,
        stop_id: countStopId,
        ...(useSensorReading ? { use_sensor_reading: true } : { passenger_count: countToSave }),
      });
      setPassengerCount('');
      setCountFeedback(stopCountMessage(saved, useSensorReading ? 'Live sensor count' : 'Manual count'));
      await Promise.all([refetchStopCounts(), refetchSnapshots()]);
    } catch (err) {
      setCountError(err.message);
    } finally {
      setCountSaving(false);
    }
  };

  const openQuickAdd = async (bus) => {
    const assignment = (assignments?.items || []).find((item) => item.bus_id === bus.id && item.is_active);
    setQuickAddBus(bus); setQuickAddStops([]); setQuickAddStopId(''); setQuickAddError('');
    if (!assignment) {
      setQuickAddError('Assign this bus to a route with stops before adding a stop count.');
      return;
    }
    setQuickAddLoading(true);
    try {
      const stops = await adminApi.getRouteStops(assignment.route_id);
      setQuickAddStops(stops || []);
      if (!stops?.length) setQuickAddError('This bus route has no stops assigned yet.');
    } catch (err) {
      setQuickAddError(err.message || 'Could not load the bus route stops.');
    } finally {
      setQuickAddLoading(false);
    }
  };

  const addLiveCountAtStop = async (event) => {
    event.preventDefault();
    if (!quickAddBus || !quickAddStopId) return;
    setQuickAddSaving(true); setQuickAddError('');
    try {
      const saved = await adminApi.recordStopCount({
        bus_id: quickAddBus.id,
        stop_id: quickAddStopId,
        use_sensor_reading: true,
      });
      setCountFeedback(stopCountMessage(saved, 'Live sensor count'));
      setQuickAddBus(null); setQuickAddStopId('');
      await Promise.all([refetchStopCounts(), refetchSnapshots()]);
    } catch (err) {
      setQuickAddError(err.message || 'Could not add the sensor count at this stop.');
    } finally {
      setQuickAddSaving(false);
    }
  };

  const deleteStopCount = async (item) => {
    if (!window.confirm(`Delete the stop-count history record for ${item.bus_registration} at ${item.stop_name}? This removes the history entry and does not change current bus occupancy.`)) return;
    setDeletingCountId(item.id); setCountError('');
    try { await adminApi.deleteStopCount(item.id); await refetchStopCounts(); }
    catch (err) { setCountError(err.message || 'Could not delete the stop-count record.'); }
    finally { setDeletingCountId(''); }
  };

  if (loading && !data) return <LoadingSpinner />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <div>
      <section className="card" style={{ marginBottom: 'var(--space-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-md)' }}>
          <div>
            <h3 className="card-title">Live passenger counts</h3>
            <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
              Current onboard counts reported by each bus sensor. Refreshes every 10 seconds.
            </p>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={refetchSnapshots}>Refresh</button>
        </div>
        {snapshotsError && <div className="alert alert-error" role="alert">Could not load sensor counts: {snapshotsError}</div>}
        {snapshotsLoading && !snapshots ? <p>Loading passenger counts…</p> : !(buses?.items || []).length ? (
          <EmptyState title="No active buses" message="Active bus counts will appear here." />
        ) : <div className="table-container"><table className="table">
          <thead><tr><th>Bus</th><th>Passengers onboard</th><th>Sensor data</th><th>Last reading</th><th>Action</th></tr></thead>
          <tbody>{buses.items.map((bus) => {
            const snapshot = snapshotByBus[bus.id];
            const hasCount = snapshot && snapshot.data_quality !== 'UNAVAILABLE' && !snapshot.is_simulated;
            return <tr key={bus.id}>
              <td><strong>{bus.display_name || bus.fleet_number || bus.registration_number}</strong></td>
              <td>{hasCount ? `${snapshot.current_occupancy} / ${snapshot.capacity}` : 'No count received'}</td>
              <td>{hasCount ? <span className={`badge badge-${String(snapshot.data_quality).toLowerCase()}`}>{snapshot.data_quality}</span> : '—'}</td>
              <td>{hasCount && snapshot.updated_at ? formatDateTime(snapshot.updated_at) : '—'}</td>
              <td><button type="button" className="btn btn-secondary btn-sm live-count-add" disabled={!liveSensorGatewayFor(bus.id)} title={liveSensorGatewayFor(bus.id) ? 'Add this live sensor count at a route stop' : 'No fresh connected sensor reading'} onClick={() => openQuickAdd(bus)}><Plus size={14} />Add</button></td>
            </tr>;
          })}</tbody>
        </table></div>}
      </section>

      {quickAddBus && <div className="modal-overlay" onClick={() => { setQuickAddBus(null); setQuickAddStopId(''); }}>
        <div className="modal quick-stop-count-modal" onClick={(event) => event.stopPropagation()}>
          <h3 className="modal-title">Add live count at a stop</h3>
          <p className="quick-stop-count-bus">{quickAddBus.display_name || quickAddBus.fleet_number || quickAddBus.registration_number}</p>
          {quickAddSensorGateway
            ? <div className="quick-stop-count-reading"><span>Current sensor reading</span><strong>{quickAddSensorGateway.last_count} passengers onboard</strong><small>{formatDateTime(quickAddSensorGateway.last_count_at)}</small></div>
            : <div className="alert alert-warning" role="status">No fresh connected sensor reading is available for this bus. Reconnect the sensor before adding a sensor count.</div>}
          {quickAddError && <div className="alert alert-error" role="alert">{quickAddError}</div>}
          <form onSubmit={addLiveCountAtStop}>
            <label className="form-group">
              <span className="form-label">Assigned route stop</span>
              <select className="form-select" value={quickAddStopId} onChange={(event) => setQuickAddStopId(event.target.value)} disabled={quickAddLoading || !quickAddStops.length} required>
                <option value="">{quickAddLoading ? 'Loading route stops…' : 'Choose a stop'}</option>
                {quickAddStops.map((routeStop) => routeStop.stop && <option key={routeStop.stop_id} value={routeStop.stop_id}>{routeStop.stop_order}. {routeStop.stop.name}</option>)}
              </select>
            </label>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => { setQuickAddBus(null); setQuickAddStopId(''); }}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={quickAddSaving || quickAddLoading || !quickAddStopId || !quickAddSensorGateway}>{quickAddSaving ? 'Adding…' : 'Add to recent stop counts'}</button>
            </div>
          </form>
        </div>
      </div>}

      <section className="card" style={{ marginBottom: 'var(--space-lg)' }}>
        <h3 className="card-title">Record passenger count at a stop</h3>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
          Save the latest live sensor reading at the selected stop, or enter a count manually. Each new count is compared with the previous count for this same bus and stop.
        </p>
        {countError && <div className="alert alert-error" role="alert">{countError}</div>}
        {countFeedback && <div className="alert alert-info" role="status">{countFeedback}</div>}
        <form onSubmit={recordCount}>
          <div className="grid-2">
            <label className="form-group">
              <span className="form-label">Bus</span>
              <select className="form-select" value={countBusId} onChange={(event) => { setCountBusId(event.target.value); setCountStopId(''); setPassengerCount(''); setCountError(''); setCountFeedback(''); }} required>
                <option value="">Choose a bus</option>
                {(buses?.items || []).map((bus) => <option key={bus.id} value={bus.id}>{bus.display_name || bus.fleet_number || bus.registration_number}</option>)}
              </select>
            </label>
            <label className="form-group">
              <span className="form-label">Assigned route stop</span>
              <select className="form-select" value={countStopId} onChange={(event) => setCountStopId(event.target.value)} disabled={!activeAssignment || assignedStopsLoading} required>
                <option value="">{!countBusId ? 'Choose a bus first' : !activeAssignment ? 'Bus has no active route' : assignedStopsLoading ? 'Loading stops…' : 'Choose a stop'}</option>
                {assignedStops.map((routeStop) => routeStop.stop && <option key={routeStop.stop_id} value={routeStop.stop_id}>{routeStop.stop_order}. {routeStop.stop.name}</option>)}
              </select>
            </label>
          </div>
          {countBusId && !activeAssignment && <div className="alert alert-info">Assign the bus to a route before recording a count at one of its stops.</div>}
          {assignedStopsError && <div className="alert alert-error">Could not load route stops: {assignedStopsError}</div>}
          {activeAssignment && !assignedStopsLoading && !assignedStops.length && <div className="alert alert-info">This route has no stops assigned yet. Add stops under Bus-route assignments.</div>}
          <div className="grid-2" style={{ alignItems: 'end' }}>
            <label className="form-group">
              <span className="form-label">Passengers onboard</span>
              <input type="number" className="form-input" min="0" max="10000" step="1" value={passengerCount} onChange={(event) => setPassengerCount(event.target.value)} placeholder={sensorGateway ? `Live sensor count: ${sensorGateway.last_count}` : 'Enter count manually'} />
              <small className="form-help">{sensorGateway ? `Leave blank to save the latest live sensor reading (${sensorGateway.last_count}).` : `No fresh connected sensor reading${selectedSnapshot ? ` (current bus snapshot: ${selectedSnapshot.data_quality.toLowerCase()})` : ''}; enter the onboard count manually.`}</small>
            </label>
            <button className="btn btn-primary" type="submit" disabled={countSaving || !countBusId || !countStopId || (passengerCount === '' && !sensorGateway)}>
              {countSaving ? 'Saving count…' : passengerCount === '' && sensorGateway ? 'Save live sensor count' : 'Save stop count'}
            </button>
          </div>
        </form>
      </section>

      <section className="card" style={{ marginBottom: 'var(--space-lg)' }}>
        <h3 className="card-title">Recent stop counts</h3>
        {stopCountsError ? <div className="alert alert-error">{stopCountsError}</div> : stopCountsLoading ? <p>Loading stop counts…</p> : !stopCounts?.items?.length ? (
          <EmptyState title="No stop counts recorded" message="Counts entered above will be listed here." />
        ) : <div className="table-container"><table className="table">
          <thead><tr><th>Bus</th><th>Stop</th><th>Passengers onboard</th><th>Change since previous visit</th><th>Recorded by</th><th>Recorded at</th><th>Actions</th></tr></thead>
          <tbody>{stopCounts.items.map((item) => <tr key={item.id}>
            <td>{item.bus_registration}</td><td>{item.stop_name}</td><td>{item.passenger_count}</td>
            <td>{item.previous_passenger_count == null ? <span className="stop-count-movement neutral">First reading</span> : item.movement === 'BOARDED' ? <span className="stop-count-movement boarded"><ArrowUp size={13} /> {item.passenger_change} boarded</span> : item.movement === 'DEBOARDED' ? <span className="stop-count-movement deboarded"><ArrowDown size={13} /> {Math.abs(item.passenger_change)} deboarded</span> : <span className="stop-count-movement neutral"><Minus size={13} /> No change</span>}{item.previous_passenger_count != null && <small className="stop-count-previous">Previous: {item.previous_passenger_count}</small>}</td>
            <td>{item.recorded_by}</td>
            <td style={{ fontSize: 'var(--text-xs)' }}>{formatDateTime(item.recorded_at)}</td>
            <td><button type="button" className="btn btn-danger btn-sm stop-count-delete" disabled={deletingCountId === item.id} aria-label={`Delete count at ${item.stop_name}`} title="Delete stop-count history record" onClick={() => deleteStopCount(item)}><Trash2 size={14} />{deletingCountId === item.id ? 'Deleting…' : 'Delete'}</button></td>
          </tr>)}</tbody>
        </table></div>}
        <p className="table-source">Passenger change compares this count with the previous count for the same bus at the same stop. Deleting a row removes its history record; it does not change current bus occupancy.</p>
      </section>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 'var(--space-sm)', marginBottom: 'var(--space-lg)', flexWrap: 'wrap' }}>
        <select className="form-select" style={{ width: 'auto' }} value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
          <option value="">All Types</option>
          <option value="ENTRY">ENTRY</option>
          <option value="EXIT">EXIT</option>
        </select>
        <select className="form-select" style={{ width: 'auto' }} value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All Statuses</option>
          <option value="processed">Processed</option>
          <option value="duplicate">Duplicate</option>
          <option value="rejected">Rejected</option>
          <option value="processed_with_warning">Warning</option>
        </select>
        <input className="form-input" style={{ width: '250px' }} placeholder="Filter by Bus ID..." value={busFilter} onChange={(e) => { setBusFilter(e.target.value); setPage(1); }} />
      </div>

      {data?.items?.length === 0 ? (
        <EmptyState title="No events" message="No occupancy events match the current filters." />
      ) : (
        <div className="card">
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Event ID</th>
                  <th>Bus</th>
                  <th>Type</th>
                  <th>Qty</th>
                  <th>Device Time</th>
                  <th>Server Time</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data?.items?.map((evt) => (
                  <tr key={evt.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>{evt.event_id.substring(0, 20)}</td>
                    <td>{evt.bus_id.substring(0, 15)}</td>
                    <td>
                      <span className={`badge ${evt.event_type === 'ENTRY' ? 'badge-active' : 'badge-moderate'}`}>
                        {evt.event_type}
                      </span>
                    </td>
                    <td>{evt.quantity}</td>
                    <td style={{ fontSize: 'var(--text-xs)' }}>{formatDateTime(evt.event_timestamp)}</td>
                    <td style={{ fontSize: 'var(--text-xs)' }}>{formatDateTime(evt.server_timestamp)}</td>
                    <td>
                      <span className={`badge ${evt.processing_status === 'processed' ? 'badge-active' : evt.processing_status === 'duplicate' ? 'badge-delayed' : 'badge-stale'}`}>
                        {evt.processing_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data?.total_pages > 1 && (
            <div className="pagination">
              <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <span style={{ fontSize: 'var(--text-sm)' }}>Page {data.page} of {data.total_pages} ({data.total} events)</span>
              <button disabled={page >= data.total_pages} onClick={() => setPage(p => p + 1)}>Next</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default EventsPage;
