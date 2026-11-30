import React from 'react';
import { adminApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { formatDateTime } from '../../utils/helpers.js';
import { Check } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth.jsx';

function AlertsPage() {
  const { user } = useAuth();
  const { data, loading, error, refetch } = useApi(() => adminApi.getAlerts({ page_size: 50 }));

  const handleAcknowledge = async (alertId) => {
    try {
      await adminApi.acknowledgeAlert(alertId, { acknowledged_by: user?.email || 'admin' });
      refetch();
    } catch (err) { alert(err.message); }
  };

  if (loading) return <LoadingSpinner />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  const severityColors = { critical: 'var(--color-danger)', high: '#dd6b20', medium: 'var(--color-warning)', low: 'var(--color-info)' };

  return (
    <div>
      {data?.items?.length === 0 ? (
        <EmptyState title="No alerts" message="Everything is running smoothly." />
      ) : (
        <div className="card">
          <div className="table-container">
            <table className="table">
              <thead><tr><th>Severity</th><th>Type</th><th>Title</th><th>Details</th><th>Created</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {data?.items?.map((alert) => (
                  <tr key={alert.id}>
                    <td>
                      <span style={{
                        display: 'inline-block', width: 10, height: 10, borderRadius: '50%',
                        backgroundColor: severityColors[alert.severity] || '#aaa', marginRight: '0.3rem',
                      }} />
                      {alert.severity}
                    </td>
                    <td style={{ fontSize: 'var(--text-xs)' }}>{alert.alert_type}</td>
                    <td style={{ fontWeight: 600 }}>{alert.title}</td>
                    <td style={{ fontSize: 'var(--text-xs)', maxWidth: '250px', overflow: 'hidden', textOverflow: 'ellipsis' }}>{alert.details || '—'}</td>
                    <td style={{ fontSize: 'var(--text-xs)' }}>{formatDateTime(alert.created_at)}</td>
                    <td>
                      {alert.is_acknowledged
                        ? <span className="badge badge-active">Acknowledged</span>
                        : <span className="badge badge-stale">Open</span>}
                    </td>
                    <td>
                      {!alert.is_acknowledged && (
                        <button className="btn btn-success btn-sm" onClick={() => handleAcknowledge(alert.id)}>
                          <Check size={14} /> Ack
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default AlertsPage;
