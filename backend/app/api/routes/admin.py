"""
Admin API routes — protected by JWT authentication + admin role.
Provides CRUD for buses, routes, stops, assignments, gateways, sensors,
and access to events, alerts, analytics, and audit logs.
"""

import logging
import asyncio
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select, func, delete, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.session import get_db
from app.core.config import settings
from app.core.security import require_admin, create_access_token, hash_password, verify_password
from app.models.models import (
    Bus, Route, Stop, RouteStop, BusRouteAssignment, Gateway, Sensor,
    OccupancyEvent, OccupancySnapshot, StopOccupancyCount, AdminUser, Alert, AuditLog, new_uuid, utcnow,
)
from app.schemas.schemas import (
    BusCreate, BusUpdate, BusResponse,
    RouteCreate, RouteUpdate, RouteResponse,
    StopCreate, StopUpdate, StopResponse,
    RouteStopCreate, RouteStopResponse,
    BusRouteAssignmentCreate, BusRouteAssignmentResponse,
    GatewayCreate, GatewayUpdate, GatewayResponse,
    BusSensorConnectionCreate,
    StopOccupancyCountCreate, StopOccupancyCountResponse,
    SensorCreate, SensorUpdate, SensorResponse,
    OccupancyEventResponse, OccupancySnapshotResponse,
    AlertResponse, AlertAcknowledge,
    AdminUserCreate, AdminSignupRequest, AdminLoginRequest, AdminLoginResponse, AdminUserResponse,
    AuditLogResponse,
    PaginatedResponse,
)
from app.services.occupancy_service import reset_bus_occupancy, classify_crowd, calculate_freshness
from app.services.audit_service import log_action

logger = logging.getLogger("smart_bus.admin")

router = APIRouter(prefix="/api/v1/admin", tags=["Admin"])


# ═══════════════════════════════════════════════════════════════
# AUTH
# ═══════════════════════════════════════════════════════════════

auth_router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])
_signup_lock = asyncio.Lock()
_postgres_signup_lock_key = 782341901


@auth_router.get("/setup-status")
async def admin_setup_status(db: AsyncSession = Depends(get_db)):
    """Tell the UI whether the first administrator still needs to be created."""
    count = await db.execute(select(func.count(AdminUser.id)))
    allowed_environment = settings.APP_ENV.lower() in ("development", "test")
    return {"signup_available": count.scalar_one() == 0 and allowed_environment}


@auth_router.post("/signup", response_model=AdminLoginResponse, status_code=201)
async def signup_first_admin(
    data: AdminSignupRequest,
    db: AsyncSession = Depends(get_db),
):
    """Create the first admin only; later accounts require an existing admin."""
    if settings.APP_ENV.lower() not in ("development", "test"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Initial administrator signup is disabled outside development. Use trusted server-side provisioning.",
        )
    async with _signup_lock:
        if db.bind and db.bind.dialect.name == "postgresql":
            await db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _postgres_signup_lock_key})

        count = await db.execute(select(func.count(AdminUser.id)))
        if count.scalar_one() > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Initial administrator setup is already complete. Ask an administrator to create your account.",
            )

        user = AdminUser(
            id=new_uuid(),
            email=data.email,
            hashed_password=hash_password(data.password),
            display_name=data.display_name.strip(),
            role="admin",
            is_enabled=True,
        )
        if not user.display_name:
            raise HTTPException(status_code=422, detail="Display name cannot be empty")
        db.add(user)
        await log_action(db, actor=user.email, action="INITIAL_ADMIN_SIGNUP",
                         entity_type="admin_user", entity_id=user.id)
        await db.commit()
        await db.refresh(user)

    token = create_access_token({"sub": user.id, "email": user.email, "role": user.role})
    return AdminLoginResponse(
        access_token=token,
        user=AdminUserResponse.model_validate(user),
    )


@auth_router.post("/login", response_model=AdminLoginResponse)
async def admin_login(creds: AdminLoginRequest, db: AsyncSession = Depends(get_db)):
    """Authenticate an admin user and return a JWT token."""
    result = await db.execute(
        select(AdminUser).where(AdminUser.email == creds.email)
    )
    user = result.scalar_one_or_none()

    if not user or not verify_password(creds.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )

    token = create_access_token({"sub": user.id, "email": user.email, "role": user.role})

    await log_action(db, actor=user.email, action="LOGIN", entity_type="admin_user", entity_id=user.id)
    await db.commit()

    return AdminLoginResponse(
        access_token=token,
        user=AdminUserResponse.model_validate(user),
    )


