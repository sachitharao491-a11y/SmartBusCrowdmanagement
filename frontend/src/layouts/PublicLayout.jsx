import React, { useState } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { Bus, Map, Info, Menu, X, Search } from 'lucide-react';

function PublicLayout() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const navLinks = [
    { to: '/', label: 'Home' }, { to: '/buses', label: 'Live buses', icon: Bus },
    { to: '/map', label: 'Network map', icon: Map }, { to: '/search', label: 'Search', icon: Search },
    { to: '/about', label: 'Help', icon: Info },
  ];
  return <div className="public-shell">
    <header className="public-header">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label="Smart Bus home"><span className="brand-mark"><Bus size={21} /></span><span className="brand-name"><strong>Smart Bus</strong><small>BMTC · Bengaluru</small></span></Link>
        <nav className={`public-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
          {navLinks.map(({ to, label }) => <Link onClick={() => setMenuOpen(false)} key={to} to={to} className={location.pathname === to ? 'active' : ''}>{label}</Link>)}
        </nav>
        <div className="header-actions"><span className="sync-status"><span className="live-dot" /><span>Bus data</span></span><button className="language-button" type="button" aria-label="Language">EN <span>·</span> ಕನ್ನಡ</button><Link className="admin-link" to="/admin/login">Admin login</Link></div>
        <button className="mobile-menu" type="button" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}>{menuOpen ? <X size={22} /> : <Menu size={22} />}</button>
      </div>
    </header>
    <main className={`public-main ${location.pathname === '/' ? 'home-main' : ''}`}><div className="public-content"><Outlet /></div></main>
    <footer className="public-footer"><div className="footer-inner"><Link className="footer-brand" to="/"><span className="brand-mark"><Bus size={17} /></span><strong>Smart Bus</strong></Link><span>Data: BMTC route data + onboard sensors</span><Link to="/about">Help & information</Link><span>© {new Date().getFullYear()} Smart Bus Crowd Management</span></div></footer>
  </div>;
}

export default PublicLayout;
