import React, { useEffect, useState } from 'react';
import { adminApi } from '../../services/api.js';
import { useApi, useAutoRefresh } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { formatDateTime } from '../../utils/helpers.js';

function EventsPage() {
  const [page, setPage] = useState(1);
  const [busFilter, setBusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [countBusId, setCountBusId] = useState('');
  const [countStopId, setCountStopId] = useState('');
  const [passengerCount, setPassengerCount] = useState('');
  const [countError, setCountError] = useState('');
  const [countSaving, setCountSaving] = useState(false);
  const [assignedStops, setAssignedStops] = useState([]);
  const [assignedStopsLoading, setAssignedStopsLoading] = useState(false);
  const [assignedStopsError, setAssignedStopsError] = useState('');

  const { data: buses } = useApi(() => adminApi.getBuses({ page_size: 100, is_active: true }));
  const { data: assignments } = useApi(() => adminApi.getAssignments({ page_size: 100, is_active: true }));
  const { data: snapshots, loading: snapshotsLoading, error: snapshotsError, refetch: refetchSnapshots } = useAutoRefresh(
    () => adminApi.getSnapshots(), 10000
  );
  const { data: stopCounts, loading: stopCountsLoading, error: stopCountsError, refetch: refetchStopCounts } = useApi(
    () => adminApi.getStopCounts({ page: 1, page_size: 25 })
  );
  const activeAssignment = (assignments?.items || []).find((item) => item.bus_id === countBusId && item.is_active);
  const snapshotByBus = Object.fromEntries((snapshots || []).map((snapshot) => [snapshot.bus_id, snapshot]));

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
    setCountError('');
    setCountSaving(true);
    try {
      await adminApi.recordStopCount({
        bus_id: countBusId,
        stop_id: countStopId,
        passenger_count: Number(passengerCount),
      });
      setPassengerCount('');
      await refetchStopCounts();
    } catch (err) {
      setCountError(err.message);
    } finally {
      setCountSaving(false);
    }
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
          <thead><tr><th>Bus</th><th>Passengers onboard</th><th>Sensor data</th><th>Last reading</th></tr></thead>
          <tbody>{buses.items.map((bus) => {
            const snapshot = snapshotByBus[bus.id];
            const hasCount = snapshot && snapshot.data_quality !== 'UNAVAILABLE' && !snapshot.is_simulated;
            return <tr key={bus.id}>
              <td><strong>{bus.display_name || bus.fleet_number || bus.registration_number}</strong></td>
              <td>{hasCount ? `${snapshot.current_occupancy} / ${snapshot.capacity}` : 'No count received'}</td>
              <td>{hasCount ? <span className={`badge badge-${String(snapshot.data_quality).toLowerCase()}`}>{snapshot.data_quality}</span> : '—'}</td>
              <td>{hasCount && snapshot.updated_at ? formatDateTime(snapshot.updated_at) : '—'}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      </section>

      <section className="card" style={{ marginBottom: 'var(--space-lg)' }}>
        <h3 className="card-title">Record passenger count at a stop</h3>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
          Enter the current number of passengers onboard when the bus is at the selected stop. This updates the bus occupancy and saves a stop-specific record.
        </p>
        {countError && <div className="alert alert-error" role="alert">{countError}</div>}
        <form onSubmit={recordCount}>
          <div className="grid-2">
            <label className="form-group">
              <span className="form-label">Bus</span>
              <select className="form-select" value={countBusId} onChange={(event) => { setCountBusId(event.target.value); setCountStopId(''); setCountError(''); }} required>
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
              <input type="number" className="form-input" min="0" max="10000" step="1" value={passengerCount} onChange={(event) => setPassengerCount(event.target.value)} required />
            </label>
            <button className="btn btn-primary" type="submit" disabled={countSaving || !countBusId || !countStopId || passengerCount === ''}>
              {countSaving ? 'Saving count…' : 'Save stop count'}
            </button>
          </div>
        </form>
      </section>

      <section className="card" style={{ marginBottom: 'var(--space-lg)' }}>
        <h3 className="card-title">Recent stop counts</h3>
        {stopCountsError ? <div className="alert alert-error">{stopCountsError}</div> : stopCountsLoading ? <p>Loading stop counts…</p> : !stopCounts?.items?.length ? (
          <EmptyState title="No stop counts recorded" message="Counts entered above will be listed here." />
        ) : <div className="table-container"><table className="table">
          <thead><tr><th>Bus</th><th>Stop</th><th>Passengers onboard</th><th>Recorded by</th><th>Recorded at</th></tr></thead>
          <tbody>{stopCounts.items.map((item) => <tr key={item.id}>
            <td>{item.bus_registration}</td><td>{item.stop_name}</td><td>{item.passenger_count}</td><td>{item.recorded_by}</td>
            <td style={{ fontSize: 'var(--text-xs)' }}>{formatDateTime(item.recorded_at)}</td>
          </tr>)}</tbody>
        </table></div>}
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