@auth_router.get("/me", response_model=AdminUserResponse)
async def get_current_admin(
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Get the currently authenticated admin user."""
    user = await db.get(AdminUser, current_user["sub"])
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return AdminUserResponse.model_validate(user)


@auth_router.post("/register", response_model=AdminUserResponse, status_code=201)
async def register_admin(
    data: AdminUserCreate,
    db: AsyncSession = Depends(get_db),
    current_user: dict = Depends(require_admin),
):
    """Register a new admin (requires existing admin auth)."""
    existing = await db.execute(select(AdminUser).where(AdminUser.email == data.email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Email already registered")

    user = AdminUser(
        id=new_uuid(),
        email=data.email,
        hashed_password=hash_password(data.password),
        display_name=data.display_name,
        role=data.role,
    )
    db.add(user)
    await log_action(db, actor=current_user["email"], action="CREATE_ADMIN",
                     entity_type="admin_user", entity_id=user.id, details=f"Created {data.email}")
    await db.commit()
    await db.refresh(user)
    return AdminUserResponse.model_validate(user)


# ═══════════════════════════════════════════════════════════════
# BUS CRUD
# ═══════════════════════════════════════════════════════════════

@router.get("/buses", response_model=PaginatedResponse)
async def admin_list_buses(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = None,
    is_active: Optional[bool] = None,
    db: AsyncSession = Depends(get_db),
    _user: dict = Depends(require_admin),
):
    """List all buses (admin view includes inactive)."""
    query = select(Bus)
    count_query = select(func.count(Bus.id))

    if is_active is not None:
        query = query.where(Bus.is_active == is_active)
        count_query = count_query.where(Bus.is_active == is_active)
    if search:
        sf = f"%{search}%"
        query = query.where(
            (Bus.registration_number.ilike(sf)) | (Bus.display_name.ilike(sf))
        )
        count_query = count_query.where(
            (Bus.registration_number.ilike(sf)) | (Bus.display_name.ilike(sf))
        )

    total = (await db.execute(count_query)).scalar()
    offset = (page - 1) * page_size
    buses = (await db.execute(
        query.offset(offset).limit(page_size).order_by(Bus.registration_number)
    )).scalars().all()

    return PaginatedResponse(
        items=[BusResponse.model_validate(b) for b in buses],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.get("/buses/{bus_id}", response_model=BusResponse)
async def admin_get_bus(
    bus_id: str, db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin)
):
    bus = await db.get(Bus, bus_id)
    if not bus:
        raise HTTPException(404, "Bus not found")
    return BusResponse.model_validate(bus)


@router.post("/buses/{bus_id}/connect-sensor", status_code=200)
async def admin_connect_sensor_to_bus(
    bus_id: str,
    data: BusSensorConnectionCreate,
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(require_admin),
):
    """Persist a bridge/sensor mapping. A saved mapping starts offline."""
    bus = await db.get(Bus, bus_id)
    if not bus or not bus.is_active:
        raise HTTPException(404, "Active bus not found")

    gateway_result = await db.execute(
        select(Gateway).where(Gateway.gateway_identifier == data.gateway_identifier)
    )
    gateway = gateway_result.scalar_one_or_none()
    if gateway and gateway.bus_id not in (None, bus_id):
        raise HTTPException(409, "This gateway is assigned to another bus. Reassign it from Sensor Management first.")
    if not gateway:
        gateway = Gateway(
            id=new_uuid(), gateway_identifier=data.gateway_identifier, bus_id=bus_id,
            status="offline", serial_port=data.serial_port, baud_rate=data.baud_rate,
        )
        db.add(gateway)
    else:
        gateway.bus_id = bus_id
        gateway.status = "offline"
        gateway.last_seen_at = None
        gateway.last_error = None
        gateway.last_count = None
        gateway.last_count_at = None
        gateway.serial_port = data.serial_port
        gateway.baud_rate = data.baud_rate

    sensor_result = await db.execute(
        select(Sensor).where(Sensor.sensor_identifier == data.sensor_identifier)
    )
    sensor = sensor_result.scalar_one_or_none()
    if sensor and sensor.gateway_id != gateway.id:
        raise HTTPException(409, "This sensor identifier is already assigned to another gateway")
    if not sensor:
        sensor = Sensor(
            id=new_uuid(), sensor_identifier=data.sensor_identifier, gateway_id=gateway.id,
            sensor_type=data.sensor_type, position=data.position, status="offline",
            config_metadata='{"transport":"usb-serial"}',
        )
        db.add(sensor)
    else:
        sensor.sensor_type = data.sensor_type
        sensor.position = data.position
        sensor.status = "offline"
        sensor.updated_at = utcnow()

    await log_action(db, actor=user["email"], action="CONNECT_SENSOR_CONFIG",
                     entity_type="gateway", entity_id=gateway.id,
                     details=f"Configured {data.gateway_identifier} for bus {bus_id}")
    await db.commit()
    await db.refresh(gateway)
    await db.refresh(sensor)
    return {
        "gateway": GatewayResponse.model_validate(gateway).model_dump(),
        "sensor": SensorResponse.model_validate(sensor).model_dump(),
    }


@router.post("/buses", response_model=BusResponse, status_code=201)
async def admin_create_bus(
    data: BusCreate, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin)
):
    duplicate = await db.execute(select(Bus.id).where(Bus.registration_number == data.registration_number))
    if duplicate.scalar_one_or_none():
        raise HTTPException(409, "Registration number is already in use")
    bus = Bus(id=new_uuid(), **data.model_dump())
    db.add(bus)
    await log_action(db, actor=user["email"], action="CREATE_BUS",
                     entity_type="bus", entity_id=bus.id,
                     details=f"Created bus {data.registration_number}")
    await db.commit()
    await db.refresh(bus)
    return BusResponse.model_validate(bus)


@router.put("/buses/{bus_id}", response_model=BusResponse)
async def admin_update_bus(
    bus_id: str, data: BusUpdate,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    bus = await db.get(Bus, bus_id)
    if not bus:
        raise HTTPException(404, "Bus not found")
    if data.registration_number and data.registration_number != bus.registration_number:
        duplicate = await db.execute(select(Bus.id).where(Bus.registration_number == data.registration_number))
        if duplicate.scalar_one_or_none():
            raise HTTPException(409, "Registration number is already in use")
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(bus, field, value)
    if data.is_active is False:
        gateways = (await db.execute(select(Gateway).where(Gateway.bus_id == bus_id))).scalars().all()
        for gateway in gateways:
            gateway.bus_id = None
            gateway.status = "offline"
            gateway.last_seen_at = None
            gateway.last_error = None
            gateway.last_count = None
            gateway.last_count_at = None
    bus.updated_at = utcnow()
    await log_action(db, actor=user["email"], action="UPDATE_BUS",
                     entity_type="bus", entity_id=bus_id)
    await db.commit()
    await db.refresh(bus)
    return BusResponse.model_validate(bus)


@router.delete("/buses/{bus_id}", status_code=204)
async def admin_delete_bus(
    bus_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin)
):
    bus = await db.get(Bus, bus_id)
    if not bus:
        raise HTTPException(404, "Bus not found")
    # Archive instead of deleting so event and passenger-count history remains valid.
    bus.is_active = False
    bus.updated_at = utcnow()
    gateways = (await db.execute(select(Gateway).where(Gateway.bus_id == bus_id))).scalars().all()
    for gateway in gateways:
        gateway.bus_id = None
        gateway.status = "offline"
        gateway.last_seen_at = None
        gateway.last_error = None
        gateway.last_count = None
        gateway.last_count_at = None
    assignments = (await db.execute(
        select(BusRouteAssignment).where(BusRouteAssignment.bus_id == bus_id, BusRouteAssignment.is_active == True)
    )).scalars().all()
    for assignment in assignments:
        assignment.is_active = False
        assignment.unassigned_at = utcnow()
    await log_action(db, actor=user["email"], action="DELETE_BUS",
                     entity_type="bus", entity_id=bus_id)
    await db.commit()


# ═══════════════════════════════════════════════════════════════
# ROUTE CRUD
# ═══════════════════════════════════════════════════════════════

@router.get("/routes", response_model=PaginatedResponse)
async def admin_list_routes(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    total = (await db.execute(select(func.count(Route.id)))).scalar()
    offset = (page - 1) * page_size
    routes = (await db.execute(
        select(Route).offset(offset).limit(page_size).order_by(Route.route_number)
    )).scalars().all()
    return PaginatedResponse(
        items=[RouteResponse.model_validate(r) for r in routes],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.post("/routes", response_model=RouteResponse, status_code=201)
async def admin_create_route(
    data: RouteCreate, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    route = Route(id=new_uuid(), **data.model_dump())
    db.add(route)
    await log_action(db, actor=user["email"], action="CREATE_ROUTE",
                     entity_type="route", entity_id=route.id)
    await db.commit()
    await db.refresh(route)
    return RouteResponse.model_validate(route)


@router.put("/routes/{route_id}", response_model=RouteResponse)
async def admin_update_route(
    route_id: str, data: RouteUpdate,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    route = await db.get(Route, route_id)
    if not route:
        raise HTTPException(404, "Route not found")
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(route, field, value)
    route.updated_at = utcnow()
    await log_action(db, actor=user["email"], action="UPDATE_ROUTE",
                     entity_type="route", entity_id=route_id)
    await db.commit()
    await db.refresh(route)
    return RouteResponse.model_validate(route)


@router.delete("/routes/{route_id}", status_code=204)
async def admin_delete_route(
    route_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    route = await db.get(Route, route_id)
    if not route:
        raise HTTPException(404, "Route not found")
    await db.delete(route)
    await log_action(db, actor=user["email"], action="DELETE_ROUTE",
                     entity_type="route", entity_id=route_id)
    await db.commit()


# ═══════════════════════════════════════════════════════════════
# STOP CRUD
# ═══════════════════════════════════════════════════════════════

@router.get("/stops", response_model=PaginatedResponse)
async def admin_list_stops(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    total = (await db.execute(select(func.count(Stop.id)))).scalar()
    offset = (page - 1) * page_size
    stops = (await db.execute(
        select(Stop).offset(offset).limit(page_size).order_by(Stop.name)
    )).scalars().all()
    return PaginatedResponse(
        items=[StopResponse.model_validate(s) for s in stops],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.post("/stops", response_model=StopResponse, status_code=201)
async def admin_create_stop(
    data: StopCreate, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    stop = Stop(id=new_uuid(), **data.model_dump())
    db.add(stop)
    await log_action(db, actor=user["email"], action="CREATE_STOP",
                     entity_type="stop", entity_id=stop.id)
    await db.commit()
    await db.refresh(stop)
    return StopResponse.model_validate(stop)


@router.put("/stops/{stop_id}", response_model=StopResponse)
async def admin_update_stop(
    stop_id: str, data: StopUpdate,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    stop = await db.get(Stop, stop_id)
    if not stop:
        raise HTTPException(404, "Stop not found")
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(stop, field, value)
    stop.updated_at = utcnow()
    await log_action(db, actor=user["email"], action="UPDATE_STOP",
                     entity_type="stop", entity_id=stop_id)
    await db.commit()
    await db.refresh(stop)
    return StopResponse.model_validate(stop)


@router.delete("/stops/{stop_id}", status_code=204)
async def admin_delete_stop(
    stop_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    stop = await db.get(Stop, stop_id)
    if not stop:
        raise HTTPException(404, "Stop not found")
    has_counts = (await db.execute(select(StopOccupancyCount.id).where(
        StopOccupancyCount.stop_id == stop_id
    ).limit(1))).scalar_one_or_none()
    if has_counts:
        raise HTTPException(409, "This stop has recorded passenger counts and cannot be deleted")
    await db.delete(stop)
    await log_action(db, actor=user["email"], action="DELETE_STOP",
                     entity_type="stop", entity_id=stop_id)
    await db.commit()


# ═══════════════════════════════════════════════════════════════
# ROUTE-STOP MANAGEMENT
# ═══════════════════════════════════════════════════════════════

@router.get("/route-stops", response_model=list[RouteStopResponse])
async def admin_list_route_stops(
    route_id: str = Query(...),
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    if not await db.get(Route, route_id):
        raise HTTPException(404, "Route not found")
    items = (await db.execute(
        select(RouteStop).options(selectinload(RouteStop.stop))
        .where(RouteStop.route_id == route_id)
        .order_by(RouteStop.stop_order)
    )).scalars().all()
    return [RouteStopResponse.model_validate(item) for item in items]


@router.post("/route-stops", response_model=RouteStopResponse, status_code=201)
async def admin_add_route_stop(
    data: RouteStopCreate, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    if not await db.get(Route, data.route_id):
        raise HTTPException(404, "Route not found")
    if not await db.get(Stop, data.stop_id):
        raise HTTPException(404, "Stop not found")
    existing = await db.execute(select(RouteStop).where(
        RouteStop.route_id == data.route_id,
        (RouteStop.stop_id == data.stop_id) | (RouteStop.stop_order == data.stop_order),
    ))
    conflicts = existing.scalars().all()
    if any(item.stop_id == data.stop_id for item in conflicts):
        raise HTTPException(409, "This stop is already assigned to the route")
    if any(item.stop_order == data.stop_order for item in conflicts):
        raise HTTPException(409, "That stop order is already in use")
    rs = RouteStop(id=new_uuid(), **data.model_dump())
    db.add(rs)
    await log_action(db, actor=user["email"], action="ADD_ROUTE_STOP",
                     entity_type="route_stop", entity_id=rs.id)
    await db.commit()
    rs = (await db.execute(
        select(RouteStop).options(selectinload(RouteStop.stop)).where(RouteStop.id == rs.id)
    )).scalar_one()
    return RouteStopResponse.model_validate(rs)


@router.delete("/route-stops/{id}", status_code=204)
async def admin_remove_route_stop(
    id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    rs = await db.get(RouteStop, id)
    if not rs:
        raise HTTPException(404, "RouteStop not found")
    await db.delete(rs)
    await log_action(db, actor=user["email"], action="REMOVE_ROUTE_STOP",
                     entity_type="route_stop", entity_id=id)
    await db.commit()


# ═══════════════════════════════════════════════════════════════
# BUS-ROUTE ASSIGNMENTS
# ═══════════════════════════════════════════════════════════════

@router.get("/assignments", response_model=PaginatedResponse)
async def admin_list_assignments(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    is_active: Optional[bool] = None,
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    query = select(BusRouteAssignment)
    count_query = select(func.count(BusRouteAssignment.id))
    if is_active is not None:
        query = query.where(BusRouteAssignment.is_active == is_active)
        count_query = count_query.where(BusRouteAssignment.is_active == is_active)
    total = (await db.execute(count_query)).scalar()
    offset = (page - 1) * page_size
    items = (await db.execute(query.offset(offset).limit(page_size))).scalars().all()
    return PaginatedResponse(
        items=[BusRouteAssignmentResponse.model_validate(a) for a in items],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.post("/assignments", response_model=BusRouteAssignmentResponse, status_code=201)
async def admin_create_assignment(
    data: BusRouteAssignmentCreate,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    # Deactivate existing active assignments for this bus
    existing = await db.execute(
        select(BusRouteAssignment).where(
            BusRouteAssignment.bus_id == data.bus_id,
            BusRouteAssignment.is_active == True,
        )
    )
    for old in existing.scalars().all():
        old.is_active = False
        old.unassigned_at = utcnow()

    assignment = BusRouteAssignment(id=new_uuid(), **data.model_dump())
    db.add(assignment)
    await log_action(db, actor=user["email"], action="CREATE_ASSIGNMENT",
                     entity_type="assignment", entity_id=assignment.id)
    await db.commit()
    await db.refresh(assignment)
    return BusRouteAssignmentResponse.model_validate(assignment)


# ═══════════════════════════════════════════════════════════════
# GATEWAY CRUD
# ═══════════════════════════════════════════════════════════════

@router.get("/gateways", response_model=PaginatedResponse)
async def admin_list_gateways(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    total = (await db.execute(select(func.count(Gateway.id)))).scalar()
    offset = (page - 1) * page_size
    items = (await db.execute(
        select(Gateway).offset(offset).limit(page_size).order_by(Gateway.gateway_identifier)
    )).scalars().all()
    return PaginatedResponse(
        items=[GatewayResponse.model_validate(g) for g in items],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.post("/gateways", response_model=GatewayResponse, status_code=201)
async def admin_create_gateway(
    data: GatewayCreate, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    if data.bus_id:
        bus = await db.get(Bus, data.bus_id)
        if not bus or not bus.is_active:
            raise HTTPException(404, "Active bus not found")
    gw = Gateway(id=new_uuid(), **data.model_dump())
    db.add(gw)
    await log_action(db, actor=user["email"], action="CREATE_GATEWAY",
                     entity_type="gateway", entity_id=gw.id)
    await db.commit()
    await db.refresh(gw)
    return GatewayResponse.model_validate(gw)


@router.put("/gateways/{gw_id}", response_model=GatewayResponse)
async def admin_update_gateway(
    gw_id: str, data: GatewayUpdate,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    gw = await db.get(Gateway, gw_id)
    if not gw:
        raise HTTPException(404, "Gateway not found")
    changes = data.model_dump(exclude_unset=True)
    if "bus_id" in changes and changes["bus_id"] is not None:
        bus = await db.get(Bus, changes["bus_id"])
        if not bus or not bus.is_active:
            raise HTTPException(404, "Active bus not found")
    reassociated = "bus_id" in changes and changes["bus_id"] != gw.bus_id
    reconfigured = any(key in changes for key in ("serial_port", "baud_rate"))
    for field, value in changes.items():
        setattr(gw, field, value)
    if reassociated or reconfigured:
        gw.status = "offline"
        gw.last_seen_at = None
        gw.last_error = None
        gw.last_count = None
        gw.last_count_at = None
    gw.updated_at = utcnow()
    await log_action(db, actor=user["email"], action="UPDATE_GATEWAY_ASSOCIATION",
                     entity_type="gateway", entity_id=gw_id)
    await db.commit()
    await db.refresh(gw)
    return GatewayResponse.model_validate(gw)


@router.delete("/gateways/{gw_id}", status_code=204)
async def admin_delete_gateway(
    gw_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    gw = await db.get(Gateway, gw_id)
    if not gw:
        raise HTTPException(404, "Gateway not found")
    # Unassign the device; occupancy readings retain their bus and timestamp history.
    gw.bus_id = None
    gw.status = "offline"
    gw.last_seen_at = None
    gw.last_error = None
    gw.last_count = None
    gw.last_count_at = None
    gw.updated_at = utcnow()
    for sensor in gw.sensors:
        sensor.status = "offline"
        sensor.updated_at = utcnow()
    await db.commit()


# ═══════════════════════════════════════════════════════════════
# SENSOR CRUD
# ═══════════════════════════════════════════════════════════════

@router.get("/sensors", response_model=PaginatedResponse)
async def admin_list_sensors(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    total = (await db.execute(select(func.count(Sensor.id)))).scalar()
    offset = (page - 1) * page_size
    items = (await db.execute(
        select(Sensor).offset(offset).limit(page_size).order_by(Sensor.sensor_identifier)
    )).scalars().all()
    return PaginatedResponse(
        items=[SensorResponse.model_validate(s) for s in items],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.post("/sensors", response_model=SensorResponse, status_code=201)
async def admin_create_sensor(
    data: SensorCreate, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    gateway = await db.get(Gateway, data.gateway_id)
    if not gateway:
        raise HTTPException(404, "Gateway not found")
    gateway.status = "offline"
    gateway.last_seen_at = None
    gateway.last_error = None
    gateway.last_count = None
    gateway.last_count_at = None
    sensor = Sensor(id=new_uuid(), **data.model_dump())
    db.add(sensor)
    await log_action(db, actor=user["email"], action="CREATE_SENSOR",
                     entity_type="sensor", entity_id=sensor.id)
    await db.commit()
    await db.refresh(sensor)
    return SensorResponse.model_validate(sensor)


@router.put("/sensors/{sensor_id}", response_model=SensorResponse)
async def admin_update_sensor(
    sensor_id: str, data: SensorUpdate,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    sensor = await db.get(Sensor, sensor_id)
    if not sensor:
        raise HTTPException(404, "Sensor not found")
    changes = data.model_dump(exclude_unset=True)
    if "gateway_id" in changes:
        if not changes["gateway_id"]:
            raise HTTPException(422, "A sensor must remain assigned to a gateway")
        new_gateway = await db.get(Gateway, changes["gateway_id"])
        if not new_gateway:
            raise HTTPException(404, "Gateway not found")
    old_gateway_id = sensor.gateway_id
    for field, value in changes.items():
        setattr(sensor, field, value)
    if "gateway_id" in changes and changes["gateway_id"] != old_gateway_id:
        for gateway_id in {old_gateway_id, changes["gateway_id"]}:
            gateway = await db.get(Gateway, gateway_id)
            if gateway:
                gateway.status = "offline"
                gateway.last_seen_at = None
                gateway.last_error = None
                gateway.last_count = None
                gateway.last_count_at = None
                gateway.updated_at = utcnow()
    sensor.updated_at = utcnow()
    await db.commit()
    await db.refresh(sensor)
    return SensorResponse.model_validate(sensor)


@router.delete("/sensors/{sensor_id}", status_code=204)
async def admin_delete_sensor(
    sensor_id: str, db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    sensor = await db.get(Sensor, sensor_id)
    if not sensor:
        raise HTTPException(404, "Sensor not found")
    gateway = await db.get(Gateway, sensor.gateway_id)
    await db.delete(sensor)
    if gateway:
        remaining = (await db.execute(select(Sensor.id).where(
            Sensor.gateway_id == gateway.id, Sensor.id != sensor_id
        ).limit(1))).scalar_one_or_none()
        if remaining is None:
            gateway.status = "offline"
            gateway.last_seen_at = None
            gateway.last_error = None
            gateway.last_count = None
            gateway.last_count_at = None
    await db.commit()


# ═══════════════════════════════════════════════════════════════
# OCCUPANCY (admin views)
# ═══════════════════════════════════════════════════════════════

@router.get("/occupancy/events", response_model=PaginatedResponse)
async def admin_list_events(
    page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
    bus_id: Optional[str] = None,
    event_type: Optional[str] = None,
    processing_status: Optional[str] = None,
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    """List occupancy events with filters."""
    query = select(OccupancyEvent).where(OccupancyEvent.is_simulated == False)
    count_query = select(func.count(OccupancyEvent.id)).where(OccupancyEvent.is_simulated == False)

    if bus_id:
        query = query.where(OccupancyEvent.bus_id == bus_id)
        count_query = count_query.where(OccupancyEvent.bus_id == bus_id)
    if event_type:
        query = query.where(OccupancyEvent.event_type == event_type)
        count_query = count_query.where(OccupancyEvent.event_type == event_type)
    if processing_status:
        query = query.where(OccupancyEvent.processing_status == processing_status)
        count_query = count_query.where(OccupancyEvent.processing_status == processing_status)

    total = (await db.execute(count_query)).scalar()
    offset = (page - 1) * page_size
    items = (await db.execute(
        query.offset(offset).limit(page_size).order_by(OccupancyEvent.server_timestamp.desc())
    )).scalars().all()

    return PaginatedResponse(
        items=[OccupancyEventResponse.model_validate(e) for e in items],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.get("/occupancy/stop-counts", response_model=PaginatedResponse)
async def admin_list_stop_counts(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    bus_id: Optional[str] = None, stop_id: Optional[str] = None,
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    previous_count = func.lag(StopOccupancyCount.passenger_count).over(
        partition_by=(StopOccupancyCount.bus_id, StopOccupancyCount.stop_id),
        order_by=(StopOccupancyCount.recorded_at.asc(), StopOccupancyCount.id.asc()),
    ).label("previous_passenger_count")
    query = select(StopOccupancyCount, Bus, Stop, previous_count).join(Bus, StopOccupancyCount.bus_id == Bus.id).join(
        Stop, StopOccupancyCount.stop_id == Stop.id
    )
    count_query = select(func.count(StopOccupancyCount.id))
    if bus_id:
        query = query.where(StopOccupancyCount.bus_id == bus_id)
        count_query = count_query.where(StopOccupancyCount.bus_id == bus_id)
    if stop_id:
        query = query.where(StopOccupancyCount.stop_id == stop_id)
        count_query = count_query.where(StopOccupancyCount.stop_id == stop_id)
    total = (await db.execute(count_query)).scalar() or 0
    rows = (await db.execute(query.order_by(StopOccupancyCount.recorded_at.desc(), StopOccupancyCount.id.desc())
        .offset((page - 1) * page_size).limit(page_size))).all()
    items = [StopOccupancyCountResponse(
        id=count.id, bus_id=count.bus_id, stop_id=count.stop_id,
        bus_registration=bus.registration_number, stop_name=stop.name,
        passenger_count=count.passenger_count, recorded_by=count.recorded_by,
        previous_passenger_count=previous,
        passenger_change=(count.passenger_count - previous) if previous is not None else None,
        movement=("BOARDED" if count.passenger_count > previous else "DEBOARDED" if count.passenger_count < previous else "NO_CHANGE") if previous is not None else None,
        recorded_at=count.recorded_at,
    ) for count, bus, stop, previous in rows]
    return PaginatedResponse(items=items, total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total else 0)


@router.post("/occupancy/stop-counts", response_model=StopOccupancyCountResponse, status_code=201)
async def admin_record_stop_count(
    data: StopOccupancyCountCreate,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    bus = await db.get(Bus, data.bus_id)
    stop = await db.get(Stop, data.stop_id)
    if not bus or not bus.is_active:
        raise HTTPException(404, "Active bus not found")
    if not stop or not stop.is_active:
        raise HTTPException(404, "Active stop not found")
    assignment = (await db.execute(select(BusRouteAssignment).where(
        BusRouteAssignment.bus_id == bus.id, BusRouteAssignment.is_active == True
    ))).scalar_one_or_none()
    if not assignment:
        raise HTTPException(409, "Assign this bus to a route before recording a stop count")
    route_stop = (await db.execute(select(RouteStop.id).where(
        RouteStop.route_id == assignment.route_id, RouteStop.stop_id == stop.id
    ))).scalar_one_or_none()
    if not route_stop:
        raise HTTPException(409, "This stop is not assigned to the bus's active route")

    passenger_count = data.passenger_count
    if data.use_sensor_reading:
        gateway = (await db.execute(select(Gateway).where(
            Gateway.bus_id == bus.id,
            Gateway.status == "connected",
            Gateway.last_count.is_not(None),
            Gateway.last_count_at.is_not(None),
            Gateway.last_seen_at.is_not(None),
        ).order_by(Gateway.last_count_at.desc()).limit(1))).scalar_one_or_none()
        if not gateway:
            raise HTTPException(409, "No connected sensor with a recent onboard count is available for this bus")
        now = utcnow()
        sensor_time = gateway.last_count_at
        if sensor_time.tzinfo is None:
            sensor_time = sensor_time.replace(tzinfo=timezone.utc)
        heartbeat_time = gateway.last_seen_at
        if heartbeat_time.tzinfo is None:
            heartbeat_time = heartbeat_time.replace(tzinfo=timezone.utc)
        sensor_age = (now - sensor_time).total_seconds()
        heartbeat_age = (now - heartbeat_time).total_seconds()
        if sensor_age < -5 or sensor_age > settings.OCCUPANCY_FRESHNESS_LIVE_SECONDS:
            raise HTTPException(409, "The latest sensor count is stale. Wait for a fresh reading or enter a count manually")
        if heartbeat_age < -5 or heartbeat_age > settings.GATEWAY_HEARTBEAT_TIMEOUT_SECONDS:
            raise HTTPException(409, "The sensor bridge is disconnected. Wait for it to reconnect or enter a count manually")
        passenger_count = gateway.last_count
    if passenger_count is None:
        raise HTTPException(422, "Provide a passenger count or use the latest sensor reading")

    previous_count = (await db.execute(select(StopOccupancyCount.passenger_count).where(
        StopOccupancyCount.bus_id == bus.id,
        StopOccupancyCount.stop_id == stop.id,
    ).order_by(StopOccupancyCount.recorded_at.desc(), StopOccupancyCount.id.desc()).limit(1))).scalar_one_or_none()

    now = utcnow()
    count = StopOccupancyCount(
        id=new_uuid(), bus_id=bus.id, stop_id=stop.id,
        passenger_count=passenger_count, recorded_by=user["email"], recorded_at=now,
    )
    db.add(count)
    snapshot = (await db.execute(select(OccupancySnapshot).where(
        OccupancySnapshot.bus_id == bus.id
    ))).scalar_one_or_none()
    if snapshot is None:
        snapshot = OccupancySnapshot(id=new_uuid(), bus_id=bus.id, capacity=bus.capacity)
        db.add(snapshot)
    snapshot.current_occupancy = passenger_count
    snapshot.capacity = bus.capacity
    snapshot.occupancy_percentage = round(passenger_count / bus.capacity * 100, 1)
    snapshot.crowd_level = classify_crowd(passenger_count, bus.capacity)
    snapshot.last_event_at = now
    snapshot.data_quality = calculate_freshness(now)
    snapshot.is_simulated = False
    snapshot.updated_at = now
    await log_action(db, actor=user["email"], action="RECORD_STOP_OCCUPANCY",
        entity_type="stop_occupancy_count", entity_id=count.id,
        details=f"Bus {bus.registration_number}, stop {stop.name}, count {passenger_count}")
    await db.commit()
    return StopOccupancyCountResponse(
        id=count.id, bus_id=bus.id, stop_id=stop.id,
        bus_registration=bus.registration_number, stop_name=stop.name,
        passenger_count=count.passenger_count,
        previous_passenger_count=previous_count,
        passenger_change=(count.passenger_count - previous_count) if previous_count is not None else None,
        movement=("BOARDED" if count.passenger_count > previous_count else "DEBOARDED" if count.passenger_count < previous_count else "NO_CHANGE") if previous_count is not None else None,
        recorded_by=count.recorded_by,
        recorded_at=count.recorded_at,
    )


@router.delete("/occupancy/stop-counts/{stop_count_id}", status_code=204)
async def admin_delete_stop_count(
    stop_count_id: str,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    """Delete one stop-count history record without changing current occupancy."""
    count = await db.get(StopOccupancyCount, stop_count_id)
    if not count:
        raise HTTPException(404, "Stop count not found")
    await log_action(
        db, actor=user["email"], action="DELETE_STOP_OCCUPANCY_COUNT",
        entity_type="stop_occupancy_count", entity_id=count.id,
        details=f"Deleted stop-count history record for bus {count.bus_id} at stop {count.stop_id}",
    )
    await db.delete(count)
    await db.commit()


@router.get("/occupancy/snapshots", response_model=list[OccupancySnapshotResponse])
async def admin_list_snapshots(
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    """List all occupancy snapshots."""
    result = await db.execute(select(OccupancySnapshot).where(OccupancySnapshot.is_simulated == False))
    return [OccupancySnapshotResponse.model_validate(s) for s in result.scalars().all()]


@router.post("/occupancy/reset/{bus_id}", response_model=OccupancySnapshotResponse)
async def admin_reset_occupancy(
    bus_id: str,
    reason: str = Query("Manual admin reset"),
    db: AsyncSession = Depends(get_db),
    user: dict = Depends(require_admin),
):
    """Reset bus occupancy to zero (reconciliation)."""
    try:
        snapshot = await reset_bus_occupancy(db, bus_id, actor=user["email"], reason=reason)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return OccupancySnapshotResponse.model_validate(snapshot)


# ═══════════════════════════════════════════════════════════════
# ALERTS
# ═══════════════════════════════════════════════════════════════

@router.get("/alerts", response_model=PaginatedResponse)
async def admin_list_alerts(
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
    is_acknowledged: Optional[bool] = None,
    severity: Optional[str] = None,
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    query = select(Alert)
    count_query = select(func.count(Alert.id))
    if is_acknowledged is not None:
        query = query.where(Alert.is_acknowledged == is_acknowledged)
        count_query = count_query.where(Alert.is_acknowledged == is_acknowledged)
    if severity:
        query = query.where(Alert.severity == severity)
        count_query = count_query.where(Alert.severity == severity)

    total = (await db.execute(count_query)).scalar()
    offset = (page - 1) * page_size
    items = (await db.execute(
        query.offset(offset).limit(page_size).order_by(Alert.created_at.desc())
    )).scalars().all()

    return PaginatedResponse(
        items=[AlertResponse.model_validate(a) for a in items],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.post("/alerts/{alert_id}/acknowledge", response_model=AlertResponse)
async def admin_acknowledge_alert(
    alert_id: str, data: AlertAcknowledge,
    db: AsyncSession = Depends(get_db), user: dict = Depends(require_admin),
):
    alert = await db.get(Alert, alert_id)
    if not alert:
        raise HTTPException(404, "Alert not found")
    alert.is_acknowledged = True
    alert.acknowledged_by = user["email"]
    alert.acknowledged_at = utcnow()
    await log_action(db, actor=user["email"], action="ACKNOWLEDGE_ALERT",
                     entity_type="alert", entity_id=alert_id)
    await db.commit()
    await db.refresh(alert)
    return AlertResponse.model_validate(alert)


# ═══════════════════════════════════════════════════════════════
# ANALYTICS
# ═══════════════════════════════════════════════════════════════

@router.get("/analytics/overview")
async def admin_analytics_overview(
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    """Dashboard analytics overview."""
    total_buses = (await db.execute(select(func.count(Bus.id)))).scalar()
    active_buses = (await db.execute(
        select(func.count(Bus.id)).where(Bus.is_active == True)
    )).scalar()
    total_routes = (await db.execute(select(func.count(Route.id)))).scalar()
    total_stops = (await db.execute(select(func.count(Stop.id)))).scalar()
    total_events = (await db.execute(select(func.count(OccupancyEvent.id)).where(OccupancyEvent.is_simulated == False))).scalar()
    total_gateways = (await db.execute(select(func.count(Gateway.id)))).scalar()
    total_sensors = (await db.execute(select(func.count(Sensor.id)))).scalar()
    unack_alerts = (await db.execute(
        select(func.count(Alert.id)).where(Alert.is_acknowledged == False)
    )).scalar()

    # Crowd distribution
    snapshots = (await db.execute(select(OccupancySnapshot).where(OccupancySnapshot.is_simulated == False))).scalars().all()
    crowd_dist = {"LOW": 0, "MODERATE": 0, "HIGH": 0, "VERY_HIGH": 0, "OVER_CAPACITY": 0, "UNKNOWN": 0}
    for s in snapshots:
        level = s.crowd_level if s.crowd_level in crowd_dist else "UNKNOWN"
        crowd_dist[level] += 1

    return {
        "total_buses": total_buses,
        "active_buses": active_buses,
        "total_routes": total_routes,
        "total_stops": total_stops,
        "total_events": total_events,
        "total_gateways": total_gateways,
        "total_sensors": total_sensors,
        "unacknowledged_alerts": unack_alerts,
        "crowd_distribution": crowd_dist,
    }


@router.get("/analytics/events")
async def admin_analytics_events(
    bus_id: Optional[str] = None,
    hours: int = Query(24, ge=1, le=168),
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    """Event volume analytics."""
    from datetime import timedelta
    cutoff = utcnow() - timedelta(hours=hours)

    query = select(
        func.strftime("%Y-%m-%d %H:00", OccupancyEvent.server_timestamp).label("hour"),
        OccupancyEvent.event_type,
        func.count(OccupancyEvent.id).label("count"),
    ).where(OccupancyEvent.server_timestamp >= cutoff, OccupancyEvent.is_simulated == False)

    if bus_id:
        query = query.where(OccupancyEvent.bus_id == bus_id)

    query = query.group_by("hour", OccupancyEvent.event_type).order_by("hour")
    result = await db.execute(query)

    return [{"hour": r.hour, "event_type": r.event_type, "count": r.count} for r in result.all()]


# ═══════════════════════════════════════════════════════════════
# AUDIT LOGS
# ═══════════════════════════════════════════════════════════════

@router.get("/audit-logs", response_model=PaginatedResponse)
async def admin_list_audit_logs(
    page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db), _user: dict = Depends(require_admin),
):
    total = (await db.execute(select(func.count(AuditLog.id)))).scalar()
    offset = (page - 1) * page_size
    items = (await db.execute(
        select(AuditLog).offset(offset).limit(page_size).order_by(AuditLog.timestamp.desc())
    )).scalars().all()
    return PaginatedResponse(
        items=[AuditLogResponse.model_validate(a) for a in items],
        total=total, page=page, page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )
