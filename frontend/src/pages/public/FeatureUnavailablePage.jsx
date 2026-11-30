import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Info, Radio } from 'lucide-react';

function FeatureUnavailablePage({ title, requirement, homePath = '/', homeLabel = 'Home' }) {
  return <div className="feature-page">
    <div className="page-breadcrumb"><Link to={homePath}>{homeLabel}</Link><span>/</span><span>{title}</span></div>
    <section className="feature-empty card">
      <span className="feature-empty-icon"><Radio size={25} /></span>
      <span className="feature-empty-label"><span className="status-dot" /> Data source not connected</span>
      <h1>{title}</h1>
      <p className="feature-empty-lead">This view will appear when the required transit data is available.</p>
      <div className="feature-requirement"><Info size={17} /><p>{requirement}</p></div>
      <Link className="btn btn-secondary" to={homePath}><ArrowLeft size={16} /> Back to {homeLabel}</Link>
    </section>
  </div>;
}

export default FeatureUnavailablePage;
