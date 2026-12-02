"""
Pydantic schemas for request/response validation.
"""

from datetime import datetime
from typing import Optional, List
import re
from pydantic import BaseModel, Field, field_validator, computed_field, model_validator


# ─── Bus Schemas ───────────────────────────────────────────────

class BusCreate(BaseModel):
    registration_number: str = Field(..., min_length=1, max_length=50)
    fleet_number: Optional[str] = Field(None, max_length=50)
    display_name: Optional[str] = Field(None, max_length=100)
    capacity: int = Field(..., gt=0, le=500)
    is_active: bool = True
    vehicle_type: Optional[str] = Field(None, max_length=50)
    notes: Optional[str] = None

    @field_validator("registration_number")
    @classmethod
    def normalize_registration_number(cls, value: str) -> str:
        value = value.strip().upper()
        if not value:
            raise ValueError("Registration number cannot be blank")
        return value


class BusUpdate(BaseModel):
    registration_number: Optional[str] = Field(None, min_length=1, max_length=50)
    fleet_number: Optional[str] = Field(None, max_length=50)
    display_name: Optional[str] = Field(None, max_length=100)
    capacity: Optional[int] = Field(None, gt=0, le=500)
    is_active: Optional[bool] = None
    vehicle_type: Optional[str] = Field(None, max_length=50)
    notes: Optional[str] = None

    @field_validator("registration_number")
    @classmethod
    def normalize_registration_number(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return value
        value = value.strip().upper()
        if not value:
            raise ValueError("Registration number cannot be blank")
        return value


class BusResponse(BaseModel):
    id: str
    registration_number: str
    fleet_number: Optional[str] = None
    display_name: Optional[str] = None
    capacity: int
    is_active: bool
    vehicle_type: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class BusPublicResponse(BaseModel):
    """Public view — excludes internal notes and metadata."""
    id: str
    registration_number: str
    fleet_number: Optional[str] = None
    display_name: Optional[str] = None
    capacity: int
    is_active: bool
    vehicle_type: Optional[str] = None

    model_config = {"from_attributes": True}


# ─── Route Schemas ────────────────────────────────────────────

class RouteCreate(BaseModel):
    route_number: str = Field(..., min_length=1, max_length=50)
    name: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = None
    is_active: bool = True


class RouteUpdate(BaseModel):
    route_number: Optional[str] = Field(None, min_length=1, max_length=50)
    name: Optional[str] = Field(None, min_length=1, max_length=150)
    description: Optional[str] = None
    is_active: Optional[bool] = None


class RouteResponse(BaseModel):
    id: str
    route_number: str
    name: str
    description: Optional[str] = None
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ─── Stop Schemas ─────────────────────────────────────────────

class StopCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    description: Optional[str] = None
    is_active: bool = True


class StopUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=150)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    description: Optional[str] = None
    is_active: Optional[bool] = None


class StopResponse(BaseModel):
    id: str
    name: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    description: Optional[str] = None
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ─── RouteStop Schemas ────────────────────────────────────────

class RouteStopCreate(BaseModel):
    route_id: str
    stop_id: str
    stop_order: int = Field(..., gt=0)


class RouteStopResponse(BaseModel):
    id: str
    route_id: str
    stop_id: str
    stop_order: int
    stop: Optional[StopResponse] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# ─── BusRouteAssignment Schemas ───────────────────────────────

class BusRouteAssignmentCreate(BaseModel):
    bus_id: str
    route_id: str


class BusRouteAssignmentResponse(BaseModel):
    id: str
    bus_id: str
    route_id: str
    is_active: bool
    assigned_at: datetime
    unassigned_at: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# ─── Gateway Schemas ──────────────────────────────────────────

class GatewayCreate(BaseModel):
    gateway_identifier: str = Field(..., min_length=1, max_length=100)
    bus_id: Optional[str] = None
    status: str = Field("offline", pattern=r"^offline$")
    firmware_version: Optional[str] = None
    notes: Optional[str] = None


