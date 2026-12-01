"""
SQLAlchemy ORM models for the Smart Bus Crowd Management system.

Entities: Bus, Route, Stop, RouteStop, BusRouteAssignment, Gateway, Sensor,
OccupancyEvent, OccupancySnapshot, AdminUser, Alert, AuditLog.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Column, String, Integer, Float, Boolean, DateTime, Text, ForeignKey,
    ForeignKeyConstraint, UniqueConstraint, Index, CheckConstraint, Enum as SAEnum,
)
from sqlalchemy.orm import relationship
from app.db.base import Base


def utcnow():
    return datetime.now(timezone.utc)


def new_uuid():
    return str(uuid.uuid4())


# ─── Bus ───────────────────────────────────────────────────────

class Bus(Base):
    __tablename__ = "buses"

    id = Column(String(50), primary_key=True, default=new_uuid)
    registration_number = Column(String(50), unique=True, nullable=False, index=True)
    fleet_number = Column(String(50), nullable=True)
    display_name = Column(String(100), nullable=True)
    capacity = Column(Integer, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    vehicle_type = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    __table_args__ = (
        CheckConstraint("capacity > 0", name="ck_bus_capacity_positive"),
    )

    # Relationships
    assignments = relationship("BusRouteAssignment", back_populates="bus", cascade="all, delete-orphan")
    gateways = relationship("Gateway", back_populates="bus", cascade="all, delete-orphan")
    occupancy_events = relationship("OccupancyEvent", back_populates="bus")
    occupancy_snapshot = relationship("OccupancySnapshot", back_populates="bus", uselist=False)
    alerts = relationship("Alert", back_populates="bus")


# ─── Route ─────────────────────────────────────────────────────

class Route(Base):
    __tablename__ = "routes"

    id = Column(String(50), primary_key=True, default=new_uuid)
    route_number = Column(String(50), unique=True, nullable=False, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    # Relationships
    route_stops = relationship("RouteStop", back_populates="route", cascade="all, delete-orphan",
                               order_by="RouteStop.stop_order")
    assignments = relationship("BusRouteAssignment", back_populates="route")


# ─── Stop ──────────────────────────────────────────────────────

class Stop(Base):
    __tablename__ = "stops"

    id = Column(String(50), primary_key=True, default=new_uuid)
    name = Column(String(150), nullable=False, index=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    description = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    # Relationships
    route_stops = relationship("RouteStop", back_populates="stop")


# ─── RouteStop ─────────────────────────────────────────────────

class RouteStop(Base):
    __tablename__ = "route_stops"

    id = Column(String(50), primary_key=True, default=new_uuid)
    route_id = Column(String(50), ForeignKey("routes.id", ondelete="CASCADE"), nullable=False)
    stop_id = Column(String(50), ForeignKey("stops.id", ondelete="CASCADE"), nullable=False)
    stop_order = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("route_id", "stop_order", name="uq_route_stop_order"),
        UniqueConstraint("route_id", "stop_id", name="uq_route_stop_pair"),
    )

    route = relationship("Route", back_populates="route_stops")
    stop = relationship("Stop", back_populates="route_stops")


# ─── BusRouteAssignment ───────────────────────────────────────

class BusRouteAssignment(Base):
    __tablename__ = "bus_route_assignments"

    id = Column(String(50), primary_key=True, default=new_uuid)
    bus_id = Column(String(50), ForeignKey("buses.id", ondelete="CASCADE"), nullable=False)
    route_id = Column(String(50), ForeignKey("routes.id", ondelete="CASCADE"), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    assigned_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    unassigned_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    bus = relationship("Bus", back_populates="assignments")
    route = relationship("Route", back_populates="assignments")


# ─── Gateway ──────────────────────────────────────────────────

class Gateway(Base):
    __tablename__ = "gateways"

    id = Column(String(50), primary_key=True, default=new_uuid)
    gateway_identifier = Column(String(100), unique=True, nullable=False, index=True)
    bus_id = Column(String(50), ForeignKey("buses.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(20), default="offline", nullable=False)  # offline, connecting, connected, error
    last_seen_at = Column(DateTime(timezone=True), nullable=True)
    serial_port = Column(String(100), nullable=True)
    baud_rate = Column(Integer, nullable=True)
    last_error = Column(Text, nullable=True)
    last_count = Column(Integer, nullable=True)
    last_count_at = Column(DateTime(timezone=True), nullable=True)
    firmware_version = Column(String(50), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    bus = relationship("Bus", back_populates="gateways")
    sensors = relationship("Sensor", back_populates="gateway", cascade="all, delete-orphan")


# ─── Sensor ───────────────────────────────────────────────────

class Sensor(Base):
    __tablename__ = "sensors"

    id = Column(String(50), primary_key=True, default=new_uuid)
    sensor_identifier = Column(String(100), unique=True, nullable=False, index=True)
    gateway_id = Column(String(50), ForeignKey("gateways.id", ondelete="CASCADE"), nullable=False)
    sensor_type = Column(String(50), nullable=False)  # e.g., "IR_BEAM", "TOF", "ULTRASONIC"
    position = Column(String(20), nullable=False)  # "entry" or "exit"
    status = Column(String(20), default="offline", nullable=False)
    last_seen_at = Column(DateTime(timezone=True), nullable=True)
    config_metadata = Column(Text, nullable=True)  # JSON string
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    gateway = relationship("Gateway", back_populates="sensors")


# ─── OccupancyEvent ───────────────────────────────────────────

class OccupancyEvent(Base):
    __tablename__ = "occupancy_events"

    id = Column(String(50), primary_key=True, default=new_uuid)
    event_id = Column(String(100), unique=True, nullable=False, index=True)  # Device-supplied or generated
    bus_id = Column(String(50), ForeignKey("buses.id"), nullable=False)
    sensor_id = Column(String(100), nullable=True)
    gateway_id = Column(String(100), nullable=True)
    event_type = Column(String(10), nullable=False)  # "ENTRY" or "EXIT"
    quantity = Column(Integer, nullable=False, default=1)
    event_timestamp = Column(DateTime(timezone=True), nullable=False)  # Device-reported time
    server_timestamp = Column(DateTime(timezone=True), default=utcnow, nullable=False)  # Server receipt time
    sequence_number = Column(Integer, nullable=True)
    processing_status = Column(String(20), default="processed", nullable=False)  # processed, rejected, duplicate
    rejection_reason = Column(Text, nullable=True)
    is_simulated = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_event_quantity_positive"),
        CheckConstraint("event_type IN ('ENTRY', 'EXIT')", name="ck_event_type_valid"),
        Index("ix_occupancy_events_bus_time", "bus_id", "server_timestamp"),
    )

    bus = relationship("Bus", back_populates="occupancy_events")


# ─── OccupancySnapshot ───────────────────────────────────────

class OccupancySnapshot(Base):
    __tablename__ = "occupancy_snapshots"

    id = Column(String(50), primary_key=True, default=new_uuid)
    bus_id = Column(String(50), ForeignKey("buses.id", ondelete="CASCADE"), unique=True, nullable=False)
    current_occupancy = Column(Integer, default=0, nullable=False)
    capacity = Column(Integer, nullable=False)
    occupancy_percentage = Column(Float, default=0.0, nullable=False)
    crowd_level = Column(String(20), default="LOW", nullable=False)
    last_event_at = Column(DateTime(timezone=True), nullable=True)
    data_quality = Column(String(20), default="UNAVAILABLE", nullable=False)  # LIVE, DELAYED, STALE, UNAVAILABLE
    is_simulated = Column(Boolean, default=False, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    __table_args__ = (
        CheckConstraint("current_occupancy >= 0", name="ck_snapshot_occupancy_nonneg"),
        CheckConstraint("capacity > 0", name="ck_snapshot_capacity_positive"),
    )

    bus = relationship("Bus", back_populates="occupancy_snapshot")


class OccupancyReading(Base):
    """A timestamped absolute onboard occupancy reading from a device."""
    __tablename__ = "occupancy_readings"

    id = Column(String(50), primary_key=True, default=new_uuid)
    bus_id = Column(String(50), ForeignKey("buses.id", ondelete="CASCADE"), nullable=False, index=True)
    gateway_id = Column(String(50), ForeignKey("gateways.id", ondelete="SET NULL"), nullable=True, index=True)
    passenger_count = Column(Integer, nullable=False)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    source = Column(String(100), nullable=False, default="serial")

    __table_args__ = (CheckConstraint("passenger_count >= 0", name="ck_reading_count_nonneg"),)
    bus = relationship("Bus")


class StopOccupancyCount(Base):
    """An administrator's absolute onboard count recorded at a route stop."""
    __tablename__ = "stop_occupancy_counts"

    id = Column(String(50), primary_key=True, default=new_uuid)
    bus_id = Column(String(50), ForeignKey("buses.id", ondelete="CASCADE"), nullable=False, index=True)
    stop_id = Column(String(50), ForeignKey("stops.id", ondelete="RESTRICT"), nullable=False, index=True)
    passenger_count = Column(Integer, nullable=False)
    recorded_by = Column(String(255), nullable=False)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    __table_args__ = (CheckConstraint("passenger_count >= 0", name="ck_stop_count_nonneg"),)


