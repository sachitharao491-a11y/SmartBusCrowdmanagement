# Architecture

## System Overview

The Smart Bus Crowd Management System uses a modular monolith architecture with clear separation between the public-facing portal, admin panel, and device event ingestion.

```mermaid
flowchart TD
    subgraph Sensors["Sensor Hardware"]
        S1[IR Beam Sensors]
        S2[ToF Sensors]
    end
    
    subgraph Gateway["Sensor Gateway"]
        GW[Gateway Device]
    end
    
    subgraph Backend["FastAPI Backend"]
        DEV[Device API]
        PUB[Public API]
        ADM[Admin API]
        AUTH[Auth Service]
        OCC[Occupancy Service]
        AUD[Audit Service]
    end
    
    subgraph Database["Database"]
        DB[(SQLite/PostgreSQL)]
    end
    
    subgraph Frontend["React Frontend"]
        PP[Public Portal]
        AP[Admin Panel]
    end
    
    S1 & S2 --> GW
    GW -->|POST /device/events| DEV
    DEV --> OCC
    OCC --> DB
    PUB --> DB
    ADM --> AUTH
    ADM --> DB
    AUD --> DB
    PP -->|REST| PUB
    AP -->|REST + JWT| ADM
```

## Request Flow: Occupancy Event

1. Sensor detects passenger entry/exit at bus door
2. Gateway batches event and POSTs to `/api/v1/device/events` with API key
3. Backend validates: API key → bus exists → event not duplicate
4. Event recorded in `occupancy_events` table
5. `occupancy_snapshots` updated atomically (occupancy ± quantity)
6. Crowd level classified, freshness calculated
7. Alerts generated if over capacity
8. Public API serves updated snapshot to frontend

## Manual count at a stop

1. An administrator selects a bus and one of the stops on its active route.
2. The admin API verifies that bus/route/stop association and records the absolute onboard count with its timestamp and actor in `stop_occupancy_counts`.
3. The same transaction updates `occupancy_snapshots`, so the live fleet and public occupancy views use the latest observed bus count.
4. Admin stop-count history reads the individual records; the observation remains tied to the stop where it was made.

Imported GTFS tables are a separate, attributed, read-only network directory. They do not populate operational `routes`, `stops`, or `route_stops`; the route-mapping admin page currently shows suggested name/number matches without saving a mapping. Operational bus assignments therefore use admin-managed route and stop records.

The public Network Map reads stop coordinates from the active GTFS feed and draws them on a Leaflet street map with clustered stop markers. Selecting a route highlights its feed shape when one is available. This is scheduled network geometry only; the map does not display live bus GPS positions. The frontend defaults to OpenStreetMap tiles and shows required attribution; configure `VITE_MAP_TILE_URL` with a compatible tile provider when needed. Map tiles require an internet connection.

The public arrivals board and admin Timetable & arrivals page use the same active GTFS stop, route, trip, calendar, and stop-time records. A FastAPI service fetches Reclaim.city's public Bengaluru GTFS-Realtime trip-updates JSON, caches it for 30 seconds, rejects feed/update timestamps older than five minutes, and joins matching trip/stop IDs to the active schedule. The board shows scheduled arrivals when live predictions are unavailable and labels each row's source. It does not use the ZIP's captured station recording as live data.

## Module Responsibilities

| Module | Responsibility |
|--------|---------------|
| `core/config.py` | Environment-based configuration |
| `core/security.py` | JWT, password hashing, auth dependencies |
| `db/session.py` | Async database session management |
| `models/models.py` | SQLAlchemy ORM models (12 tables) |
| `schemas/schemas.py` | Pydantic request/response validation |
| `services/occupancy_service.py` | Occupancy calculation, event processing, classification |
| `services/audit_service.py` | Audit log recording |
| `api/routes/public.py` | Unauthenticated passenger-facing endpoints |
| `api/routes/admin.py` | JWT-protected administrative endpoints |
| `api/routes/device.py` | API-key-protected sensor event ingestion |

## Design Decisions

1. **SQLite for development**: Allows local development without Supabase setup. Same SQLAlchemy models work with PostgreSQL.
2. **JWT over Supabase Auth**: Simpler for the prototype; Supabase Auth can be integrated later.
3. **Monolith over microservices**: Appropriate for prototype scope.
4. **Backend-authoritative occupancy**: Frontend never calculates occupancy — only displays backend data.
5. **Idempotent event processing**: Duplicate `event_id` values are detected and recorded but not processed.