class GatewayUpdate(BaseModel):
    gateway_identifier: Optional[str] = Field(None, min_length=1, max_length=100)
    bus_id: Optional[str] = None
    serial_port: Optional[str] = Field(None, max_length=100)
    baud_rate: Optional[int] = Field(None, ge=300, le=2000000)
    firmware_version: Optional[str] = None
    notes: Optional[str] = None


class GatewayResponse(BaseModel):
    id: str
    gateway_identifier: str
    bus_id: Optional[str] = None
    status: str
    last_seen_at: Optional[datetime] = None
    serial_port: Optional[str] = None
    baud_rate: Optional[int] = None
    last_error: Optional[str] = None
    last_count: Optional[int] = None
    last_count_at: Optional[datetime] = None
    firmware_version: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    @computed_field
    @property
    def connection_state(self) -> str:
        from datetime import datetime, timezone
        from app.core.config import settings
        if not self.bus_id:
            return "not_assigned"
        if self.status == "error":
            return "error"
        if self.status in ("connected", "connecting", "offline") and self.last_seen_at:
            seen = self.last_seen_at
            if seen.tzinfo is None:
                seen = seen.replace(tzinfo=timezone.utc)
            fresh = (datetime.now(timezone.utc) - seen).total_seconds() <= settings.GATEWAY_HEARTBEAT_TIMEOUT_SECONDS
            if self.status == "connecting":
                return "connecting" if fresh else "disconnected"
            if fresh and self.status == "connected":
                return "connected"
            if not fresh:
                return "disconnected"
        return "assigned_offline"


class BusSensorConnectionCreate(BaseModel):
    gateway_identifier: str = Field(..., min_length=1, max_length=100)
    sensor_identifier: str = Field(..., min_length=1, max_length=100)
    sensor_type: str = Field("IR_BEAM", min_length=1, max_length=50)
    position: str = Field("entry", pattern=r"^(entry|exit)$")
    serial_port: str = Field(..., min_length=1, max_length=100)
    baud_rate: int = Field(9600, ge=300, le=2000000)


class DeviceHeartbeatRequest(BaseModel):
    gateway_identifier: str = Field(..., min_length=1, max_length=100)
    status: str = Field("connected", pattern=r"^(connecting|connected|error)$")
    error_message: Optional[str] = Field(None, max_length=500)


# ─── Sensor Schemas ───────────────────────────────────────────

class SensorCreate(BaseModel):
    sensor_identifier: str = Field(..., min_length=1, max_length=100)
    gateway_id: str
    sensor_type: str = Field(..., min_length=1, max_length=50)
    position: str = Field(..., pattern=r"^(entry|exit)$")
    status: str = Field("offline", pattern=r"^offline$")
    config_metadata: Optional[str] = None


class SensorUpdate(BaseModel):
    sensor_identifier: Optional[str] = Field(None, min_length=1, max_length=100)
    gateway_id: Optional[str] = None
    sensor_type: Optional[str] = Field(None, min_length=1, max_length=50)
    position: Optional[str] = Field(None, pattern=r"^(entry|exit)$")
    config_metadata: Optional[str] = None


class SensorResponse(BaseModel):
    id: str
    sensor_identifier: str
    gateway_id: str
    sensor_type: str
    position: str
    status: str
    last_seen_at: Optional[datetime] = None
    config_metadata: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ─── OccupancyEvent Schemas ──────────────────────────────────

class OccupancyEventCreate(BaseModel):
    """Payload for the device event ingestion endpoint."""
    event_id: str = Field(..., min_length=1, max_length=100, description="Device-generated unique event ID")
    bus_id: str = Field(..., min_length=1)
    sensor_id: Optional[str] = None
    gateway_id: Optional[str] = None
    event_type: str = Field(..., pattern=r"^(ENTRY|EXIT)$")
    quantity: int = Field(1, gt=0, le=100)
    event_timestamp: datetime
    sequence_number: Optional[int] = None
    is_simulated: bool = False


class OccupancyReadingCreate(BaseModel):
    """Absolute onboard occupancy; never use for cumulative detections."""
    gateway_identifier: str = Field(..., min_length=1, max_length=100)
    passenger_count: int = Field(..., ge=0, le=10000)

    model_config = {"extra": "forbid"}


