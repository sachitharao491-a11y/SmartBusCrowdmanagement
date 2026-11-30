import React, { useState } from 'react';
import { adminApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { formatDateTime } from '../../utils/helpers.js';

function EventsPage() {
  const [page, setPage] = useState(1);
  const [busFilter, setBusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const { data, loading, error, refetch } = useApi(
    () => adminApi.getEvents({
      page, page_size: 30,
      ...(busFilter && { bus_id: busFilter }),
      ...(typeFilter && { event_type: typeFilter }),
      ...(statusFilter && { processing_status: statusFilter }),
    }),
    [page, busFilter, typeFilter, statusFilter]
  );

  if (loading && !data) return <LoadingSpinner />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <div>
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
