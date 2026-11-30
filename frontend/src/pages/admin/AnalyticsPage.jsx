import React from 'react';
import { adminApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { LoadingSpinner, ErrorState } from '../../components/common/StatusStates.jsx';
import { getCrowdInfo } from '../../utils/helpers.js';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts';

const CROWD_COLORS = { LOW: '#38a169', MODERATE: '#d69e2e', HIGH: '#dd6b20', VERY_HIGH: '#e53e3e', OVER_CAPACITY: '#9b2c2c', UNKNOWN: '#a0aec0' };

function AnalyticsPage() {
  const { data: overview, loading, error, refetch } = useApi(() => adminApi.getOverview());
  const { data: eventData, error: eventError, refetch: refetchEvents } = useApi(() => adminApi.getEventAnalytics({ hours: 24 }));

  if (loading) return <LoadingSpinner message="Loading analytics..." />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!overview) return null;

  const crowdData = Object.entries(overview.crowd_distribution || {})
    .filter(([, v]) => v > 0)
    .map(([level, count]) => ({ name: getCrowdInfo(level).label, value: count, color: CROWD_COLORS[level] || '#aaa' }));

  // Group event data by hour
  const eventChartData = [];
  if (eventData) {
    const hourMap = {};
    eventData.forEach(({ hour, event_type, count }) => {
      if (!hourMap[hour]) hourMap[hour] = { hour: hour?.split(' ')[1] || hour, ENTRY: 0, EXIT: 0 };
      hourMap[hour][event_type] = count;
    });
    Object.values(hourMap).forEach(v => eventChartData.push(v));
  }

  return (
    <div>
      <div className="alert alert-info" style={{ marginBottom: 'var(--space-lg)' }}>
        Analytics are calculated from persisted bus, occupancy, and event records. Empty charts mean no matching real records have been received.
      </div>

      <div className="grid-2" style={{ marginBottom: 'var(--space-xl)' }}>
        {/* Crowd Distribution */}
        <div className="card">
          <h3 className="card-title">Crowd Level Distribution</h3>
          {crowdData.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: 'var(--space-xl)' }}>No data</p>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie data={crowdData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label>
                  {crowdData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Summary Stats */}
        <div className="card">
          <h3 className="card-title">System Summary</h3>
          <table style={{ width: '100%' }}>
            <tbody>
              {[
                ['Total Buses', overview.total_buses],
                ['Active Buses', overview.active_buses],
                ['Total Routes', overview.total_routes],
                ['Total Stops', overview.total_stops],
                ['Total Events Processed', overview.total_events],
                ['Gateways', overview.total_gateways],
                ['Sensors', overview.total_sensors],
                ['Open Alerts', overview.unacknowledged_alerts],
              ].map(([label, val]) => (
                <tr key={label}>
                  <td style={{ padding: '0.5rem 0', color: 'var(--color-text-secondary)' }}>{label}</td>
                  <td style={{ padding: '0.5rem 0', fontWeight: 700, textAlign: 'right' }}>{val}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Event Volume Chart */}
      <div className="card">
        <h3 className="card-title">Event Volume (Last 24 Hours)</h3>
        {eventError ? <ErrorState message={eventError} onRetry={refetchEvents} /> : eventChartData.length === 0 ? (
          <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: 'var(--space-xl)' }}>No events in this period</p>
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={eventChartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="hour" fontSize={12} />
              <YAxis fontSize={12} />
              <Tooltip />
              <Legend />
              <Bar dataKey="ENTRY" fill="#38a169" name="Entry Events" />
              <Bar dataKey="EXIT" fill="#e53e3e" name="Exit Events" />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export default AnalyticsPage;
