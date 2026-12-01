import React, { useEffect, useState } from 'react';
import { Clock3, MapPin, RefreshCw, Search, ShieldCheck, TrainFront, Wifi } from 'lucide-react';
import { publicApi } from '../../services/api.js';
import { useApi, useAutoRefresh } from '../../hooks/useApi.js';
import { EmptyState, ErrorState, LoadingSpinner } from '../../components/common/StatusStates.jsx';
import { Link } from 'react-router-dom';
import './transit-arrivals.css';

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false,
});

function TransitArrivalsPage({ adminMode = false }) {
  const [stopSearch, setStopSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStop, setSelectedStop] = useState(null);
  const [selectedRoute, setSelectedRoute] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(stopSearch.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [stopSearch]);

  const { data: stopData, loading: stopsLoading, error: stopsError } = useApi(
    () => searchTerm.length >= 2
      ? publicApi.getTransitStops({ search: searchTerm, page: 1, page_size: 20 })
      : Promise.resolve({ items: [] }),
    [searchTerm]
  );

  const { data: board, loading, error, refetch } = useAutoRefresh(
    () => selectedStop
      ? publicApi.getTransitStopArrivals(selectedStop.id, {
        ...(selectedRoute ? { route: selectedRoute } : {}), limit: 30,
      })
      : Promise.resolve(null),
    15000,
    [selectedStop?.id, selectedRoute]
  );

  const chooseStop = (stop) => {
    setSelectedStop(stop);
    setStopSearch(stop.stop_name);
    setSearchTerm('');
    setSelectedRoute('');
  };

  const statusLabel = board?.realtime_status === 'live'
    ? 'Live trip updates'
    : board?.realtime_status === 'stale_feed'
      ? 'Live feed is stale · showing schedule'
      : board?.realtime_status === 'feed_unavailable'
        ? 'Live feed unavailable · showing schedule'
        : board?.status === 'scheduled'
          ? 'Scheduled service times'
          : 'Waiting for stop selection';

  return (
    <div className={`transit-arrivals-page ${adminMode ? 'is-admin' : ''}`}>
      {!adminMode && <div className="page-breadcrumb"><Link to="/">Home</Link><span>/</span><span>Bus arrivals</span></div>}
      <section className="transit-arrivals-heading">
        <div>
          <span className="eyebrow">{adminMode ? 'Operations · timetable feed' : 'Bengaluru · BMTC'}</span>
          <h1>{adminMode ? 'Timetable & arrivals' : 'Next buses at your stop'}</h1>
          <p>{adminMode
            ? 'Review the imported BMTC timetable and current trip predictions. The source schedule is read only.'
            : 'Choose a BMTC stop to see current trip predictions and scheduled buses.'}</p>
        </div>
        <span className={`arrivals-status ${board?.realtime_status === 'live' ? 'is-live' : ''}`}>
          <Wifi size={14} />{statusLabel}
        </span>
      </section>

      <section className="transit-arrivals-controls card" aria-label="Choose stop and route">
        <label className="arrival-stop-search">
          <span>Bus stop</span>
          <span className="arrival-search-input"><Search size={16} /><input
            value={stopSearch}
            onChange={(event) => { setStopSearch(event.target.value); setSelectedStop(null); setSelectedRoute(''); }}
            placeholder="Search by stop name or GTFS stop ID"
            aria-label="Search BMTC stops"
            autoComplete="off"
          /></span>
        </label>
        {selectedStop && <div className="arrival-selected-stop"><TrainFront size={16} /><span><strong>{selectedStop.stop_name}</strong><small>Stop ID {selectedStop.id}</small></span></div>}
        {board?.routes?.length > 0 && <label className="arrival-route-filter"><span>Filter route</span><select value={selectedRoute} onChange={(event) => setSelectedRoute(event.target.value)}>
          <option value="">All routes</option>
          {board.routes.map((route) => <option key={route.route_number} value={route.route_number}>{route.route_number}{route.route_name ? ` · ${route.route_name}` : ''}</option>)}
        </select></label>}
        {selectedStop && <button type="button" className="btn btn-secondary arrival-refresh" onClick={refetch} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>}
        {!selectedStop && stopSearch.trim().length >= 2 && (stopsLoading
          ? <span className="arrival-search-state">Searching stops…</span>
          : stopsError
            ? <span className="arrival-search-error">{stopsError}</span>
            : <div className="arrival-stop-results" role="listbox" aria-label="Matching stops">
              {(stopData?.items || []).map((stop) => <button type="button" role="option" key={stop.id} onClick={() => chooseStop(stop)}>
                <MapPin size={15} /> <span>{stop.stop_name}<small>{stop.stop_code ? `Stop code ${stop.stop_code} · ` : ''}ID {stop.id}</small></span>
              </button>)}
              {!stopData?.items?.length && <span>No matching stops found.</span>}
            </div>)}
      </section>

      {!selectedStop ? (
        <EmptyState title="Choose a bus stop" message="Search for a station above to load its arrivals board." />
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : loading && !board ? (
        <LoadingSpinner message="Loading arrivals and schedule…" />
      ) : (
        <section className="card arrivals-board">
          <header className="arrivals-board-header">
            <div><span className="eyebrow">Stop arrivals</span><h2>{board?.stop?.name || selectedStop.stop_name}</h2>
              <p>{board?.realtime_status === 'live' && board?.feed_updated_at
                ? `Realtime feed updated ${timeFormatter.format(new Date(board.feed_updated_at))} IST`
                : 'Scheduled times are shown when no fresh live prediction is available.'}</p>
            </div>
            <span className="arrivals-clock"><Clock3 size={15} /> Bengaluru time</span>
          </header>
          {board?.arrivals?.length ? <div className="table-container"><table className="table arrivals-table">
            <thead><tr><th>Route</th><th>Destination</th><th>Arrival</th><th>Data</th></tr></thead>
            <tbody>{board.arrivals.map((arrival, index) => <tr key={`${arrival.trip_id || arrival.route_number}-${arrival.arrival_at}-${index}`}>
              <td><strong className="arrival-route-number">{arrival.route_number}</strong>{arrival.vehicle_number && <small className="arrival-vehicle">Bus {arrival.vehicle_number}</small>}</td>
              <td>{arrival.destination || arrival.route_name || 'Destination not provided'}</td>
              <td><strong>{timeFormatter.format(new Date(arrival.arrival_at))}</strong><small className="arrival-eta">{arrival.minutes_away <= 1 ? 'Due now' : `${arrival.minutes_away} min`}{arrival.scheduled_time && ` · scheduled ${arrival.scheduled_time.slice(0, 5)}`}</small></td>
              <td><span className={`arrival-data-badge ${arrival.source === 'live_prediction' ? 'live' : 'scheduled'}`}>{arrival.source === 'live_prediction' ? 'Live' : 'Scheduled'}</span></td>
            </tr>)}</tbody>
          </table></div> : <EmptyState title="No upcoming arrivals" message={board?.realtime_status === 'live' ? 'No live predictions or scheduled trips were found for this stop in the next six hours.' : 'No active scheduled trips were found for this stop in the next six hours.'} />}
          <footer className="arrivals-board-footer">
            <span><ShieldCheck size={14} />{board?.schedule_note}
              {board?.schedule_feed?.source_url && <> <a href={board.schedule_feed.source_url} target="_blank" rel="noreferrer">Schedule source</a></>}
              {board?.realtime_url && <> · <a href="https://api.reclaim.city/docs/" target="_blank" rel="noreferrer">Live feed details</a></>}
            </span>
            <span>{board?.realtime_status === 'live' ? 'Live predictions refresh every 15 seconds.' : 'Live predictions will appear when the upstream feed is fresh and reachable.'}</span>
          </footer>
        </section>
      )}
      <div className="feature-source"><ShieldCheck size={15} /><span>GTFS timetables are community sourced, not official BMTC operational data. Live arrivals come from the connected BMTC tracking feed.</span></div>
    </div>
  );
}

export default TransitArrivalsPage;
