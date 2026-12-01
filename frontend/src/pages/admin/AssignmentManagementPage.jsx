import React, { useEffect, useState } from 'react';
import { adminApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { EmptyState, ErrorState, LoadingSpinner } from '../../components/common/StatusStates.jsx';

function AssignmentManagementPage() {
  const [busId, setBusId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [stopBusId, setStopBusId] = useState('');
  const [stopId, setStopId] = useState('');
  const [stopError, setStopError] = useState('');
  const [stopSaving, setStopSaving] = useState(false);
  const [routeStops, setRouteStops] = useState([]);
  const [routeStopsLoading, setRouteStopsLoading] = useState(false);
  const [routeStopsError, setRouteStopsError] = useState('');
  const { data: buses } = useApi(() => adminApi.getBuses({ page_size: 100, is_active: true }));
  const { data: routes } = useApi(() => adminApi.getRoutes({ page_size: 100, is_active: true }));
  const { data: stops, loading: stopsLoading, error: stopsError } = useApi(() => adminApi.getStops({ page_size: 100 }));
  const { data: assignments, loading, error, refetch } = useApi(
    () => adminApi.getAssignments({ page_size: 100 })
  );
  const busNames = Object.fromEntries((buses?.items || []).map((bus) => [
    bus.id, bus.display_name || bus.fleet_number || bus.registration_number,
  ]));
  const routeNames = Object.fromEntries((routes?.items || []).map((route) => [
    route.id, `${route.route_number} — ${route.name}`,
  ]));
  const activeAssignments = (assignments?.items || []).filter((item) => item.is_active);
  const selectedBusAssignment = activeAssignments.find((item) => item.bus_id === stopBusId);
  const assignedStopIds = new Set(routeStops.map((item) => item.stop_id));

  useEffect(() => {
    let cancelled = false;
    if (!selectedBusAssignment?.route_id) {
      setRouteStops([]);
      setRouteStopsLoading(false);
      setRouteStopsError('');
      return () => { cancelled = true; };
    }
    setRouteStopsLoading(true);
    setRouteStopsError('');
    adminApi.getRouteStops(selectedBusAssignment.route_id)
      .then((items) => { if (!cancelled) setRouteStops(items); })
      .catch((err) => { if (!cancelled) setRouteStopsError(err.message); })
      .finally(() => { if (!cancelled) setRouteStopsLoading(false); });
    return () => { cancelled = true; };
  }, [selectedBusAssignment?.route_id]);

  const submit = async (event) => {
    event.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await adminApi.createAssignment({ bus_id: busId, route_id: routeId });
      setBusId('');
      setRouteId('');
      await refetch();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const addStop = async (event) => {
    event.preventDefault();
    if (!selectedBusAssignment?.route_id) return;
    setStopError('');
    setStopSaving(true);
    try {
      const nextOrder = Math.max(0, ...routeStops.map((item) => item.stop_order)) + 1;
      await adminApi.addRouteStop({ route_id: selectedBusAssignment.route_id, stop_id: stopId, stop_order: nextOrder });
      setStopId('');
      setRouteStops(await adminApi.getRouteStops(selectedBusAssignment.route_id));
    } catch (err) {
      setStopError(err.message);
    } finally {
      setStopSaving(false);
    }
  };

  const removeStop = async (routeStop) => {
    if (!window.confirm(`Remove ${routeStop.stop?.name || 'this stop'} from the route?`)) return;
    setStopError('');
    try {
      await adminApi.deleteRouteStop(routeStop.id);
      setRouteStops(await adminApi.getRouteStops(selectedBusAssignment.route_id));
    } catch (err) {
      setStopError(err.message);
    }
  };

  if (loading) return <LoadingSpinner />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <div>
      <form className="card" onSubmit={submit} style={{ marginBottom: 'var(--space-lg)' }}>
        <h3 className="card-title">Assign a bus to a route</h3>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
          Assigning a new route ends the bus’s previous active assignment and preserves its history.
        </p>
        <div className="grid-2">
          <label className="form-group">
            <span className="form-label">Bus</span>
            <select className="form-input" value={busId} onChange={(event) => setBusId(event.target.value)} required>
              <option value="">Choose a bus</option>
              {(buses?.items || []).map((bus) => <option key={bus.id} value={bus.id}>{busNames[bus.id]}</option>)}
            </select>
          </label>
          <label className="form-group">
            <span className="form-label">Route</span>
            <select className="form-input" value={routeId} onChange={(event) => setRouteId(event.target.value)} required>
              <option value="">Choose a route</option>
              {(routes?.items || []).map((route) => <option key={route.id} value={route.id}>{routeNames[route.id]}</option>)}
            </select>
          </label>
        </div>
        {formError && <div className="alert alert-error" role="alert">{formError}</div>}
        <button className="btn btn-primary" type="submit" disabled={saving || !busId || !routeId}>
          {saving ? 'Assigning…' : 'Assign route'}
        </button>
      </form>

      <section className="card" style={{ marginBottom: 'var(--space-lg)' }}>
        <h3 className="card-title">Assign stops to a bus</h3>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
          Stops are attached to a route. A bus uses the ordered stops on its active route, so changes apply to every bus assigned to that route.
        </p>
        {stopError && <div className="alert alert-error" role="alert">{stopError}</div>}
        <label className="form-group" style={{ maxWidth: '420px' }}>
          <span className="form-label">Bus</span>
          <select className="form-input" value={stopBusId} onChange={(event) => { setStopBusId(event.target.value); setStopId(''); setStopError(''); }}>
            <option value="">Choose a bus</option>
            {(buses?.items || []).map((bus) => <option key={bus.id} value={bus.id}>{busNames[bus.id]}</option>)}
          </select>
        </label>
        {stopBusId && !selectedBusAssignment && <div className="alert alert-info">This bus has no active route. Assign a route above before adding stops.</div>}
        {selectedBusAssignment && <>
          <p style={{ margin: '8px 0 14px', color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
            Active route: <strong>{routeNames[selectedBusAssignment.route_id] || selectedBusAssignment.route_id}</strong>
          </p>
          {stopsError && <div className="alert alert-error">Could not load stops: {stopsError}</div>}
          <form onSubmit={addStop} className="grid-2" style={{ alignItems: 'end', marginBottom: 'var(--space-md)' }}>
            <label className="form-group">
              <span className="form-label">Stop</span>
              <select className="form-input" value={stopId} onChange={(event) => setStopId(event.target.value)} required>
                <option value="">Choose a stop</option>
                {(stops?.items || []).filter((stop) => !assignedStopIds.has(stop.id)).map((stop) => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
              </select>
            </label>
            <button className="btn btn-primary" type="submit" disabled={stopSaving || stopsLoading || !stopId}>
              {stopSaving ? 'Adding…' : 'Add stop to route'}
            </button>
          </form>
          {routeStopsError && <div className="alert alert-error" role="alert">Could not load route stops: {routeStopsError}</div>}
          {routeStopsLoading ? <p>Loading route stops…</p> : routeStops.length ? (
            <div className="table-container"><table className="table">
              <thead><tr><th>Order</th><th>Stop</th><th>Coordinates</th><th>Action</th></tr></thead>
              <tbody>{routeStops.map((item) => <tr key={item.id}>
                <td>{item.stop_order}</td>
                <td>{item.stop?.name || item.stop_id}</td>
                <td>{item.stop?.latitude != null && item.stop?.longitude != null ? `${item.stop.latitude}, ${item.stop.longitude}` : '—'}</td>
                <td><button className="btn btn-danger btn-sm" type="button" onClick={() => removeStop(item)}>Remove</button></td>
              </tr>)}</tbody>
            </table></div>
          ) : <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>No stops assigned to this route yet.</p>}
        </>}
      </section>

      {!assignments?.items?.length ? (
        <EmptyState title="No assignments" message="Bus-route assignments will appear here." />
      ) : (
        <div className="card table-container">
          <table className="table">
            <thead><tr><th>Bus</th><th>Route</th><th>Status</th><th>Assigned</th><th>Unassigned</th></tr></thead>
            <tbody>
              {assignments.items.map((item) => (
                <tr key={item.id}>
                  <td>{busNames[item.bus_id] || item.bus_id}</td>
                  <td>{routeNames[item.route_id] || item.route_id}</td>
                  <td><span className={`badge ${item.is_active ? 'badge-active' : 'badge-inactive'}`}>{item.is_active ? 'Active' : 'History'}</span></td>
                  <td>{new Date(item.assigned_at).toLocaleString()}</td>
                  <td>{item.unassigned_at ? new Date(item.unassigned_at).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default AssignmentManagementPage;
