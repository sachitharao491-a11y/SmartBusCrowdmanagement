import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { publicApi } from '../../services/api.js';
import { useApi, useAutoRefresh } from '../../hooks/useApi.js';
import OccupancyDisplay from '../../components/common/OccupancyDisplay.jsx';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';
import { Search } from 'lucide-react';

function BusListPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const { data: busData, loading: busLoading, error: busError, refetch: refetchBuses } = useApi(
    () => publicApi.getBuses({ page, page_size: 12, search: search || undefined }),
    [page, search]
  );

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refetchBuses();
    };
    const refreshFromOtherTab = (event) => {
      if (event.key === 'smartbus:buses-updated') refetchBuses();
    };
    window.addEventListener('smartbus:buses-updated', refetchBuses);
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('storage', refreshFromOtherTab);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('smartbus:buses-updated', refetchBuses);
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('storage', refreshFromOtherTab);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refetchBuses]);

  const { data: occupancy, error: occupancyError, refetch: refetchOccupancy } = useAutoRefresh(() => publicApi.getOccupancy(), 15000);

  // Build occupancy lookup
  const occMap = {};
  if (occupancy) {
    for (const occ of occupancy) {
      occMap[occ.bus_id] = occ;
    }
  }

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    refetchBuses();
  };

  return (
    <div>
      <div className="public-page-heading"><span className="eyebrow">Commuter tools</span><h1>Live bus occupancy</h1>
        <p>Find a bus and check its latest sensor-reported crowd level.</p>
      </div>

      {/* Search */}
      <form onSubmit={handleSearch} style={{ display: 'flex', gap: 'var(--space-sm)', marginBottom: 'var(--space-lg)', maxWidth: '500px' }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={18} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
          <input
            type="text"
            className="form-input"
            placeholder="Search by registration, name, or fleet number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: '36px' }}
          />
        </div>
        <button type="submit" className="btn btn-primary">Search</button>
      </form>

      {busLoading && <LoadingSpinner />}
      {busError && <ErrorState message={busError} onRetry={refetchBuses} />}
      {occupancyError && <ErrorState message={`Passenger count data unavailable: ${occupancyError}`} onRetry={refetchOccupancy} />}

      {!busLoading && !busError && busData && (
        <>
          {busData.items.length === 0 ? (
            <EmptyState title="No buses found" message={search ? 'Try a different search term.' : 'No buses are currently registered.'} />
          ) : (
            <>
              <div className="grid-3">
                {busData.items.map((bus) => (
                  <Link key={bus.id} to={`/buses/${bus.id}`} style={{ textDecoration: 'none' }}>
                    <div className="card" style={{ cursor: 'pointer', transition: 'box-shadow 0.15s' }}>
                      <h3 style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-primary)', marginBottom: 'var(--space-xs)' }}>
                        {bus.display_name || bus.registration_number}
                      </h3>
                      <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 'var(--space-sm)' }}>
                        {bus.registration_number} {bus.fleet_number ? `• ${bus.fleet_number}` : ''}
                      </p>
                      <OccupancyDisplay occupancy={occMap[bus.id]} compact />
                      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 'var(--space-sm)' }}>
                        Capacity: {bus.capacity}{bus.vehicle_type ? ` • ${bus.vehicle_type}` : ''}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>

              {/* Pagination */}
              {busData.total_pages > 1 && (
                <div className="pagination">
                  <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                    Page {busData.page} of {busData.total_pages}
                  </span>
                  <button disabled={page >= busData.total_pages} onClick={() => setPage(p => p + 1)}>Next</button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export default BusListPage;
