import React, { useState } from 'react';
import { adminApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { Plus, Edit, Trash2 } from 'lucide-react';

function StopManagementPage() {
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState({ name: '', latitude: '', longitude: '', description: '', is_active: true });
  const [formError, setFormError] = useState('');
  const { data, loading, error, refetch } = useApi(() => adminApi.getStops({ page_size: 50 }));

  const openCreate = () => { setEditItem(null); setForm({ name: '', latitude: '', longitude: '', description: '', is_active: true }); setFormError(''); setShowModal(true); };
  const openEdit = (item) => { setEditItem(item); setForm({ name: item.name, latitude: item.latitude || '', longitude: item.longitude || '', description: item.description || '', is_active: item.is_active }); setFormError(''); setShowModal(true); };

  const handleSubmit = async (e) => {
    e.preventDefault(); setFormError('');
    try {
      const payload = { ...form };
      payload.latitude = payload.latitude ? parseFloat(payload.latitude) : null;
      payload.longitude = payload.longitude ? parseFloat(payload.longitude) : null;
      if (!payload.description) delete payload.description;
      if (editItem) await adminApi.updateStop(editItem.id, payload);
      else await adminApi.createStop(payload);
      setShowModal(false); refetch();
    } catch (err) { setFormError(err.message); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this stop?')) return;
    try { await adminApi.deleteStop(id); refetch(); } catch (err) { alert(err.message); }
  };

  if (loading) return <LoadingSpinner />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-lg)' }}>
        <span />
        <button className="btn btn-primary" onClick={openCreate}><Plus size={16} /> Add Stop</button>
      </div>

      {data?.items?.length === 0 ? (
        <EmptyState title="No stops" message="Add your first stop." />
      ) : (
        <div className="card">
          <div className="table-container">
            <table className="table">
              <thead><tr><th>Name</th><th>Latitude</th><th>Longitude</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {data?.items?.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>{item.name}</td>
                    <td>{item.latitude?.toFixed(4) || '—'}</td>
                    <td>{item.longitude?.toFixed(4) || '—'}</td>
                    <td><span className={`badge ${item.is_active ? 'badge-active' : 'badge-inactive'}`}>{item.is_active ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => openEdit(item)}><Edit size={14} /></button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete(item.id)}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">{editItem ? 'Edit Stop' : 'Add New Stop'}</h3>
            {formError && <div className="alert alert-danger">{formError}</div>}
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label">Stop Name *</label>
                <input className="form-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">Latitude</label>
                  <input type="number" step="any" className="form-input" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} />
                </div>
                <div className="form-group">
                  <label className="form-label">Longitude</label>
                  <input type="number" step="any" className="form-input" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Description</label>
                <textarea className="form-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows="2" />
              </div>
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Active
                </label>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">{editItem ? 'Update' : 'Create'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default StopManagementPage;
