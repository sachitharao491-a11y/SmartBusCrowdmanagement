# Database Schema

## Entity-Relationship Overview

```mermaid
erDiagram
    Bus ||--o{ OccupancyEvent : "receives"
    Bus ||--o{ OccupancyReading : "has count history"
    Bus ||--o{ StopOccupancyCount : "has stop observations"
    Bus ||--o| OccupancySnapshot : "has"
    Bus ||--o{ BusRouteAssignment : "assigned_to"
    Bus ||--o{ Gateway : "has"
    Bus ||--o{ Alert : "generates"
    Route ||--o{ RouteStop : "contains"
    Route ||--o{ BusRouteAssignment : "assigned_from"
    Stop ||--o{ RouteStop : "part_of"
    Stop ||--o{ StopOccupancyCount : "observed_at"
    Gateway ||--o{ Sensor : "contains"
    Gateway ||--o{ OccupancyReading : "reports"
    
    Bus {
        string id PK
        string registration_number UK
        string fleet_number
        string display_name
        int capacity
        bool is_active
        string vehicle_type
    }
    
    Route {
        string id PK
        string route_number UK
        string name
        string description
        bool is_active
    }
    
    Stop {
        string id PK
        string name
        float latitude
        float longitude
        bool is_active
    }
    
    RouteStop {
        string id PK
        string route_id FK
        string stop_id FK
        int stop_order
    }
    
    BusRouteAssignment {
        string id PK
        string bus_id FK
        string route_id FK
        bool is_active
        datetime assigned_at
    }
    
    Gateway {
        string id PK
        string gateway_identifier UK
        string bus_id FK
        string serial_port
        int baud_rate
        string status
        datetime last_seen_at
    }
    
    Sensor {
        string id PK
        string sensor_identifier UK
        string gateway_id FK
        string sensor_type
        string position
        string status
    }
    
    OccupancyEvent {
        string id PK
        string event_id UK
        string bus_id FK
        string event_type
        int quantity
        datetime event_timestamp
        datetime server_timestamp
        string processing_status
        bool is_simulated
    }
    
    OccupancySnapshot {
        string id PK
        string bus_id FK_UK
        int current_occupancy
        int capacity
        float occupancy_percentage
        string crowd_level
        string data_quality
        bool is_simulated
    }

    OccupancyReading {
        string id PK
        string bus_id FK
        string gateway_id FK
        int passenger_count
        datetime recorded_at
        string source
    }

    StopOccupancyCount {
        string id PK
        string bus_id FK
        string stop_id FK
        int passenger_count
        string recorded_by
        datetime recorded_at
    }
    
    AdminUser {
        string id PK
        string email UK
        string hashed_password
        string role
        bool is_enabled
    }
    
    Alert {
        string id PK
        string alert_type
        string severity
        string bus_id FK
        string title
        bool is_acknowledged
    }
    
    AuditLog {
        string id PK
        string actor
        string action
        string entity_type
        string entity_id
        datetime timestamp
    }
```

## Key Constraints

- `Bus.capacity` must be > 0
- `OccupancyEvent.quantity` must be > 0
- `OccupancyEvent.event_type` must be 'ENTRY' or 'EXIT'
- `OccupancyEvent.event_id` is unique (idempotency)
- `OccupancySnapshot.bus_id` is unique (one snapshot per bus)
- `OccupancySnapshot.current_occupancy` >= 0
- `RouteStop` has unique constraint on (route_id, stop_order) and (route_id, stop_id)
- `StopOccupancyCount` records an absolute onboard count only for a stop on the bus's active route. Deleting a stop with recorded counts is rejected to preserve history.

## Real data and retired seed records

Application startup creates missing tables only; it does not insert users, buses, routes, stops, sensor configurations, or passenger counts. The legacy `python seed.py` entry point is disabled. Create the first administrator with `python create_admin.py`, then register actual buses and sensor associations in the authenticated admin screens.

`python cleanup_seed_data.py` is read-only by default and reports counts for exact stable IDs inserted by the old seed script. Use `--apply` only after reviewing the preview. It does not select records by approximate names and does not remove unrecognized records. The current local SQLite database contains one bus, one administrator, the imported GTFS feed, and no gateway, sensor, assignment, or occupancy history records. The configured external database was not inspected or modified. Counts can change as the local database is used.

Gateway rows store `bus_id`, serial port, baud rate, last confirmed heartbeat, connection state, and the most recent reported error. `occupancy_readings` stores each changed absolute count with both the resolved `bus_id` and `gateway_id`; unassigning a gateway preserves those historical rows.

### Imported GTFS tables

GTFS records live in a separate set of tables (`transit_feed_imports`, `transit_feed_routes`, `transit_feed_stops`, `transit_feed_trips`, `transit_feed_calendars`, `transit_feed_calendar_dates`, `transit_feed_stop_times`, `transit_feed_shape_points`, and `transit_feed_attributions`). Their keys include a feed ID so multiple versions can be retained. This schema preserves repeated public route numbers, direction variants, trip-specific stop sequences, schedule fields, geometry, and source/license metadata without changing manually managed `routes`, `stops`, or bus assignments.

`python import_gtfs.py <feed.zip> ...` validates the archive, then imports the supported GTFS tables in a single transaction. The SHA-256 makes an exact feed re-import idempotently reject instead of duplicating records. Previous feed versions are retained; `--activate` changes only the selected feed. Fare tables and translations are not currently imported. Applying the GTFS migration is additive and does not rewrite existing route or sensor assignments.

The admin route-mapping page compares GTFS routes to operational routes using names and numbers as suggestions. It does not persist the mapping. Buses, route-stop assignments, and manual stop counts currently use operational `routes` and `stops`; the imported GTFS directory remains separate.

## Schema creation and Supabase

For local SQLite, the application currently creates missing tables from SQLAlchemy metadata at startup. This is convenient for an isolated prototype database and does not upgrade existing columns or constraints.

Run `python migrate_local_db.py` from `backend/` to apply additive local SQLite model changes and serial configuration updates. For PostgreSQL/Supabase, apply the forward migration files in `supabase/migrations/` in timestamp order. The stop-count table is created locally from model metadata and remotely by `20261201000000_stop_occupancy_counts.sql`.

For a new, empty Supabase PostgreSQL project, apply [`supabase/migrations/20261121000000_initial_schema.sql`](../supabase/migrations/20261121000000_initial_schema.sql) using the Supabase SQL editor or `psql`, then configure the backend `DATABASE_URL`. This is a baseline schema file; it is not yet managed by Alembic and should only be applied once to an empty database. Future changes need reviewed forward migrations.

The browser does not connect directly to Supabase. It calls the FastAPI backend, which owns database access and authorization. Therefore no public Supabase table policies are needed for the current architecture; do not expose the database or service role key in frontend configuration.