class StopOccupancyCountCreate(BaseModel):
    bus_id: str
    stop_id: str
    passenger_count: Optional[int] = Field(None, ge=0, le=10000)
    use_sensor_reading: bool = False

    @model_validator(mode="after")
    def require_manual_or_sensor_count(self):
        if self.passenger_count is None and not self.use_sensor_reading:
            raise ValueError("Provide a passenger count or request the latest sensor reading")
        return self


class StopOccupancyCountResponse(BaseModel):
    id: str
    bus_id: str
    stop_id: str
    bus_registration: str
    stop_name: str
    passenger_count: int
    previous_passenger_count: Optional[int] = None
    passenger_change: Optional[int] = None
    movement: Optional[str] = None
    recorded_by: str
    recorded_at: datetime

    model_config = {"from_attributes": True}


class OccupancyEventResponse(BaseModel):
    id: str
    event_id: str
    bus_id: str
    sensor_id: Optional[str] = None
    gateway_id: Optional[str] = None
    event_type: str
    quantity: int
    event_timestamp: datetime
    server_timestamp: datetime
    sequence_number: Optional[int] = None
    processing_status: str
    rejection_reason: Optional[str] = None
    is_simulated: bool
    created_at: datetime

    model_config = {"from_attributes": True}


# ─── OccupancySnapshot Schemas ───────────────────────────────

class OccupancySnapshotResponse(BaseModel):
    id: str
    bus_id: str
    current_occupancy: int
    capacity: int
    occupancy_percentage: float
    crowd_level: str
    last_event_at: Optional[datetime] = None
    data_quality: str
    is_simulated: bool
    updated_at: datetime

    model_config = {"from_attributes": True}


class OccupancyPublicResponse(BaseModel):
    """Public view of occupancy — no internal metadata."""
    bus_id: str
    bus_registration: Optional[str] = None
    bus_display_name: Optional[str] = None
    current_occupancy: int
    capacity: int
    occupancy_percentage: float
    crowd_level: str
    data_quality: str
    last_event_at: Optional[datetime] = None
    is_simulated: bool
    updated_at: datetime


# ─── Alert Schemas ────────────────────────────────────────────

class AlertCreate(BaseModel):
    alert_type: str = Field(..., max_length=50)
    severity: str = Field(..., pattern=r"^(low|medium|high|critical)$")
    bus_id: Optional[str] = None
    title: str = Field(..., max_length=200)
    details: Optional[str] = None


class AlertResponse(BaseModel):
    id: str
    alert_type: str
    severity: str
    bus_id: Optional[str] = None
    title: str
    details: Optional[str] = None
    is_acknowledged: bool
    acknowledged_by: Optional[str] = None
    acknowledged_at: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class AlertAcknowledge(BaseModel):
    acknowledged_by: str


# ─── AdminUser Schemas ───────────────────────────────────────

class AdminUserCreate(BaseModel):
    email: str = Field(..., max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    display_name: str = Field(..., min_length=1, max_length=100)
    role: str = Field("admin", pattern=r"^(admin|superadmin)$")


class AdminSignupRequest(BaseModel):
    """Initial administrator signup; role is assigned by the server."""
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    display_name: str = Field(..., min_length=1, max_length=100)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address")
        return value

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 UTF-8 bytes")
        return value


class AdminLoginRequest(BaseModel):
    email: str
    password: str


class AdminLoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "AdminUserResponse"


class AdminUserResponse(BaseModel):
    id: str
    email: str
    display_name: str
    role: str
    is_enabled: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ─── AuditLog Schemas ────────────────────────────────────────

class AuditLogResponse(BaseModel):
    id: str
    actor: str
    action: str
    entity_type: Optional[str] = None
    entity_id: Optional[str] = None
    details: Optional[str] = None
    timestamp: datetime

    model_config = {"from_attributes": True}


# ─── Generic Schemas ──────────────────────────────────────────

class PaginatedResponse(BaseModel):
    items: list
    total: int
    page: int
    page_size: int
    total_pages: int


class ErrorResponse(BaseModel):
    detail: str
    error_code: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    version: str
    database: str
    timestamp: datetime
