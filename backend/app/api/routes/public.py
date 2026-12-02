"""
Public API routes — accessible without authentication.
Exposes bus, route, stop, and occupancy data for passengers.
"""

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, and_, or_
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.orm import aliased

from app.db.session import get_db
from app.models.models import (
    Bus, Route, Stop, RouteStop, OccupancySnapshot, BusRouteAssignment,
    OccupancyReading, Gateway, Sensor, TransitFeedImport, TransitFeedRoute,
    TransitFeedStop, TransitFeedTrip, TransitFeedStopTime, TransitFeedShapePoint,
)
from app.schemas.schemas import (
    BusPublicResponse, RouteResponse, StopResponse, OccupancyPublicResponse,
    RouteStopResponse, PaginatedResponse,
    GatewayResponse,
)
from app.services.occupancy_service import calculate_freshness
from app.services.transit_arrivals import get_stop_arrivals

router = APIRouter(prefix="/api/v1/public", tags=["Public"])


async def get_active_transit_feed(db: AsyncSession):
    try:
        result = await db.execute(
            select(TransitFeedImport).where(TransitFeedImport.is_active == True)
            .order_by(TransitFeedImport.imported_at.desc()).limit(1)
        )
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Transit feed schema is not available in the configured database; apply the GTFS migration and import a feed",
        ) from exc
    feed = result.scalar_one_or_none()
    if not feed:
        raise HTTPException(status_code=503, detail="Transit route data is not available")
    return feed


def transit_feed_summary(feed: TransitFeedImport) -> dict:
    return {
        "source_name": feed.source_name,
        "source_url": feed.source_url,
        "publisher_name": feed.publisher_name,
        "publisher_url": feed.publisher_url,
        "license_name": feed.license_name,
        "feed_version": feed.feed_version,
        "feed_start_date": feed.feed_start_date,
        "feed_end_date": feed.feed_end_date,
        "agency_timezone": feed.agency_timezone,
        "data_quality_note": feed.data_quality_note,
    }


# ─── Buses ────────────────────────────────────────────────────

