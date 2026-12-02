# Smart Bus Crowd Management

A local development prototype for exploring Bengaluru bus routes and stops, planning direct journeys, viewing scheduled arrivals, and managing bus occupancy estimates. The application combines a FastAPI backend with a React frontend.

> **Data note:** GTFS network and timetable information is community sourced and may be incomplete or outdated. Passenger crowd values in the demonstration dataset are synthetic. Neither source represents official live BMTC occupancy or guaranteed arrival times.

## Features

- Public route and stop directory with map, route details, and scheduled arrivals.
- Direct route planner that finds scheduled trips serving the selected stops in order.
- Smart boarding suggestions based on nearby stop coordinates and, where available, synthetic sample crowd levels.
- Route comparison using stop coordinates and sample route information.
- Admin workspace for buses, routes, stop assignments, passenger counts, sensor gateways, alerts, and analytics.
- FastAPI endpoints for public transit data, administrator operations, and device event ingestion.

The planner currently reports direct scheduled trips; it does not calculate transfers. Coordinate distances are straight-line estimates between stops, not road distances. Live bus positions require an authorized location source.

## Repository layout

```text
backend/                 FastAPI application, data models, services, and hardware bridge
frontend/                React application and Vite configuration
  src/components/        Shared interface components
  src/data/              Dataset parser and synthetic demonstration CSV
  src/features/          Shared route-planning and boarding tools
  src/hooks/             React hooks
  src/layouts/           Public and admin page layouts
  src/pages/             Public and admin pages
  src/services/          API client
  src/styles/            Application styles
supabase/migrations/     PostgreSQL/Supabase schema migrations
docs/                    Setup, architecture, API, security, and data guides
data/                    Local data handoff folders (not committed source feeds)
```

## Requirements

- Python 3.11 or newer
- Node.js 18 or newer
- npm

## Run locally on Windows

### 1. Configure and start the API

In PowerShell from the repository root:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
Copy-Item .env.example .env
$env:DATABASE_URL = 'sqlite+aiosqlite:///./data/smart_bus.db'
uvicorn app.main:app --reload --port 8000
```

The local SQLite database and transit feed are not included in Git. Import an attributed GTFS feed using the instructions in [docs/setup.md](docs/setup.md) and [docs/data-handoff.md](docs/data-handoff.md) before using transit-dependent features. The API creates its local schema when it starts.

### 2. Start the frontend

Open a second PowerShell terminal at the repository root:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Open the public app at <http://localhost:5173>, the admin login at <http://localhost:5173/admin/login>, and the API documentation at <http://localhost:8000/docs>.

### 3. Create an administrator

With the API environment activated, open another terminal in `backend/` and run:

```powershell
python create_admin.py
```

The script prompts for the initial administrator credentials. In a local development environment, the admin login page also provides one-time setup when no administrator exists.

## Transit and crowd data

The public transit directory reads from the active imported GTFS feed. It is separate from the administrator-managed operational routes and stops. See the [data handoff checklist](docs/data-handoff.md) for source, licensing, validation, and import requirements.

The CSV at `frontend/src/data/manyata_synthetic_bmtc_crowd_dataset.csv` is a synthetic demonstration sample. The route tools use it only as an illustrative estimate when its stop or route labels match. Do not treat the values as live passenger counts or verified service information.

Never commit `.env` files, credentials, local databases, passenger data, or unreviewed source feeds. Local database, upload, and environment files are ignored by Git.

## Project guides

- [Windows setup](docs/setup.md)
- [Architecture and data flow](docs/architecture.md)
- [API reference](docs/API.md)
- [Database schema and migrations](docs/database.md)
- [Sensor integration](docs/sensor-integration.md)
- [Security notes](docs/security.md)
- [Testing and verification](docs/testing.md)
