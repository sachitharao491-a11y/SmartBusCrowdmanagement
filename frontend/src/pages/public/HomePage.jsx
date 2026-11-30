import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, ArrowRight, Bus, Clock3, Filter, Map, MapPin, Search, ShieldCheck, Signal, Sparkles, TrendingUp, Users } from 'lucide-react';
import { publicApi } from '../../services/api.js';
import { useApi } from '../../hooks/useApi.js';
import { LoadingSpinner, ErrorState } from '../../components/common/StatusStates.jsx';

const features = [
  { icon: Activity, title: 'Live bus occupancy', description: 'Crowd level on every bus', to: '/buses', tag: 'Live data' },
  { icon: Map, title: 'Network map', description: 'Explore routes and stops', to: '/map' },
  { icon: Search, title: 'Route & stop search', description: 'Find a route or stop', to: '/search' },
  { icon: Clock3, title: 'Bus arrivals', description: 'Next buses at your stop', to: '/arrivals' },
  { icon: MapPin, title: 'Live bus tracking', description: 'See buses on the map', to: '/tracking' },
  { icon: Users, title: 'Stop crowd monitor', description: 'How busy each stop is', to: '/stops/crowd' },
  { icon: Sparkles, title: 'Smart boarding', description: 'Best stop to board from', to: '/recommend/boarding' },
  { icon: TrendingUp, title: 'Route planner', description: 'Less-crowded route options', to: '/recommend/route' },
  { icon: Filter, title: 'Route comparison', description: 'Compare routes side by side', to: '/compare' },
  { icon: Map, title: 'Crowd heatmap', description: 'Busy areas at a glance', to: '/heatmap' },
  { icon: ShieldCheck, title: 'Help & features', description: 'How the system works', to: '/about' },
];

function HomePage() {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { data: occupancy, loading, error, refetch } = useApi(() => publicApi.getOccupancy());
  const summary = useMemo(() => {
    if (!Array.isArray(occupancy)) return null;
    const available = occupancy.filter((bus) => Number.isFinite(Number(bus.occupancy_percentage)));
    const average = available.length ? Math.round(available.reduce((sum, bus) => sum + Number(bus.occupancy_percentage), 0) / available.length) : null;
    const crowded = available.filter((bus) => Number(bus.occupancy_percentage) > 90).length;
    return { total: occupancy.length, average, crowded };
  }, [occupancy]);
  const search = (event) => {
    event.preventDefault();
    navigate(`/search?q=${encodeURIComponent(query)}`);
  };

  return <div className="home-page">
    <section className="home-hero">
      <div className="hero-copy">
        <span className="eyebrow"><span className="live-dot" /> BMTC · Bengaluru</span>
        <h1>Know how crowded your bus is, before it arrives.</h1>
        <p>Plan your journey with bus occupancy and route information from the Smart Bus network.</p>
        <form className="hero-search" onSubmit={search}>
          <Search size={19} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search bus, route, or stop" placeholder="Search bus number, route or stop…" />
          <button type="submit">Search <ArrowRight size={16} /></button>
        </form>
        <div className="quick-links"><Link to="/search">Find a route <ArrowRight size={14} /></Link><Link to="/map">Explore the network <ArrowRight size={14} /></Link></div>
      </div>
    </section>

    <section className="summary-section" aria-label="Live service summary">
      <div className="section-heading"><div><span className="eyebrow">Network at a glance</span><h2>Live service summary</h2></div><span className="updated-label"><span className="live-dot" /> Updates from bus sensors</span></div>
      {loading && <LoadingSpinner message="Loading live network data…" />}
      {error && <ErrorState message={error} onRetry={refetch} />}
      {!loading && !error && <div className="summary-grid">
        <div className="summary-card"><span className="summary-icon"><Bus size={18} /></span><span className="summary-label">Buses reporting</span><strong>{summary?.total ?? '—'}</strong><small>with occupancy data</small></div>
        <div className="summary-card"><span className="summary-icon"><Activity size={18} /></span><span className="summary-label">Average occupancy</span><strong>{summary?.average == null ? '—' : `${summary.average}%`}</strong><small>across reporting buses</small></div>
        <div className="summary-card"><span className="summary-icon"><Signal size={18} /></span><span className="summary-label">Overcrowded buses</span><strong>{summary?.crowded ?? '—'}</strong><small>above 90% capacity</small></div>
        <div className="summary-card summary-note"><span className="summary-icon"><ShieldCheck size={18} /></span><span className="summary-label">Data you can trust</span><strong>Sensor based</strong><small>Counts are estimates from onboard sensors</small></div>
      </div>}
    </section>

    <section className="feature-section">
      <div className="section-heading"><div><span className="eyebrow">Commuter tools</span><h2>Plan a better journey</h2></div><Link className="text-link" to="/about">About the system <ArrowRight size={15} /></Link></div>
      <div className="feature-grid">{features.map(({ icon: Icon, title, description, to, tag }) => <Link className="feature-card" key={title} to={to}>
        <span className="feature-icon"><Icon size={20} /></span><span className="feature-content"><strong>{title}</strong><small>{description}</small></span>{tag && <span className="feature-tag">{tag}</span>}<ArrowRight className="feature-arrow" size={17} />
      </Link>)}</div>
    </section>
    <section className="trust-strip"><div className="trust-mark"><ShieldCheck size={19} /></div><p><strong>Privacy by design.</strong> Passenger counts are anonymous. The system uses onboard sensors and does not identify or track individual passengers.</p><Link to="/about">Learn more <ArrowRight size={14} /></Link></section>
  </div>;
}

export default HomePage;
