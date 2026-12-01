# Smart Bus Crowd Management

A FastAPI and React prototype for managing buses, routes, stops, sensor gateways, and passenger occupancy. Occupancy is an estimate based on sensor readings or administrator-entered observations; it is not official live transit data.

## Project layout

- `backend/` — FastAPI API, occupancy services, serial sensor bridge, and tests
- `frontend/` — React/Vite public portal and admin panel
- `supabase/migrations/` — forward SQL migrations for PostgreSQL/Supabase
- `docs/` — setup, data-flow, API, security, and integration guides
- `docs/reference/` — original project prompt documents
- `data/incoming/` — local source files awaiting provenance review (ignored by Git)
- `data/local/` — local-only data and preserved empty database artifact
- `backend/data/` — active local SQLite database (ignored by Git)

## Local development

See the [Windows setup guide](docs/setup.md) for full installation, database, administrator, and sensor instructions. In short, configure `backend/.env` from `backend/.env.example`, install backend dependencies, then run the API from `backend/`:

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```powershell
cd frontend
npm install
copy .env.example .env
npm run dev
```

The local SQLite default is `backend/data/smart_bus.db`. The populated local transit database is retained there. To ensure the API uses it when a local `.env` points at another database, set this in the backend terminal before starting Uvicorn:

```powershell
$env:DATABASE_URL = 'sqlite+aiosqlite:///./data/smart_bus.db'
```

Access the public app at `http://localhost:5173`, the admin login at `http://localhost:5173/admin/login`, and the API docs at `http://localhost:8000/docs`.

## Data flow

1. Admins register operational buses, routes, and stops, then assign stops to routes and buses to routes.
2. Stops are ordered on routes; buses use stops on their active route.
3. A gateway submits validated events or an absolute onboard reading. Admins can also record an onboard count at an assigned stop.
4. The API validates ownership and associations, persists history, and updates the bus occupancy snapshot.
5. Admin and public pages read current snapshots; stop-count history retains the bus, stop, time, and administrator that recorded it.

The public **Bus arrivals** page and admin **Timetable & arrivals** page combine the active GTFS schedule with fresh BMTC trip updates from Reclaim.city. If the live feed is unavailable or stale, the board falls back to scheduled times and labels them accordingly. The schedules are community sourced and not official BMTC timetable guarantees.

Imported GTFS routes and stops are a separate read-only network directory. Admin bus assignments currently use the operational route/stop records; the route-mapping screen only suggests matches and does not persist a GTFS-to-operational mapping.

For source provenance and real-data requirements, see the [data handoff checklist](docs/data-handoff.md). Never commit `.env` files, credentials, personal passenger data, local databases, or unreviewed source files.

## Project guides

- [Architecture and data flow](docs/architecture.md)
- [API reference](docs/API.md)
- [Database schema and migrations](docs/database.md)
- [Sensor integration](docs/sensor-integration.md)
- [Security notes](docs/security.md)
- [Testing and verification](docs/testing.md)
