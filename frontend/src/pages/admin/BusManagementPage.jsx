import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { adminApi } from '../../services/api.js';
import { useApi, useAutoRefresh } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { Plus, Edit, Trash2, RotateCcw, Radio, Unplug, MapPin } from 'lucide-react';
import { getCrowdInfo } from '../../utils/helpers.js';

function BusManagementPage() {
  const [searchParams] = useSearchParams();
  const search = searchParams.get('search') || '';
  const [page, setPage] = useState(1);
  const [showModal, setShowModal] = useState(false);
  const [editBus, setEditBus] = useState(null);
  const [form, setForm] = useState({ registration_number: '', capacity: '', display_name: '', fleet_number: '', vehicle_type: '', is_active: true });
  const [formError, setFormError] = useState('');
  const [sensorBus, setSensorBus] = useState(null);
  const [sensorForm, setSensorForm] = useState({ gateway_identifier: '', sensor_identifier: '', serial_port: '', baud_rate: 9600, sensor_type: 'IR_BEAM', position: 'entry' });
  const [sensorError, setSensorError] = useState('');
  const [stopsBus, setStopsBus] = useState(null);
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [selectedStopId, setSelectedStopId] = useState('');
  const [stopsError, setStopsError] = useState('');
  const [stopsSaving, setStopsSaving] = useState(false);

  const { data, loading, error, refetch } = useApi(() => adminApi.getBuses({ page, page_size: 20, is_active: true, ...(search && { search }) }), [page, search]);
  const { data: snapshots, loading: snapshotLoading, error: snapshotError, refetch: refetchSnapshots } = useAutoRefresh(() => adminApi.getSnapshots(), 10000);
  const { data: gatewayData, error: gatewayError, refetch: refetchGateways } = useAutoRefresh(() => adminApi.getGateways({ page_size: 100 }), 10000);
  const { data: sensorData, error: sensorDataError, refetch: refetchSensors } = useApi(() => adminApi.getSensors({ page_size: 100 }));
  const { data: routeData, error: routeDataError, refetch: refetchRoutes } = useApi(() => adminApi.getRoutes({ page_size: 100 }));
  const { data: assignmentData, error: assignmentDataError, refetch: refetchAssignments } = useApi(() => adminApi.getAssignments({ page_size: 100, is_active: true }));
  const { data: stopData, error: stopDataError, refetch: refetchStops } = useApi(() => adminApi.getStops({ page_size: 100 }));
  const { data: routeStops, loading: routeStopsLoading, error: routeStopsError, refetch: refetchRouteStops } = useApi(
    () => selectedRouteId ? adminApi.getRouteStops(selectedRouteId) : Promise.resolve([]), [selectedRouteId]
  );

  const snapshotMap = {};
  if (snapshots) snapshots.forEach(s => { snapshotMap[s.bus_id] = s; });

  const openCreate = () => { setEditBus(null); setForm({ registration_number: '', capacity: '', display_name: '', fleet_number: '', vehicle_type: '', is_active: true }); setFormError(''); setShowModal(true); };
  const openEdit = (bus) => { setEditBus(bus); setForm({ registration_number: bus.registration_number, capacity: bus.capacity, display_name: bus.display_name || '', fleet_number: bus.fleet_number || '', vehicle_type: bus.vehicle_type || '', is_active: bus.is_active }); setFormError(''); setShowModal(true); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    try {
      const payload = { ...form, capacity: parseInt(form.capacity) };
      if (!payload.display_name) delete payload.display_name;
      if (!payload.fleet_number) delete payload.fleet_number;
      if (!payload.vehicle_type) delete payload.vehicle_type;
      if (editBus) { await adminApi.updateBus(editBus.id, payload); }
      else { await adminApi.createBus(payload); }
      setShowModal(false); await refetch();
    } catch (err) { setFormError(err.message); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Archive this bus? Its passenger and event history will be preserved, and any sensor will be disconnected.')) return;
    try { await adminApi.deleteBus(id); await refetch(); } catch (err) { alert(err.message); }
  };

  const handleReset = async (busId) => {
    if (!window.confirm('Reset occupancy to 0?')) return;
    try { await adminApi.resetOccupancy(busId); refetch(); } catch (err) { alert(err.message); }
  };

  const openSensorSetup = (bus, gateway = null) => {
    setSensorBus(bus);
    const linkedSensor = sensorData?.items?.find(s => s.gateway_id === gateway?.id);
    setSensorForm({ gateway_identifier: gateway?.gateway_identifier || '', sensor_identifier: linkedSensor?.sensor_identifier || '', serial_port: gateway?.serial_port || '', baud_rate: gateway?.baud_rate || 9600, sensor_type: linkedSensor?.sensor_type || 'IR_BEAM', position: linkedSensor?.position || 'entry' });
    setSensorError('');
  };
  const handleSensorConnect = async (e) => {
    e.preventDefault(); setSensorError('');
    try {
      await adminApi.connectSensorToBus(sensorBus.id, { ...sensorForm, baud_rate: Number(sensorForm.baud_rate) });
      setSensorBus(null); await refetchGateways(); await refetchSensors();
    } catch (err) { setSensorError(err.message); }
  };
  const handleSensorDisconnect = async (gateway) => {
    if (!window.confirm(`Disconnect ${gateway.gateway_identifier} from this bus? Historical readings will be retained.`)) return;
    try { await adminApi.updateGateway(gateway.id, { bus_id: null }); await refetchGateways(); }
    catch (err) { alert(err.message); }
  };

  const openStops = (bus) => {
    const activeAssignment = assignmentData?.items?.find((assignment) => assignment.bus_id === bus.id && assignment.is_active);
    setStopsBus(bus);
    setSelectedRouteId(activeAssignment?.route_id || '');
    setSelectedStopId('');
    setStopsError('');
  };

  const assignedRoute = assignmentData?.items?.find((assignment) => assignment.bus_id === stopsBus?.id && assignment.is_active);
  const routeIsAssignedToBus = assignedRoute?.route_id === selectedRouteId;
  const currentRouteStops = routeStops || [];
  const availableStops = (stopData?.items || []).filter((stop) => stop.is_active && !currentRouteStops.some((routeStop) => routeStop.stop_id === stop.id));

  const handleAssignRoute = async () => {
    if (!stopsBus || !selectedRouteId) return;
    setStopsError('');
    try {
      if (assignedRoute && assignedRoute.route_id !== selectedRouteId && !window.confirm('Change this bus to the selected route? Its stop list will come from the new route.')) return;
      await adminApi.createAssignment({ bus_id: stopsBus.id, route_id: selectedRouteId });
      await refetchAssignments();
    } catch (err) { setStopsError(err.message); }
  };

  const handleAddStop = async (event) => {
    event.preventDefault();
    if (!stopsBus || !selectedRouteId || !routeIsAssignedToBus || !selectedStopId) return;
    setStopsError('');
    setStopsSaving(true);
    try {
      const nextOrder = currentRouteStops.reduce((max, item) => Math.max(max, Number(item.stop_order) || 0), 0) + 1;
      await adminApi.addRouteStop({ route_id: selectedRouteId, stop_id: selectedStopId, stop_order: nextOrder });
      setSelectedStopId('');
      await refetchRouteStops();
    } catch (err) { setStopsError(err.message); }
    finally { setStopsSaving(false); }
  };

  if (loading) return <LoadingSpinner />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <div>
      {gatewayError && <div className="alert alert-danger">Sensor status could not be loaded. <button className="btn btn-secondary btn-sm" onClick={refetchGateways}>Retry</button></div>}
      {sensorDataError && <div className="alert alert-danger">Sensor configuration could not be loaded. <button className="btn btn-secondary btn-sm" onClick={refetchSensors}>Retry</button></div>}
      {snapshotError && <div className="alert alert-danger">Passenger count data could not be loaded. <button className="btn btn-secondary btn-sm" onClick={refetchSnapshots}>Retry</button></div>}
      {(routeDataError || assignmentDataError || stopDataError) && <div className="alert alert-danger">Route and stop options could not be loaded. <button className="btn btn-secondary btn-sm" onClick={() => { refetchRoutes(); refetchAssignments(); refetchStops(); }}>Retry</button></div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-lg)' }}>
        <span />
        <button className="btn btn-primary" onClick={openCreate}><Plus size={16} /> Add Bus</button>
      </div>

      {data?.items?.length === 0 ? (
        <EmptyState title="No buses registered" message="No buses have been registered yet. Add a bus to get started." />
      ) : (
        <div className="card">
          <div className="table-container">
            <table className="table">
              <thead><tr><th>Registration</th><th>Display Name</th><th>Capacity</th><th>Status</th><th>Passenger count</th><th>Level</th><th>Sensor</th><th>Actions</th></tr></thead>
              <tbody>
                {data?.items?.map((bus) => {
                  const snap = snapshotMap[bus.id];
                  const crowd = snap ? getCrowdInfo(snap.crowd_level) : null;
                  const gateway = gatewayData?.items?.find(g => g.bus_id === bus.id);
                  return (
                    <tr key={bus.id}>
                      <td style={{ fontWeight: 600 }}>{bus.registration_number}</td>
                      <td>{bus.display_name || '—'}</td>
                      <td>{bus.capacity}</td>
                      <td><span className={`badge ${bus.is_active ? 'badge-active' : 'badge-inactive'}`}>{bus.is_active ? 'Active' : 'Inactive'}</span></td>
                      <td title={snap?.updated_at ? `Updated ${new Date(snap.updated_at).toLocaleString()}` : undefined}>
                        {snapshotLoading && !snap ? 'Loading…' : snap && snap.data_quality !== 'UNAVAILABLE' && !snap.is_simulated ? <>
                          <strong>{snap.current_occupancy}/{snap.capacity}</strong>
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{snap.data_quality} · {snap.updated_at ? new Date(snap.updated_at).toLocaleTimeString() : ''}</div>
                        </> : 'No count received'}
                      </td>
                      <td>{crowd ? <span className={`badge ${crowd.className}`}>{crowd.label}</span> : '—'}</td>
                      <td>{gatewayError ? 'Status unavailable' : !gatewayData ? 'Checking…' : gateway ? <><span className={`badge badge-${gateway.connection_state === 'connected' ? 'active' : gateway.connection_state === 'error' ? 'stale' : 'delayed'}`}>{gateway.connection_state.replace('_', ' ')}</span><div style={{ fontSize: 'var(--text-xs)' }}>{gateway.gateway_identifier}</div></> : 'No sensor connected'}</td>
                      <td>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <button className="btn btn-secondary btn-sm" onClick={() => openStops(bus)} disabled={!routeData || !assignmentData || !stopData} title="Assign this bus to a route and manage its stops"><MapPin size={14} /></button>
                          {gateway ? <>
                            <button className="btn btn-secondary btn-sm" onClick={() => openSensorSetup(bus, gateway)} title="Change sensor configuration"><Radio size={14} /></button>
                            <button className="btn btn-secondary btn-sm" onClick={() => handleSensorDisconnect(gateway)} title="Disconnect sensor"><Unplug size={14} /></button>
                          </> : <button className="btn btn-secondary btn-sm" onClick={() => openSensorSetup(bus)} title="Connect sensor"><Radio size={14} /></button>}
                          <button className="btn btn-secondary btn-sm" onClick={() => openEdit(bus)} title="Edit"><Edit size={14} /></button>
                          <button className="btn btn-secondary btn-sm" onClick={() => handleReset(bus.id)} title="Reset occupancy"><RotateCcw size={14} /></button>
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(bus.id)} title="Archive bus"><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {data?.total_pages > 1 && (
            <div className="pagination">
              <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <span style={{ fontSize: 'var(--text-sm)' }}>Page {data.page} of {data.total_pages}</span>
              <button disabled={page >= data.total_pages} onClick={() => setPage(p => p + 1)}>Next</button>
            </div>
          )}
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">{editBus ? 'Edit Bus' : 'Add New Bus'}</h3>
            {formError && <div className="alert alert-danger">{formError}</div>}
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label">Registration Number *</label>
                <input className="form-input" value={form.registration_number} onChange={(e) => setForm({ ...form, registration_number: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">Display Name</label>
                <input className="form-input" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
              </div>
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">Capacity *</label>
                  <input type="number" className="form-input" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} min="1" max="500" required />
                </div>
                <div className="form-group">
                  <label className="form-label">Vehicle Type</label>
                  <input className="form-input" value={form.vehicle_type} onChange={(e) => setForm({ ...form, vehicle_type: e.target.value })} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Fleet Number</label>
                <input className="form-input" value={form.fleet_number} onChange={(e) => setForm({ ...form, fleet_number: e.target.value })} />
              </div>
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                  Active
                </label>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">{editBus ? 'Update' : 'Create'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {sensorBus && (
        <div className="modal-overlay" onClick={() => setSensorBus(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Connect Sensor to {sensorBus.registration_number}</h3>
            <p className="alert alert-info">Saving records the association. Connected status appears only after the local receiver opens this COM port and reports a heartbeat.</p>
            {sensorError && <div className="alert alert-danger">{sensorError}</div>}
            <form onSubmit={handleSensorConnect}>
              <div className="form-group"><label className="form-label">Gateway / Arduino identifier *</label><input className="form-input" value={sensorForm.gateway_identifier} onChange={(e) => setSensorForm({ ...sensorForm, gateway_identifier: e.target.value })} required /></div>
              <div className="form-group"><label className="form-label">Sensor identifier *</label><input className="form-input" value={sensorForm.sensor_identifier} onChange={(e) => setSensorForm({ ...sensorForm, sensor_identifier: e.target.value })} required /></div>
              <div className="grid-2">
                <div className="form-group"><label className="form-label">Serial port *</label><input className="form-input" placeholder="COM3" value={sensorForm.serial_port} onChange={(e) => setSensorForm({ ...sensorForm, serial_port: e.target.value })} required /></div>
                <div className="form-group"><label className="form-label">Baud rate *</label><input type="number" min="300" max="2000000" className="form-input" value={sensorForm.baud_rate} onChange={(e) => setSensorForm({ ...sensorForm, baud_rate: e.target.value })} required /></div>
              </div>
              <div className="grid-2">
                <div className="form-group"><label className="form-label">Sensor type</label><select className="form-select" value={sensorForm.sensor_type} onChange={(e) => setSensorForm({ ...sensorForm, sensor_type: e.target.value })}><option value="IR_BEAM">IR Beam</option><option value="TOF">Time of Flight</option><option value="ULTRASONIC">Ultrasonic</option></select></div>
                <div className="form-group"><label className="form-label">Position</label><select className="form-select" value={sensorForm.position} onChange={(e) => setSensorForm({ ...sensorForm, position: e.target.value })}><option value="entry">Entry</option><option value="exit">Exit</option></select></div>
              </div>
              <div className="modal-actions"><button type="button" className="btn btn-secondary" onClick={() => setSensorBus(null)}>Cancel</button><button type="submit" className="btn btn-primary">Save association</button></div>
            </form>
          </div>
        </div>
      )}

      {stopsBus && (
        <div className="modal-overlay" onClick={() => setStopsBus(null)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <h3 className="modal-title">Routes and stops · {stopsBus.registration_number}</h3>
            <p className="alert alert-info">Stops belong to a route and are shared with every bus assigned to that route. Choose the route this bus serves, then add the stops in travel order.</p>
            {stopsError && <div className="alert alert-danger" role="alert">{stopsError}</div>}
            <div className="form-group">
              <label className="form-label" htmlFor="bus-route-select">Bus route</label>
              <select id="bus-route-select" className="form-select" value={selectedRouteId} onChange={(event) => { setSelectedRouteId(event.target.value); setSelectedStopId(''); setStopsError(''); }}>
                <option value="">Choose a route</option>
                {(routeData?.items || []).filter((route) => route.is_active).map((route) => <option key={route.id} value={route.id}>{route.route_number} · {route.name}</option>)}
              </select>
            </div>
            {!routeData?.items?.length && <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>Create a route first in <Link to="/admin/routes">Route Management</Link>.</p>}
            {selectedRouteId && !routeIsAssignedToBus && <button className="btn btn-secondary" type="button" onClick={handleAssignRoute}>
              {assignedRoute ? 'Change bus route' : 'Assign route to bus'}
            </button>}
            {selectedRouteId && routeStopsError && <div className="alert alert-danger">Could not load route stops: {routeStopsError}</div>}
            {selectedRouteId && routeStopsLoading ? <p>Loading assigned stops…</p> : selectedRouteId && <>
              <h4 style={{ margin: 'var(--space-md) 0 var(--space-sm)' }}>Assigned stops</h4>
              {!currentRouteStops.length ? <p style={{ color: 'var(--color-text-muted)', marginBottom: 'var(--space-md)' }}>No stops assigned to this route yet.</p> : <ol style={{ paddingLeft: '1.5rem', marginBottom: 'var(--space-md)' }}>
                {currentRouteStops.map((routeStop) => <li key={routeStop.id} style={{ padding: '3px 0' }}>{routeStop.stop_order}. {routeStop.stop?.name || 'Unnamed stop'}</li>)}
              </ol>}
              {!routeIsAssignedToBus && <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>Assign this route to the bus before adding a stop.</p>}
              {routeIsAssignedToBus && <form onSubmit={handleAddStop}>
                {!availableStops.length ? <p style={{ color: 'var(--color-text-muted)' }}>No additional active stops available. <Link to="/admin/stops">Manage stops</Link>.</p> : <div className="grid-2" style={{ alignItems: 'end' }}>
                  <label className="form-group"><span className="form-label">Add a stop</span><select className="form-select" value={selectedStopId} onChange={(event) => setSelectedStopId(event.target.value)} required>
                    <option value="">Choose a stop</option>
                    {availableStops.map((stop) => <option key={stop.id} value={stop.id}>{stop.name}</option>)}
                  </select></label>
                  <button className="btn btn-primary" type="submit" disabled={stopsSaving || routeStopsLoading || !selectedStopId}>{stopsSaving ? 'Adding stop…' : 'Assign stop'}</button>
                </div>}
              </form>}
            </>}
            <div className="modal-actions"><button className="btn btn-secondary" type="button" onClick={() => setStopsBus(null)}>Done</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

export default BusManagementPage;
