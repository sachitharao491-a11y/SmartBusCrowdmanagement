-- Preserve manual onboard observations and their bus/stop/time provenance.
-- Apply after 20261130000000_transit_gtfs_tables.sql.

CREATE TABLE IF NOT EXISTS stop_occupancy_counts (
    id VARCHAR(50) PRIMARY KEY,
    bus_id VARCHAR(50) NOT NULL REFERENCES buses(id) ON DELETE CASCADE,
    stop_id VARCHAR(50) NOT NULL REFERENCES stops(id) ON DELETE RESTRICT,
    passenger_count INTEGER NOT NULL CHECK (passenger_count >= 0),
    recorded_by VARCHAR(255) NOT NULL,
    recorded_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_stop_occupancy_counts_bus_id
    ON stop_occupancy_counts (bus_id);
CREATE INDEX IF NOT EXISTS ix_stop_occupancy_counts_stop_id
    ON stop_occupancy_counts (stop_id);
CREATE INDEX IF NOT EXISTS ix_stop_occupancy_counts_recorded_at
    ON stop_occupancy_counts (recorded_at);
