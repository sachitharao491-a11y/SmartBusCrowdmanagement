import React, { useState } from 'react';
import { adminApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { EmptyState, ErrorState, LoadingSpinner } from '../../components/common/StatusStates.jsx';

function AssignmentManagementPage() {
  const [busId, setBusId] = useState('');
  const [routeId, setRouteId] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const { data: buses } = useApi(() => adminApi.getBuses({ page_size: 100, is_active: true }));
  const { data: routes } = useApi(() => adminApi.getRoutes({ page_size: 100, is_active: true }));
  const { data: assignments, loading, error, refetch } = useApi(
    () => adminApi.getAssignments({ page_size: 100 })
  );
  const busNames = Object.fromEntries((buses?.items || []).map((bus) => [
    bus.id, bus.display_name || bus.fleet_number || bus.registration_number,
  ]));
  const routeNames = Object.fromEntries((routes?.items || []).map((route) => [
    route.id, `${route.route_number} — ${route.name}`,
  ]));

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
