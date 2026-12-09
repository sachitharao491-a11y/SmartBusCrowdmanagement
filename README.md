# Smart Bus Crowd Management System

A sensor-based bus occupancy estimation prototype built with **FastAPI** (Python) and **React** (JavaScript/JSX).

> **⚠ Disclaimer:** This is an academic prototype. Occupancy data is estimated from sensor events — not official live transit information. Occupancy and connection status appear only after the backend receives real, validated sensor data. This system is not government-approved or affiliated with any transport authority.

## Features

- **Passenger Counting**: Records entry/exit events from sensor gateways
- **Occupancy Estimation**: Calculates real-time occupancy percentage and crowd level
- **Public Portal**: Passengers can view bus crowd levels (Low → Over Capacity)
- **Admin Dashboard**: Fleet management, analytics, alerts, event history
- **Data Freshness**: Indicators showing LIVE / DELAYED / STALE / UNAVAILABLE status
- **Idempotent Events**: Duplicate events are detected and not double-counted
- **Audit Logging**: Administrative actions are recorded
- **Verified Sensor Status**: A sensor is shown connected only after a local bridge heartbeat

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Backend | Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.x |
| Database | SQLite (dev) / PostgreSQL via Supabase (prod) |
| Frontend | React 18, JavaScript/JSX, Vite, React Router |
| Charts | Recharts |
| Auth | JWT (python-jose), bcrypt password hashing |

## Quick Start

### Prerequisites
- Python 3.11+ 
- Node.js 18+
- npm

### Backend Setup

```bash
cd backend
python -m venv venv

# Windows
.\venv\Scripts\Activate.ps1
# macOS/Linux
source venv/bin/activate

pip install -r requirements.txt

# Configure environment
copy .env.example .env  
# Edit .env if needed (defaults work for local dev with SQLite)

# Create the first administrator
python create_admin.py

# No demo records are created. Add real buses after signing in.

# Run the server
uvicorn app.main:app --reload --port 8000
```

### Frontend Setup

```bash
cd frontend

npm install

# Configure environment
copy .env.example .env

# Run the dev server
npm run dev
```

### Access Points
- **Public portal**: http://localhost:5173
- **Admin login**: http://localhost:5173/admin/login
- **API docs**: http://localhost:8000/docs
- **Health check**: http://localhost:8000/health

Create an administrator with `python create_admin.py` during first-time setup.

## Project Structure

```
SmartBusCrowdManagement/
├── backend/
│   ├── app/
│   │   ├── api/routes/      # REST endpoints (public, admin, device)
│   │   ├── core/            # Config, security, logging
│   │   ├── db/              # SQLAlchemy session & base
│   │   ├── models/          # ORM models
│   │   ├── schemas/         # Pydantic validation schemas
│   │   ├── services/        # Business logic (occupancy, audit)
│   │   └── main.py          # FastAPI app entry point
│   ├── tests/               # Pytest test suite
│   ├── seed.py              # Legacy no-op; no automatic demo data
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/      # Reusable UI components
│   │   ├── hooks/           # Custom React hooks (useApi, useAuth)
│   │   ├── layouts/         # Public & Admin layouts
│   │   ├── pages/           # Page components
│   │   ├── services/        # API service layer
│   │   ├── styles/          # Global CSS
│   │   └── utils/           # Helper functions
│   └── package.json
├── docs/                    # Documentation
└── README.md
```

## API Overview

| Endpoint | Method | Auth | Description |
|----------|--------|------|-------------|
| `/api/v1/public/buses` | GET | None | List active buses |
| `/api/v1/public/occupancy` | GET | None | Current occupancy for all buses |
| `/api/v1/public/occupancy/{bus_id}` | GET | None | Occupancy for specific bus |
| `/api/v1/device/events` | POST | API Key | Submit sensor event |
| `/api/v1/device/occupancy` | POST | API Key | Submit absolute onboard count |
| `/api/v1/public/occupancy/{bus_id}/history` | GET | None | Recent changed absolute counts |
| `/api/v1/admin/buses` | CRUD | JWT | Manage buses |
| `/api/v1/admin/occupancy/reset/{bus_id}` | POST | JWT | Reset occupancy (reconciliation) |
| `/api/v1/auth/login` | POST | None | Admin login |

Full API documentation at `/docs` (Swagger) or `/redoc`.

## Crowd Levels (Prototype Defaults)

| Level | Range | Color |
|-------|-------|-------|
| LOW | 0–40% | 🟢 Green |
| MODERATE | 41–70% | 🟡 Yellow |
| HIGH | 71–90% | 🟠 Orange |
| VERY HIGH | 91–100% | 🔴 Red |
| OVER CAPACITY | >100% | 🔴 Dark Red |

## Running Tests

```bash
cd backend
.\venv\Scripts\Activate.ps1
pytest tests/ -v
```

## Project Documentation

- [Setup (Windows)](docs/setup.md)
- [Architecture](docs/architecture.md)
- [Database and baseline Supabase schema](docs/database.md)
- [API overview](docs/API.md)
- [Sensor integration contract](docs/sensor-integration.md)
- [Final-stage data upload and live-source setup](docs/final-stage-setup.md)
- [Genuine data handoff checklist and BMTC source review](docs/data-handoff.md)
- [Read-only GTFS validator](backend/validate_gtfs.py)
- [Transactional GTFS importer](backend/import_gtfs.py)
- [Arduino serial hardware setup](docs/arduino-hardware.md)
- [Security limitations](docs/security.md)
- [Testing and verified results](docs/testing.md)
- [Design decisions](docs/decisions.md)
- [Implementation phase checklist](docs/progress.md)

## Limitations

- Live counts require a configured bus association and local serial receiver
- Occupancy is an estimate subject to sensor drift
- SQLite for local dev; production would need PostgreSQL
- No real-time WebSocket in initial prototype (REST polling used)
- Security is functional but not hardened for production deployment

# What is Smart Bus Crowd Management? How it will work
[![Architecture diagram of rohithranp-collab/smartbuscrowdmanagement](https://gitdiagram.com/rohithranp-collab/smartbuscrowdmanagement/diagram.png)](https://gitdiagram.com/rohithranp-collab/smartbuscrowdmanagement?utm_source=readme&utm_medium=picture)
<img width="10551" height="10045" alt="diagram (1)" src="https://github.com/user-attachments/assets/839a1b2f-1613-4d88-9b17-c6906c83bff6" />


## License


Academic project — not for production deployment..
#
