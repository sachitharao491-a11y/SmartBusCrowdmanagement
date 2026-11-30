import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Map, Search } from 'lucide-react';
import { publicApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { LoadingSpinner, EmptyState, ErrorState } from '../../components/common/StatusStates.jsx';

function RoutesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const { data, loading, error, refetch } = useApi(
    () => publicApi.getTransitRoutes({ page, page_size: 25, ...(search && { search }) }),
    [page, search]
  );

  return (
    <div>
      <div className="public-page-heading"><span className="eyebrow">BMTC network directory</span><h1>Bus routes</h1><p>Browse routes and trip patterns from the available transit feed.</p></div>

      {data?.feed && (
        <div className="alert alert-info" style={{ marginBottom: 'var(--space-lg)' }}>
          Route information is from the community sourced {data.feed.publisher_name || data.feed.source_name} feed
          {data.feed.feed_version ? ` (version ${data.feed.feed_version})` : ''}. It is not an official BMTC publication.
          {data.feed.data_quality_note && <div style={{ marginTop: 'var(--space-xs)' }}>{data.feed.data_quality_note}</div>}
          {data.feed.license_name && <div style={{ marginTop: 'var(--space-xs)' }}>
            License: {data.feed.license_name}.{' '}
            {data.feed.source_url && <a href={data.feed.source_url} target="_blank" rel="noreferrer">Source</a>}
          </div>}
        </div>
      )}

      <form onSubmit={(event) => { event.preventDefault(); setPage(1); setSearchParams(search ? { q: search } : {}); refetch(); }} style={{ display: 'flex', gap: 'var(--space-sm)', marginBottom: 'var(--space-lg)', maxWidth: '520px' }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={18} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
          <input
            className="form-input"
            aria-label="Search routes"
            placeholder="Search route number, name, or feed ID"
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
            style={{ paddingLeft: '36px' }}
          />
        </div>
        <button type="submit" className="btn btn-primary">Search</button>
      </form>

      {loading && <LoadingSpinner message="Loading route data..." />}
      {error && <ErrorState message={error} onRetry={refetch} />}
      {!loading && !error && data && (data.items.length === 0 ? (
        <EmptyState title="No routes found" message={search ? 'Try a different route search.' : 'No routes are available in the imported feed.'} />
      ) : (
        <>
          <div className="grid-2">
            {data.items.map((route) => (
              <Link key={route.id} to={`/routes/${encodeURIComponent(route.id)}`} style={{ textDecoration: 'none' }}>
                <div className="card" style={{ cursor: 'pointer', height: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)', marginBottom: 'var(--space-sm)' }}>
                    <Map size={20} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                    <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 600, color: 'var(--color-primary)' }}>
                      {route.route_short_name || route.route_long_name || route.id}
                    </h2>
                  </div>
                  {route.route_long_name && route.route_long_name !== route.route_short_name && (
                    <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginBottom: 'var(--space-xs)' }}>
                      {route.route_long_name}
                    </p>
                  )}
                  <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                    Feed route ID: {route.id}
                  </p>
                </div>
              </Link>
            ))}
          </div>
          {data.total_pages > 1 && (
            <div className="pagination">
              <button disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</button>
              <span>Page {data.page} of {data.total_pages} ({data.total} feed routes)</span>
              <button disabled={page >= data.total_pages || loading} onClick={() => setPage((value) => value + 1)}>Next</button>
            </div>
          )}
        </>
      ))}
    </div>
  );
}

export default RoutesPage;
