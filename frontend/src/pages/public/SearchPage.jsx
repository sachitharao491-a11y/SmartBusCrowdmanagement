import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bus, Map, MapPin, Search as SearchIcon } from 'lucide-react';
import { publicApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { EmptyState, ErrorState, LoadingSpinner } from '../../components/common/StatusStates.jsx';

const categories = [
  { id: 'bus', label: 'Bus number', icon: Bus },
  { id: 'route', label: 'Route', icon: Map },
  { id: 'stop', label: 'Stop', icon: MapPin },
];

function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') || '');
  const [category, setCategory] = useState(params.get('type') || 'route');
  const { data, loading, error, refetch } = useApi(() => {
    if (!query.trim()) return Promise.resolve({ items: [] });
    if (category === 'bus') return publicApi.getBuses({ search: query.trim(), page_size: 25 });
    if (category === 'stop') return publicApi.getTransitStops({ search: query.trim(), page_size: 25 });
    return publicApi.getTransitRoutes({ search: query.trim(), page_size: 25 });
  }, [category, query]);
  const submit = (event) => {
    event.preventDefault();
    setParams({ ...(query ? { q: query } : {}), type: category });
    refetch();
  };
  const items = Array.isArray(data) ? data : (data?.items || []);

  return <div className="search-page">
    <div className="page-breadcrumb"><Link to="/">Home</Link><span>/</span><span>Search</span></div>
    <div className="search-intro"><span className="eyebrow">BMTC network directory</span><h1>Find your bus, route or stop</h1><p>Search the available route and service information to plan your trip.</p></div>
    <div className="search-panel card">
      <div className="search-tabs" role="tablist" aria-label="Search category">{categories.map(({ id, label, icon: Icon }) => <button type="button" role="tab" aria-selected={category === id} className={category === id ? 'selected' : ''} key={id} onClick={() => setCategory(id)}><Icon size={16} />{label}</button>)}</div>
      <form className="directory-search" onSubmit={submit}><SearchIcon size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search by ${category === 'bus' ? 'bus number or registration' : category === 'stop' ? 'stop name or code' : 'route number or name'}`} aria-label="Search the network" /><button className="btn btn-primary" type="submit">Search</button></form>
    </div>
    <section className="search-results"><div className="results-heading"><h2>{query ? `Results for “${query}”` : 'Start with a search'}</h2>{query && <span>{items.length} found</span>}</div>
      {loading && query && <LoadingSpinner message="Searching the network…" />}
      {error && <ErrorState message={error} onRetry={refetch} />}
      {!loading && !error && query && (items.length ? <div className="directory-results">{items.map((item) => {
        const Icon = category === 'bus' ? Bus : category === 'stop' ? MapPin : Map;
        const title = category === 'bus' ? (item.display_name || item.registration_number || item.fleet_number) : category === 'stop' ? (item.stop_name || item.name || item.stop_code) : (item.route_short_name || item.route_long_name || item.id);
        const subtitle = category === 'bus' ? (item.registration_number || item.vehicle_type || 'Bus service') : category === 'stop' ? (item.area || item.stop_code || 'Bus stop') : (item.route_long_name && item.route_long_name !== title ? item.route_long_name : 'BMTC route');
        const to = category === 'bus' ? `/buses/${item.id}` : category === 'route' ? `/routes/${encodeURIComponent(item.id)}` : null;
        const content = <><span className="directory-icon"><Icon size={18} /></span><span className="directory-copy"><strong>{title || 'Unnamed service'}</strong><small>{subtitle}</small></span><span className="directory-chevron">›</span></>;
        return to ? <Link className="directory-item" to={to} key={item.id}>{content}</Link> : <div className="directory-item" key={item.id}>{content}</div>;
      })}</div> : <EmptyState title="No results found" message="Try another name, number, or search category." />)}
      {!loading && !error && !query && <div className="search-hint"><SearchIcon size={18} /><span>Enter a bus number, route name, or stop to see matching services.</span></div>}
    </section>
  </div>;
}

export default SearchPage;
