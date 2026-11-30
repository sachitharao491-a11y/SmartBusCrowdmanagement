import React from 'react';
import { Activity, ArrowDown, ArrowUp, Cpu, Database, ShieldCheck } from 'lucide-react';

function AboutPage() {
  return <div className="about-page">
    <div className="public-page-heading"><span className="eyebrow">Help & information</span><h1>How Smart Bus works</h1><p>Understand how onboard sensors estimate crowd levels across the bus network.</p></div>
    <section className="sensor-explainer card"><div className="sensor-intro"><span className="feature-icon"><Cpu size={20} /></span><div><h2>Anonymous passenger counts</h2><p>Doorway sensors register people entering and leaving. The system uses the running count to estimate how many passengers are on board.</p></div></div><div className="count-flow"><div className="flow-step"><span className="flow-icon board"><ArrowUp size={19} /></span><strong>Boarding</strong><small>Entry event · +1</small></div><span className="flow-connector" /><div className="flow-step flow-bus"><span className="flow-icon"><Activity size={20} /></span><strong>Occupancy estimate</strong><small>Current count ÷ bus capacity</small></div><span className="flow-connector" /><div className="flow-step"><span className="flow-icon exit"><ArrowDown size={19} /></span><strong>Deboarding</strong><small>Exit event · −1</small></div></div></section>
    <div className="about-grid">
      <section className="card about-info-card"><span className="about-card-icon"><Database size={18} /></span><h2>Data source</h2><p>Passenger events come from sensors mounted near bus doors and are sent to the system through a hardware gateway. Occupancy and connection status appear when reported by a configured sensor.</p></section>
      <section className="card about-info-card"><span className="about-card-icon"><ShieldCheck size={18} /></span><h2>Privacy</h2><p>The system counts anonymous entry and exit events. It does not use cameras, facial recognition, or device tracking, and does not identify individual passengers.</p></section>
    </div>
    <section className="card about-limitations"><div><span className="eyebrow">Please keep in mind</span><h2>Occupancy is an estimate</h2></div><ul><li>Sensor accuracy depends on hardware quality, placement, and calibration.</li><li>Simultaneous boarding or missed events can affect the running count over time.</li><li>Counts are not official BMTC passenger information and may be unavailable when a sensor is disconnected.</li><li>Route and schedule details are provided by the available transit feed; timings may be scheduled rather than live.</li></ul></section>
  </div>;
}

export default AboutPage;
