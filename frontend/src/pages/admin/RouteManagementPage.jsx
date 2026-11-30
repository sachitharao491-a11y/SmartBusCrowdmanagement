import React, { useState } from 'react';
import { adminApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { Plus, Edit, Trash2 } from 'lucide-react';

function RouteManagementPage() {
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [form, setForm] = useState({ route_number: '', name: '', description: '', is_active: true });
  const [formError, setFormError] = useState('');
  const { data, loading, error, refetch } = useApi(() => adminApi.getRoutes({ page_size: 50 }));

  const openCreate = () => { setEditItem(null); setForm({ route_number: '', name: '', description: '', is_active: true }); setFormError(''); setShowModal(true); };
  const openEdit = (item) => { setEditItem(item); setForm({ route_number: item.route_number, name: item.name, description: item.description || '', is_active: item.is_active }); setFormError(''); setShowModal(true); };

  const handleSubmit = async (e) => {
    e.preventDefault(); setFormError('');
    try {
      const payload = { ...form };
      if (!payload.description) delete payload.description;
      if (editItem) await adminApi.updateRoute(editItem.id, payload);
      else await adminApi.createRoute(payload);
      setShowModal(false); refetch();
    } catch (err) { setFormError(err.message); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this route?')) return;
    try { await adminApi.deleteRoute(id); refetch(); } catch (err) { alert(err.message); }
  };

  if (loading) return <LoadingSpinner />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-lg)' }}>
        <span />
        <button className="btn btn-primary" onClick={openCreate}><Plus size={16} /> Add Route</button>
      </div>

      {data?.items?.length === 0 ? (
        <EmptyState title="No routes" message="Add your first route." />
      ) : (
        <div className="card">
          <div className="table-container">
            <table className="table">
              <thead><tr><th>Route #</th><th>Name</th><th>Description</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {data?.items?.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>{item.route_number}</td>
                    <td>{item.name}</td>
                    <td style={{ maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.description || '—'}</td>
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
            <h3 className="modal-title">{editItem ? 'Edit Route' : 'Add New Route'}</h3>
            {formError && <div className="alert alert-danger">{formError}</div>}
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label">Route Number *</label>
                <input className="form-input" value={form.route_number} onChange={(e) => setForm({ ...form, route_number: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">Name *</label>
                <input className="form-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div className="form-group">
                <label className="form-label">Description</label>
                <textarea className="form-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows="3" />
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

export default RouteManagementPage;
