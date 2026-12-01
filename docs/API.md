# API overview

FastAPI publishes interactive OpenAPI documentation at `/docs` while the backend is running. All application routes use the `/api/v1` prefix.

## Health

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | Public | Process health and version |
| GET | `/ready` | Public | Database connectivity check |

## Public passenger API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/public/buses` | Paginated active bus list; supports `page`, `page_size`, `search` |
| GET | `/public/buses/{bus_id}` | Public bus details |
| GET | `/public/buses/{bus_id}/sensors` | Associated sensor names and verified connection states |
| GET | `/public/routes` | Paginated active route list |
| GET | `/public/routes/{route_id}` | Route and ordered stops |
| GET | `/public/stops` | Paginated active stop list; supports `search` |
| GET | `/public/stops/{stop_id}` | Public stop details |
| GET | `/public/occupancy` | Snapshots for active buses that have snapshots |
| GET | `/public/occupancy/{bus_id}` | Snapshot or an unavailable initial state |
| GET | `/public/occupancy/{bus_id}/history` | Recent distinct absolute occupancy readings |
| GET | `/public/transit/routes` | Paginated routes from the active attributed GTFS feed; supports `page`, `page_size`, `search` |
| GET | `/public/transit/routes/{route_id}` | Route details, paginated direction/headsign/shape groups, and representative ordered stops |
| GET | `/public/transit/routes/{route_id}/shapes/{shape_id}` | Stored shape coordinates for a shape referenced by a trip on the route |

Public responses omit administrative bus notes and sensor credentials. Occupancy is an estimate; freshness is calculated from server receipt time.
GTFS transit endpoints return 503 until a feed is imported and activated. These endpoints return source, license, version, coverage dates, and quality notes with their data. Schedule values remain scheduled feed values, not real-time arrivals.

## Authentication and administration

`POST /auth/login` accepts `{ "email": "...", "password": "..." }` and returns a bearer token. Send it as `Authorization: Bearer <token>`. Protected `/admin/*` routes cover buses, routes, stops, route-stop mappings, bus assignments, gateways, sensors, occupancy history/snapshots, alerts, analytics, reconciliation, and audit logs. `POST /auth/register` requires an existing admin token.

Admins can record an absolute onboard count at an assigned route stop with `POST /admin/occupancy/stop-counts` using `{ "bus_id": "...", "stop_id": "...", "passenger_count": 12 }`. The API verifies the bus's active route includes the stop, stores the bus/stop/time/admin history, and updates the bus occupancy snapshot. `GET /admin/occupancy/stop-counts` returns recent records and supports `page`, `page_size`, `bus_id`, and `stop_id` filters. Stops with recorded count history cannot be deleted.

Current credentials are checked against the database on every protected request. Disabled accounts are rejected immediately, and the current database role controls authorization.

## Device event API

`POST /device/events` requires `X-API-Key: <DEVICE_API_KEY>`. The proposed payload and limitations are documented in [sensor integration](sensor-integration.md). The backend validates the payload, records duplicate and anomalous events, and returns the current snapshot. A repeated event ID does not affect occupancy twice. An EXIT that would make the count negative is stored with status `rejected` and leaves the snapshot unchanged.

Admins use `POST /admin/buses/{bus_id}/connect-sensor` to persist the bus, gateway, sensor, COM port, and baud configuration. `PUT /admin/gateways/{gateway_id}` changes the association or sets `bus_id` to `null` to disconnect. Saving a configuration never marks a gateway connected.

`GET /device/config/{gateway_identifier}` returns the saved bus association and serial settings to the local bridge. `POST /device/heartbeat` reports `connecting`, `connected`, or `error`. `POST /device/occupancy` accepts only `gateway_identifier` and an absolute current onboard count; it resolves the bus from the persisted association and requires a fresh connected heartbeat. It stores the current value in `occupancy_snapshots`; distinct changes are recorded in `occupancy_readings`. Use this only when the device reports onboard occupancy, not a cumulative detection total. See [Arduino serial setup](arduino-hardware.md) for receiver configuration.

## Current scope

Responses use FastAPI validation errors for invalid input; list endpoints use `items`, `total`, `page`, `page_size`, and `total_pages`. Device authentication currently uses one configured shared key. There is no realtime/WebSocket endpoint, per-device credential model, or rate limiter.