# ─── AdminUser ────────────────────────────────────────────────

class AdminUser(Base):
    __tablename__ = "admin_users"

    id = Column(String(50), primary_key=True, default=new_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    display_name = Column(String(100), nullable=False)
    role = Column(String(20), default="admin", nullable=False)  # admin, superadmin
    is_enabled = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


# ─── Alert ────────────────────────────────────────────────────

class Alert(Base):
    __tablename__ = "alerts"

    id = Column(String(50), primary_key=True, default=new_uuid)
    alert_type = Column(String(50), nullable=False)  # e.g., OVER_CAPACITY, SENSOR_OFFLINE, STALE_DATA
    severity = Column(String(20), nullable=False)  # low, medium, high, critical
    bus_id = Column(String(50), ForeignKey("buses.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(200), nullable=False)
    details = Column(Text, nullable=True)
    is_acknowledged = Column(Boolean, default=False, nullable=False)
    acknowledged_by = Column(String(50), nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    bus = relationship("Bus", back_populates="alerts")


# GTFS tables are kept separate from the prototype's simpler Route/Stop tables.
# GTFS route IDs can share public route numbers and have multiple trip patterns.
class TransitFeedImport(Base):
    __tablename__ = "transit_feed_imports"

    id = Column(String(40), primary_key=True)
    file_name = Column(String(255), nullable=False)
    sha256 = Column(String(64), nullable=False, unique=True)
    publisher_name = Column(String(200), nullable=True)
    publisher_url = Column(Text, nullable=True)
    source_name = Column(String(200), nullable=False)
    source_url = Column(Text, nullable=False)
    license_name = Column(String(100), nullable=False)
    feed_version = Column(String(100), nullable=True)
    feed_start_date = Column(String(8), nullable=True)
    feed_end_date = Column(String(8), nullable=True)
    agency_timezone = Column(String(100), nullable=True)
    imported_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    is_active = Column(Boolean, default=False, nullable=False)
    data_quality_note = Column(Text, nullable=True)


class TransitFeedAttribution(Base):
    __tablename__ = "transit_feed_attributions"

    feed_id = Column(String(40), ForeignKey("transit_feed_imports.id", ondelete="CASCADE"), primary_key=True)
    attribution_id = Column(String(100), primary_key=True)
    organization_name = Column(String(200), nullable=True)
    is_producer = Column(Boolean, nullable=True)
    is_operator = Column(Boolean, nullable=True)
    is_authority = Column(Boolean, nullable=True)
    attribution_url = Column(Text, nullable=True)


class TransitFeedRoute(Base):
    __tablename__ = "transit_feed_routes"

    feed_id = Column(String(40), ForeignKey("transit_feed_imports.id", ondelete="CASCADE"), primary_key=True)
    gtfs_route_id = Column(String(100), primary_key=True)
    agency_id = Column(String(100), nullable=True)
    route_short_name = Column(String(100), nullable=True, index=True)
    route_long_name = Column(String(255), nullable=True)
    route_desc = Column(Text, nullable=True)
    route_type = Column(Integer, nullable=False)
    route_url = Column(Text, nullable=True)


class TransitFeedStop(Base):
    __tablename__ = "transit_feed_stops"

    feed_id = Column(String(40), ForeignKey("transit_feed_imports.id", ondelete="CASCADE"), primary_key=True)
    gtfs_stop_id = Column(String(100), primary_key=True)
    stop_code = Column(String(100), nullable=True)
    stop_name = Column(String(255), nullable=False, index=True)
    stop_desc = Column(Text, nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    zone_id = Column(String(100), nullable=True)
    stop_url = Column(Text, nullable=True)
    location_type = Column(Integer, nullable=True)
    parent_station = Column(String(100), nullable=True)
    platform_code = Column(String(100), nullable=True)
    wheelchair_boarding = Column(Integer, nullable=True)


class TransitFeedTrip(Base):
    __tablename__ = "transit_feed_trips"

    feed_id = Column(String(40), ForeignKey("transit_feed_imports.id", ondelete="CASCADE"), primary_key=True)
    gtfs_trip_id = Column(String(100), primary_key=True)
    gtfs_route_id = Column(String(100), nullable=False)
    service_id = Column(String(100), nullable=False)
    trip_headsign = Column(String(255), nullable=True)
    trip_short_name = Column(String(100), nullable=True)
    direction_id = Column(Integer, nullable=True)
    shape_id = Column(String(100), nullable=True, index=True)
    wheelchair_accessible = Column(Integer, nullable=True)
    bikes_allowed = Column(Integer, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["feed_id", "gtfs_route_id"],
            ["transit_feed_routes.feed_id", "transit_feed_routes.gtfs_route_id"],
            ondelete="CASCADE",
        ),
    )


class TransitFeedCalendar(Base):
    __tablename__ = "transit_feed_calendars"

    feed_id = Column(String(40), ForeignKey("transit_feed_imports.id", ondelete="CASCADE"), primary_key=True)
    service_id = Column(String(100), primary_key=True)
    monday = Column(Boolean, nullable=False)
    tuesday = Column(Boolean, nullable=False)
    wednesday = Column(Boolean, nullable=False)
    thursday = Column(Boolean, nullable=False)
    friday = Column(Boolean, nullable=False)
    saturday = Column(Boolean, nullable=False)
    sunday = Column(Boolean, nullable=False)
    start_date = Column(String(8), nullable=False)
    end_date = Column(String(8), nullable=False)


class TransitFeedCalendarDate(Base):
    __tablename__ = "transit_feed_calendar_dates"

    feed_id = Column(String(40), ForeignKey("transit_feed_imports.id", ondelete="CASCADE"), primary_key=True)
    service_id = Column(String(100), primary_key=True)
    service_date = Column(String(8), primary_key=True)
    exception_type = Column(Integer, nullable=False)


class TransitFeedStopTime(Base):
    __tablename__ = "transit_feed_stop_times"

    feed_id = Column(String(40), primary_key=True)
    gtfs_trip_id = Column(String(100), primary_key=True)
    stop_sequence = Column(Integer, primary_key=True)
    gtfs_stop_id = Column(String(100), nullable=False)
    arrival_time = Column(String(20), nullable=True)
    departure_time = Column(String(20), nullable=True)
    shape_dist_traveled = Column(Float, nullable=True)
    timepoint = Column(Integer, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["feed_id", "gtfs_trip_id"],
            ["transit_feed_trips.feed_id", "transit_feed_trips.gtfs_trip_id"],
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["feed_id", "gtfs_stop_id"],
            ["transit_feed_stops.feed_id", "transit_feed_stops.gtfs_stop_id"],
            ondelete="CASCADE",
        ),
        Index("ix_transit_feed_stop_times_stop", "feed_id", "gtfs_stop_id"),
    )


class TransitFeedShapePoint(Base):
    __tablename__ = "transit_feed_shape_points"

    feed_id = Column(String(40), primary_key=True)
    shape_id = Column(String(100), primary_key=True)
    point_sequence = Column(Integer, primary_key=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    shape_dist_traveled = Column(Float, nullable=True)

    __table_args__ = (
        ForeignKeyConstraint(["feed_id"], ["transit_feed_imports.id"], ondelete="CASCADE"),
    )


# ─── AuditLog ─────────────────────────────────────────────────

class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(50), primary_key=True, default=new_uuid)
    actor = Column(String(100), nullable=False)
    action = Column(String(100), nullable=False)
    entity_type = Column(String(50), nullable=True)
    entity_id = Column(String(50), nullable=True)
    details = Column(Text, nullable=True)
    timestamp = Column(DateTime(timezone=True), default=utcnow, nullable=False)