@router.get("/buses", response_model=PaginatedResponse)
async def list_buses(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = None,
    is_active: Optional[bool] = True,
    db: AsyncSession = Depends(get_db),
):
    """List active buses with optional search filtering."""
    query = select(Bus)
    count_query = select(func.count(Bus.id))

    if is_active is not None:
        query = query.where(Bus.is_active == is_active)
        count_query = count_query.where(Bus.is_active == is_active)

    if search:
        search_filter = f"%{search}%"
        query = query.where(
            (Bus.registration_number.ilike(search_filter))
            | (Bus.display_name.ilike(search_filter))
            | (Bus.fleet_number.ilike(search_filter))
        )
        count_query = count_query.where(
            (Bus.registration_number.ilike(search_filter))
            | (Bus.display_name.ilike(search_filter))
            | (Bus.fleet_number.ilike(search_filter))
        )

    # Count
    total_result = await db.execute(count_query)
    total = total_result.scalar()

    # Paginate
    offset = (page - 1) * page_size
    query = query.offset(offset).limit(page_size).order_by(Bus.registration_number)
    result = await db.execute(query)
    buses = result.scalars().all()

    return PaginatedResponse(
        items=[BusPublicResponse.model_validate(b) for b in buses],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.get("/buses/{bus_id}", response_model=BusPublicResponse)
async def get_bus(bus_id: str, db: AsyncSession = Depends(get_db)):
    """Get a single bus by ID."""
    bus = await db.get(Bus, bus_id)
    if not bus or not bus.is_active:
        raise HTTPException(status_code=404, detail="Bus not found")
    return BusPublicResponse.model_validate(bus)


@router.get("/buses/{bus_id}/sensors")
async def get_bus_sensor_status(bus_id: str, db: AsyncSession = Depends(get_db)):
    """Expose association and verified connection state without local port details."""
    bus = await db.get(Bus, bus_id)
    if not bus or not bus.is_active:
        raise HTTPException(status_code=404, detail="Bus not found")
    gateways = (await db.execute(select(Gateway).where(Gateway.bus_id == bus_id))).scalars().all()
    result = []
    for gateway in gateways:
        sensors = (await db.execute(select(Sensor).where(Sensor.gateway_id == gateway.id))).scalars().all()
        gateway_data = GatewayResponse.model_validate(gateway)
        if sensors:
            result.extend({
                "sensor_identifier": sensor.sensor_identifier,
                "sensor_type": sensor.sensor_type,
                "position": sensor.position,
                "connection_state": gateway_data.connection_state,
                "last_seen_at": gateway.last_seen_at,
                "last_error": gateway.last_error if gateway_data.connection_state == "error" else None,
            } for sensor in sensors)
        else:
            result.append({
                "sensor_identifier": None,
                "sensor_type": None,
                "position": None,
                "connection_state": gateway_data.connection_state,
                "last_seen_at": gateway.last_seen_at,
                "last_error": gateway.last_error if gateway_data.connection_state == "error" else None,
            })
    return {"bus_id": bus_id, "sensors": result}


# ─── Routes ───────────────────────────────────────────────────

@router.get("/routes", response_model=PaginatedResponse)
async def list_routes(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    """List active routes."""
    count_result = await db.execute(
        select(func.count(Route.id)).where(Route.is_active == True)
    )
    total = count_result.scalar()

    offset = (page - 1) * page_size
    result = await db.execute(
        select(Route)
        .where(Route.is_active == True)
        .offset(offset).limit(page_size)
        .order_by(Route.route_number)
    )
    routes = result.scalars().all()

    return PaginatedResponse(
        items=[RouteResponse.model_validate(r) for r in routes],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.get("/routes/{route_id}")
async def get_route(route_id: str, db: AsyncSession = Depends(get_db)):
    """Get a route with its stops."""
    result = await db.execute(
        select(Route)
        .options(selectinload(Route.route_stops).selectinload(RouteStop.stop))
        .where(Route.id == route_id, Route.is_active == True)
    )
    route = result.scalar_one_or_none()
    if not route:
        raise HTTPException(status_code=404, detail="Route not found")

    stops = [
        {
            "stop_order": rs.stop_order,
            "stop": StopResponse.model_validate(rs.stop).model_dump() if rs.stop else None,
        }
        for rs in sorted(route.route_stops, key=lambda x: x.stop_order)
    ]

    return {
        **RouteResponse.model_validate(route).model_dump(),
        "stops": stops,
    }


@router.get("/transit/routes")
async def list_transit_routes(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    search: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List records from the active, attributed GTFS feed."""
    feed = await get_active_transit_feed(db)
    query = select(TransitFeedRoute).where(TransitFeedRoute.feed_id == feed.id)
    count_query = select(func.count(TransitFeedRoute.gtfs_route_id)).where(
        TransitFeedRoute.feed_id == feed.id
    )
    if search:
        term = f"%{search.strip()}%"
        filter_by_search = or_(
            TransitFeedRoute.route_short_name.ilike(term),
            TransitFeedRoute.route_long_name.ilike(term),
            TransitFeedRoute.gtfs_route_id.ilike(term),
        )
        query = query.where(filter_by_search)
        count_query = count_query.where(filter_by_search)

    total = (await db.execute(count_query)).scalar_one()
    routes = (await db.execute(
        query.order_by(
            TransitFeedRoute.route_short_name,
            TransitFeedRoute.route_long_name,
            TransitFeedRoute.gtfs_route_id,
        ).offset((page - 1) * page_size).limit(page_size)
    )).scalars().all()

    return {
        "items": [{
            "id": route.gtfs_route_id,
            "route_short_name": route.route_short_name,
            "route_long_name": route.route_long_name,
            "route_desc": route.route_desc,
            "route_type": route.route_type,
        } for route in routes],
        "feed": transit_feed_summary(feed),
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size if total else 0,
    }


@router.get("/transit/routes/{route_id}")
async def get_transit_route(
    route_id: str,
    pattern_page: int = Query(1, ge=1),
    pattern_page_size: int = Query(10, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
):
    """Return the route plus paginated direction/shape patterns and their ordered stops."""
    feed = await get_active_transit_feed(db)
    route_result = await db.execute(select(TransitFeedRoute).where(
        TransitFeedRoute.feed_id == feed.id,
        TransitFeedRoute.gtfs_route_id == route_id,
    ))
    route = route_result.scalar_one_or_none()
    if not route:
        raise HTTPException(status_code=404, detail="Transit route not found")

    base_patterns = select(
        TransitFeedTrip.direction_id,
        TransitFeedTrip.trip_headsign,
        TransitFeedTrip.shape_id,
    ).where(
        TransitFeedTrip.feed_id == feed.id,
        TransitFeedTrip.gtfs_route_id == route_id,
    ).group_by(
        TransitFeedTrip.direction_id,
        TransitFeedTrip.trip_headsign,
        TransitFeedTrip.shape_id,
    ).subquery()
    total_patterns = (await db.execute(
        select(func.count()).select_from(base_patterns)
    )).scalar_one()

    patterns = (await db.execute(
        select(
            func.min(TransitFeedTrip.gtfs_trip_id).label("representative_trip_id"),
            TransitFeedTrip.direction_id,
            TransitFeedTrip.trip_headsign,
            TransitFeedTrip.shape_id,
        ).where(
            TransitFeedTrip.feed_id == feed.id,
            TransitFeedTrip.gtfs_route_id == route_id,
        ).group_by(
            TransitFeedTrip.direction_id,
            TransitFeedTrip.trip_headsign,
            TransitFeedTrip.shape_id,
        ).order_by(
            TransitFeedTrip.direction_id,
            TransitFeedTrip.trip_headsign,
            TransitFeedTrip.shape_id,
        ).offset((pattern_page - 1) * pattern_page_size).limit(pattern_page_size)
    )).all()

    trip_ids = [pattern.representative_trip_id for pattern in patterns]
    stops_by_trip = {trip_id: [] for trip_id in trip_ids}
    if trip_ids:
        stop_rows = (await db.execute(
            select(
                TransitFeedStopTime.gtfs_trip_id,
                TransitFeedStopTime.stop_sequence,
                TransitFeedStopTime.arrival_time,
                TransitFeedStopTime.departure_time,
                TransitFeedStop.gtfs_stop_id,
                TransitFeedStop.stop_name,
                TransitFeedStop.latitude,
                TransitFeedStop.longitude,
            ).join(
                TransitFeedStop,
                and_(
                    TransitFeedStop.feed_id == TransitFeedStopTime.feed_id,
                    TransitFeedStop.gtfs_stop_id == TransitFeedStopTime.gtfs_stop_id,
                ),
            ).where(
                TransitFeedStopTime.feed_id == feed.id,
                TransitFeedStopTime.gtfs_trip_id.in_(trip_ids),
            ).order_by(TransitFeedStopTime.gtfs_trip_id, TransitFeedStopTime.stop_sequence)
        )).all()
        for row in stop_rows:
            stops_by_trip[row.gtfs_trip_id].append({
                "stop_id": row.gtfs_stop_id,
                "stop_order": row.stop_sequence,
                "name": row.stop_name,
                "latitude": row.latitude,
                "longitude": row.longitude,
                "scheduled_arrival": row.arrival_time,
                "scheduled_departure": row.departure_time,
            })

    return {
        "id": route.gtfs_route_id,
        "route_short_name": route.route_short_name,
        "route_long_name": route.route_long_name,
        "route_desc": route.route_desc,
        "route_type": route.route_type,
        "feed": transit_feed_summary(feed),
        "patterns": [{
            "trip_id": pattern.representative_trip_id,
            "direction_id": pattern.direction_id,
            "headsign": pattern.trip_headsign,
            "shape_id": pattern.shape_id,
            "stops": stops_by_trip[pattern.representative_trip_id],
        } for pattern in patterns],
        "pattern_page": pattern_page,
        "pattern_page_size": pattern_page_size,
        "total_patterns": total_patterns,
        "total_pattern_pages": (total_patterns + pattern_page_size - 1) // pattern_page_size if total_patterns else 0,
    }


@router.get("/transit/stops")
async def list_transit_stops(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=5000),
    search: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """Search stops from the active imported GTFS feed."""
    feed = await get_active_transit_feed(db)
    query = select(TransitFeedStop).where(TransitFeedStop.feed_id == feed.id)
    count_query = select(func.count(TransitFeedStop.gtfs_stop_id)).where(TransitFeedStop.feed_id == feed.id)
    if search:
        term = f"%{search.strip()}%"
        filter_by_search = or_(
            TransitFeedStop.stop_name.ilike(term),
            TransitFeedStop.stop_code.ilike(term),
            TransitFeedStop.gtfs_stop_id.ilike(term),
        )
        query = query.where(filter_by_search)
        count_query = count_query.where(filter_by_search)
    total = (await db.execute(count_query)).scalar_one()
    stops = (await db.execute(
        query.order_by(TransitFeedStop.stop_name, TransitFeedStop.gtfs_stop_id)
        .offset((page - 1) * page_size).limit(page_size)
    )).scalars().all()
    return {
        "items": [{
            "id": stop.gtfs_stop_id,
            "stop_code": stop.stop_code,
            "stop_name": stop.stop_name,
            "latitude": stop.latitude,
            "longitude": stop.longitude,
            "parent_station": stop.parent_station,
        } for stop in stops],
        "feed": transit_feed_summary(feed),
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size if total else 0,
    }


@router.get("/transit/journey-options")
async def transit_journey_options(
    from_stop_id: str = Query(..., min_length=1, max_length=100),
    to_stop_id: str = Query(..., min_length=1, max_length=100),
    db: AsyncSession = Depends(get_db),
):
    """Find scheduled GTFS trips that visit the selected stops in travel order."""
    if from_stop_id == to_stop_id:
        return {"items": []}
    feed = await get_active_transit_feed(db)

    async def equivalent_stop_ids(stop_id: str) -> list[str]:
        selected = await db.get(TransitFeedStop, {"feed_id": feed.id, "gtfs_stop_id": stop_id})
        if not selected:
            raise HTTPException(status_code=404, detail=f"Transit stop {stop_id} was not found")
        # GTFS may put stop times on a platform, its parent station, or a duplicate
        # stop record for the same physical stop. Resolve only same-name records
        # within a short walking distance, plus explicit parent/child relations.
        station_ids = {stop_id}
        if selected.parent_station:
            station_ids.add(selected.parent_station)
        statement = select(TransitFeedStop).where(
            TransitFeedStop.feed_id == feed.id,
            or_(
                TransitFeedStop.gtfs_stop_id.in_(station_ids),
                TransitFeedStop.parent_station.in_(station_ids),
                func.lower(func.trim(TransitFeedStop.stop_name)) == selected.stop_name.strip().lower(),
            ),
        )
        candidates = (await db.execute(statement)).scalars().all()
        from math import asin, cos, radians, sin, sqrt
        def distance_km(candidate):
            lat1, lat2 = radians(selected.latitude), radians(candidate.latitude)
            dlat = lat2 - lat1
            dlon = radians(candidate.longitude - selected.longitude)
            a = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlon / 2) ** 2
            return 6371 * 2 * asin(sqrt(a))
        ids = {stop_id}
        for candidate in candidates:
            explicitly_related = candidate.gtfs_stop_id in station_ids or candidate.parent_station in station_ids
            if explicitly_related or distance_km(candidate) <= 0.08:
                ids.add(candidate.gtfs_stop_id)
        return list(ids)

    origin_stop_ids = await equivalent_stop_ids(from_stop_id)
    destination_stop_ids = await equivalent_stop_ids(to_stop_id)
    origin = aliased(TransitFeedStopTime)
    destination = aliased(TransitFeedStopTime)
    query = select(
        TransitFeedRoute.gtfs_route_id,
        TransitFeedRoute.route_short_name,
        TransitFeedRoute.route_long_name,
        TransitFeedTrip.trip_headsign,
        origin.departure_time,
        destination.arrival_time,
        origin.stop_sequence.label("origin_sequence"),
        destination.stop_sequence.label("destination_sequence"),
    ).join(
        TransitFeedTrip,
        and_(TransitFeedTrip.feed_id == TransitFeedRoute.feed_id,
             TransitFeedTrip.gtfs_route_id == TransitFeedRoute.gtfs_route_id),
    ).join(
        origin,
        and_(origin.feed_id == TransitFeedTrip.feed_id,
             origin.gtfs_trip_id == TransitFeedTrip.gtfs_trip_id),
    ).join(
        destination,
        and_(destination.feed_id == TransitFeedTrip.feed_id,
             destination.gtfs_trip_id == TransitFeedTrip.gtfs_trip_id),
    ).where(
        TransitFeedRoute.feed_id == feed.id,
        origin.gtfs_stop_id.in_(origin_stop_ids),
        destination.gtfs_stop_id.in_(destination_stop_ids),
        origin.stop_sequence < destination.stop_sequence,
    ).distinct().limit(500)
    rows = (await db.execute(query)).all()
    return {"items": [{
        "route_id": row.gtfs_route_id,
        "route_short_name": row.route_short_name,
        "route_long_name": row.route_long_name,
        "headsign": row.trip_headsign,
        "departure_time": row.departure_time,
        "arrival_time": row.arrival_time,
        "stop_count": max(0, int(row.destination_sequence or 0) - int(row.origin_sequence or 0)),
    } for row in rows]}


@router.get("/transit/stops/{stop_id}/nearby")
async def nearby_transit_stops(
    stop_id: str,
    limit: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    """Return coordinate-nearby stops, ordered by straight-line distance."""
    feed = await get_active_transit_feed(db)
    selected = await db.execute(select(TransitFeedStop).where(
        TransitFeedStop.feed_id == feed.id,
        TransitFeedStop.gtfs_stop_id == stop_id,
    ))
    selected = selected.scalar_one_or_none()
    if not selected:
        raise HTTPException(status_code=404, detail="Transit feed stop not found")
    # A small coordinate window keeps the candidate query bounded; haversine ordering is done below.
    lat_delta = 0.045
    lon_delta = 0.055
    candidates = (await db.execute(select(TransitFeedStop).where(
        TransitFeedStop.feed_id == feed.id,
        TransitFeedStop.gtfs_stop_id != stop_id,
        TransitFeedStop.latitude.between(selected.latitude - lat_delta, selected.latitude + lat_delta),
        TransitFeedStop.longitude.between(selected.longitude - lon_delta, selected.longitude + lon_delta),
    ))).scalars().all()
    from math import asin, cos, radians, sin, sqrt
    def distance(stop):
        lat1, lat2 = radians(selected.latitude), radians(stop.latitude)
        dlat = lat2 - lat1
        dlon = radians(stop.longitude - selected.longitude)
        a = sin(dlat / 2) ** 2 + cos(lat1) * cos(lat2) * sin(dlon / 2) ** 2
        return 6371 * 2 * asin(sqrt(a))
    items = sorted(candidates, key=distance)[:limit]
    return {"items": [{"id": stop.gtfs_stop_id, "stop_name": stop.stop_name,
        "latitude": stop.latitude, "longitude": stop.longitude,
        "distance_km": round(distance(stop), 2)} for stop in items]}


@router.get("/transit/stops/{stop_id}/arrivals")
async def get_transit_stop_arrivals(
    stop_id: str,
    route: Optional[str] = Query(None, min_length=1, max_length=100),
    limit: int = Query(30, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    """Combine fresh live predictions with today's active GTFS timetable at a stop."""
    feed = await get_active_transit_feed(db)
    stop = await db.execute(select(TransitFeedStop).where(
        TransitFeedStop.feed_id == feed.id,
        TransitFeedStop.gtfs_stop_id == stop_id,
    ))
    stop = stop.scalar_one_or_none()
    if not stop:
        raise HTTPException(status_code=404, detail="Transit feed stop not found")
    return await get_stop_arrivals(db, feed, stop, route_filter=route, limit=limit)


@router.get("/transit/routes/{route_id}/shapes/{shape_id}")
async def get_transit_route_shape(
    route_id: str,
    shape_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Return a stored GTFS shape only when a trip on this route references it."""
    feed = await get_active_transit_feed(db)
    route_result = await db.execute(select(TransitFeedTrip.gtfs_trip_id).where(
        TransitFeedTrip.feed_id == feed.id,
        TransitFeedTrip.gtfs_route_id == route_id,
        TransitFeedTrip.shape_id == shape_id,
    ).limit(1))
    if route_result.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Route shape not found")

    points = (await db.execute(
        select(
            TransitFeedShapePoint.point_sequence,
            TransitFeedShapePoint.latitude,
            TransitFeedShapePoint.longitude,
        ).where(
            TransitFeedShapePoint.feed_id == feed.id,
            TransitFeedShapePoint.shape_id == shape_id,
        ).order_by(TransitFeedShapePoint.point_sequence)
    )).all()
    if not points:
        raise HTTPException(status_code=404, detail="Shape geometry is unavailable")
    return {
        "route_id": route_id,
        "shape_id": shape_id,
        "points": [{"sequence": point.point_sequence, "latitude": point.latitude,
                    "longitude": point.longitude} for point in points],
        "feed": transit_feed_summary(feed),
    }


# ─── Stops ────────────────────────────────────────────────────

@router.get("/stops", response_model=PaginatedResponse)
async def list_stops(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List active stops."""
    query = select(Stop).where(Stop.is_active == True)
    count_query = select(func.count(Stop.id)).where(Stop.is_active == True)

    if search:
        search_filter = f"%{search}%"
        query = query.where(Stop.name.ilike(search_filter))
        count_query = count_query.where(Stop.name.ilike(search_filter))

    total_result = await db.execute(count_query)
    total = total_result.scalar()

    offset = (page - 1) * page_size
    result = await db.execute(query.offset(offset).limit(page_size).order_by(Stop.name))
    stops = result.scalars().all()

    return PaginatedResponse(
        items=[StopResponse.model_validate(s) for s in stops],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=(total + page_size - 1) // page_size if total > 0 else 0,
    )


@router.get("/stops/{stop_id}", response_model=StopResponse)
async def get_stop(stop_id: str, db: AsyncSession = Depends(get_db)):
    """Get a single stop."""
    stop = await db.get(Stop, stop_id)
    if not stop or not stop.is_active:
        raise HTTPException(status_code=404, detail="Stop not found")
    return StopResponse.model_validate(stop)


# ─── Occupancy ────────────────────────────────────────────────

@router.get("/occupancy", response_model=list[OccupancyPublicResponse])
async def list_occupancy(
    db: AsyncSession = Depends(get_db),
):
    """Get current occupancy for all active buses."""
    result = await db.execute(
        select(OccupancySnapshot, Bus)
        .join(Bus, OccupancySnapshot.bus_id == Bus.id)
        .where(Bus.is_active == True, OccupancySnapshot.is_simulated == False)
    )
    rows = result.all()

    response = []
    for snapshot, bus in rows:
        freshness = calculate_freshness(snapshot.last_event_at)
        response.append(OccupancyPublicResponse(
            bus_id=bus.id,
            bus_registration=bus.registration_number,
            bus_display_name=bus.display_name or bus.fleet_number or bus.registration_number,
            current_occupancy=snapshot.current_occupancy,
            capacity=snapshot.capacity,
            occupancy_percentage=snapshot.occupancy_percentage,
            crowd_level=snapshot.crowd_level,
            data_quality=freshness,
            last_event_at=snapshot.last_event_at,
            is_simulated=snapshot.is_simulated,
            updated_at=snapshot.updated_at,
        ))

    return response


@router.get("/occupancy/{bus_id}", response_model=OccupancyPublicResponse)
async def get_bus_occupancy(bus_id: str, db: AsyncSession = Depends(get_db)):
    """Get occupancy for a specific bus."""
    result = await db.execute(
        select(OccupancySnapshot, Bus)
        .join(Bus, OccupancySnapshot.bus_id == Bus.id)
        .where(Bus.id == bus_id, Bus.is_active == True, OccupancySnapshot.is_simulated == False)
    )
    row = result.one_or_none()

    if not row:
        # Check if bus exists but has no data
        bus = await db.get(Bus, bus_id)
        if not bus or not bus.is_active:
            raise HTTPException(status_code=404, detail="Bus not found")
        return OccupancyPublicResponse(
            bus_id=bus.id,
            bus_registration=bus.registration_number,
            bus_display_name=bus.display_name or bus.fleet_number or bus.registration_number,
            current_occupancy=0,
            capacity=bus.capacity,
            occupancy_percentage=0.0,
            crowd_level="LOW",
            data_quality="UNAVAILABLE",
            last_event_at=None,
            is_simulated=False,
            updated_at=bus.updated_at,
        )

    snapshot, bus = row
    freshness = calculate_freshness(snapshot.last_event_at)

    return OccupancyPublicResponse(
        bus_id=bus.id,
        bus_registration=bus.registration_number,
        bus_display_name=bus.display_name or bus.fleet_number or bus.registration_number,
        current_occupancy=snapshot.current_occupancy,
        capacity=snapshot.capacity,
        occupancy_percentage=snapshot.occupancy_percentage,
        crowd_level=snapshot.crowd_level,
        data_quality=freshness,
        last_event_at=snapshot.last_event_at,
        is_simulated=snapshot.is_simulated,
        updated_at=snapshot.updated_at,
    )


@router.get("/occupancy/{bus_id}/history")
async def get_bus_occupancy_history(
    bus_id: str,
    limit: int = Query(100, ge=1, le=1000),
    db: AsyncSession = Depends(get_db),
):
    """Return recent changed absolute readings for one active bus."""
    bus = await db.get(Bus, bus_id)
    if not bus or not bus.is_active:
        raise HTTPException(status_code=404, detail="Bus not found")
    result = await db.execute(
        select(OccupancyReading)
        .where(OccupancyReading.bus_id == bus_id)
        .order_by(OccupancyReading.recorded_at.desc())
        .limit(limit)
    )
    return [
        {"bus_id": row.bus_id, "passenger_count": row.passenger_count,
         "recorded_at": row.recorded_at, "source": row.source}
        for row in result.scalars().all()
    ]
