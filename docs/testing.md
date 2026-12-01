# Testing and verification

## Backend

From `backend/`, run:

```powershell
pip install -r requirements-dev.txt
$env:DATABASE_URL = 'sqlite+aiosqlite:///:memory:'
.\venv\Scripts\python.exe -m pytest tests -q -p no:cacheprovider
```

The suite covers crowd band boundaries, freshness, public/admin APIs, admin login/authorization, device-key enforcement, event validation, idempotent delivery, negative EXIT rejection, bus creation, gateway association, heartbeat status, reassignment, disconnection, gateway-scoped occupancy history, manual stop-count validation and snapshot updates, and serial parser/backend failure behavior. The verified run used isolated in-memory SQLite and passed **53 tests**.

## Frontend

From `frontend/`, run:

```powershell
npm.cmd run build
```

The verified production build succeeded with dependency chunks separated for React, icons, and charts. There are no dedicated browser interaction or automated responsive-layout tests in this repository.

## Not verified

- A remote PostgreSQL GTFS import attempt stopped with a disk-space error during shape insertion. A subsequent read-only catalog query through the current backend connection did not find GTFS tables, so remote migration/import state and target remain unverified. Do not retry until the target and available storage are confirmed.
- The Supabase migration for manual stop-count history has been added but was not applied to the configured remote database. The external database remains unverified because of the earlier storage error; do not claim the remote schema is ready until the migration is applied and checked.
- No physical sensor, USB serial port, or local receiver was tested with real hardware. Serial and HTTP behavior in automated tests is mocked.
- The local SQLite database contains the imported, attributed GTFS feed, one bus, and one administrator. It currently has no gateways, sensors, bus-route assignments, or occupancy history. The exact-ID legacy cleanup tool was not run.
- There is no WebSocket/realtime path; the public bus detail view polls REST occupancy.
- Concurrency safety relies on PostgreSQL row locking and has not been load-tested against PostgreSQL. SQLite ignores `FOR UPDATE`.
- No end-to-end browser automation or mobile-device check was run.
