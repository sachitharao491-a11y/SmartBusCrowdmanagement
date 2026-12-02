import React, { useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';
import {
  Activity, AlertTriangle, BarChart3, Bus, ChevronLeft, ChevronRight, Clock3, Cpu,
  Database, Gauge, LayoutDashboard, LogOut, Map, MapPin, Menu, Radio,
  Search, Settings2, ShieldCheck, TrendingUp, Upload, Filter, Compass,
} from 'lucide-react';

const groups = [
  { label: 'Overview', items: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard }] },
  { label: 'Operations', items: [
    { to: '/admin/live', label: 'Live fleet', icon: Gauge },
    { to: '/admin/counts', label: 'Passenger counts', icon: Activity },
    { to: '/admin/buses', label: 'Bus management', icon: Bus },
    { to: '/admin/sensors', label: 'Sensor management', icon: Cpu },
    { to: '/admin/assignments', label: 'Bus-route assignments', icon: Settings2 },
    { to: '/admin/allocation', label: 'Demand-based allocation', icon: TrendingUp },
  ] },
  { label: 'Network', items: [
    { to: '/admin/stops', label: 'Stop management', icon: MapPin },
    { to: '/admin/routes', label: 'Route management', icon: Map },
    { to: '/admin/route-mapping', label: 'BMTC route mapping', icon: Radio },
    { to: '/admin/timetables', label: 'Timetable & arrivals', icon: Clock3 },
    { to: '/admin/compare', label: 'Route comparison', icon: Filter },
    { to: '/admin/planner', label: 'Route planner', icon: TrendingUp },
    { to: '/admin/boarding', label: 'Smart boarding', icon: Compass },
  ] },
  { label: 'Data & insights', items: [
    { to: '/admin/upload', label: 'Data upload', icon: Upload },
    { to: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
    { to: '/admin/predictions', label: 'Predictions', icon: Activity },
    { to: '/admin/heatmaps', label: 'Heatmaps', icon: Map },
    { to: '/admin/integrity', label: 'Data integrity', icon: ShieldCheck },
  ] },
  { label: 'Control', items: [{ to: '/admin/alerts', label: 'Alerts', icon: AlertTriangle }] },
];

function AdminLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const current = groups.flatMap((group) => group.items).find((item) => item.to === location.pathname) || { label: 'Admin Console', to: '/admin' };
  const logoutAndReturn = () => { logout(); navigate('/admin/login'); };
  const submitSearch = (event) => { event.preventDefault(); navigate(`/admin/buses${globalSearch.trim() ? `?search=${encodeURIComponent(globalSearch.trim())}` : ''}`); };
  const initials = (user?.display_name || user?.email || 'AD').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  return <div className={`admin-shell ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
    <aside className="admin-sidebar">
      <Link className="admin-brand" to="/admin"><span className="admin-brand-icon"><Bus size={19} /></span>{!collapsed && <span><strong>Smart Bus</strong><small>BMTC · Operations</small></span>}</Link>
      <button className="sidebar-collapse" type="button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>{collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>
      <nav className="admin-nav" aria-label="Admin navigation">{groups.map((group) => <section className="admin-nav-group" key={group.label}>{!collapsed && <h2>{group.label}</h2>}{group.items.map(({ to, label, icon: Icon }) => <Link onClick={() => setMobileOpen(false)} title={collapsed ? label : undefined} aria-current={location.pathname === to ? 'page' : undefined} className={`admin-nav-link ${location.pathname === to ? 'active' : ''}`} key={to} to={to}><Icon size={17} /><span>{label}</span></Link>)}</section>)}</nav>
      <div className="admin-sidebar-bottom"><Link to="/" className="admin-public-link"><Bus size={16} /><span>Public portal</span></Link><button type="button" className="admin-logout" onClick={logoutAndReturn}><LogOut size={16} /><span>Sign out</span></button></div>
    </aside>
    {mobileOpen && <button className="admin-scrim" type="button" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
    <div className="admin-workspace">
      <header className="admin-topbar"><button type="button" className="admin-mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu size={19} /></button><div className="admin-crumb"><Link to="/admin">Admin</Link><span>/</span><strong>{current.label}</strong></div><form className="admin-global-search" onSubmit={submitSearch}><Search size={16} /><input value={globalSearch} onChange={(event) => setGlobalSearch(event.target.value)} aria-label="Search buses" placeholder="Search buses…" /></form><Link to="/admin/alerts" className="admin-bell" aria-label="Open alerts"><AlertTriangle size={18} /></Link><button type="button" className="admin-user" title={user?.email || 'Administrator'}><span className="admin-avatar">{initials}</span><span className="admin-user-name">{user?.display_name || 'Administrator'}</span></button></header>
      <main className="admin-content"><div className="admin-page-heading"><div><span className="eyebrow">Smart Bus · Operator workspace</span><h1>{current.label}</h1></div><span className="admin-session"><span className="live-dot" /> Authenticated session</span></div><Outlet /></main>
      <footer className="admin-footer"><span><Database size={13} /> Smart Bus Crowd Management</span><span>Operational data from configured sensors and routes</span></footer>
    </div>
  </div>;
}

export default AdminLayout;
