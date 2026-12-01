"""Live GTFS-Realtime predictions joined with the active static GTFS timetable."""

import asyncio
import math
import time
from datetime import date, datetime, time as day_time, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.models import (
    TransitFeedCalendar,
    TransitFeedCalendarDate,
    TransitFeedImport,
    TransitFeedRoute,
    TransitFeedStop,
    TransitFeedStopTime,
    TransitFeedTrip,
)


REALTIME_URL = "https://maps.reclaim.city/bengaluru/rt/trip_updates.json"
REALTIME_SOURCE = "Reclaim.city BMTC GTFS-Realtime trip updates"
MAX_FEED_AGE_SECONDS = 300
REFRESH_SECONDS = 30
ARRIVAL_WINDOW_HOURS = 6
_feed_cache: Optional[dict] = None
_feed_cache_status = "feed_unavailable"
_feed_cache_expiry = 0.0
_feed_lock = asyncio.Lock()


async def get_realtime_feed() -> tuple[Optional[dict], str]:
    """Fetch one shared, short-lived copy of the public prediction feed."""
    global _feed_cache, _feed_cache_status, _feed_cache_expiry
    if time.monotonic() < _feed_cache_expiry:
        return _feed_cache, _feed_cache_status

    async with _feed_lock:
        if time.monotonic() < _feed_cache_expiry:
            return _feed_cache, _feed_cache_status
        try:
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
                response = await client.get(REALTIME_URL, headers={
                    "Accept": "application/json",
                    "User-Agent": "SmartBusCrowdManagement/0.1",
                })
                response.raise_for_status()
                payload = response.json()
            header = payload.get("header", {}) if isinstance(payload, dict) else {}
            if not isinstance(header, dict) or not isinstance(payload.get("entity"), list):
                raise ValueError("The realtime feed did not contain a GTFS-Realtime JSON message")
            _feed_cache = payload
            _feed_cache_status = "available"
        except (httpx.HTTPError, ValueError, TypeError):
            _feed_cache = None
            _feed_cache_status = "feed_unavailable"
        _feed_cache_expiry = time.monotonic() + REFRESH_SECONDS
        return _feed_cache, _feed_cache_status


def _feed_timezone(feed: TransitFeedImport) -> ZoneInfo:
    try:
        return ZoneInfo(feed.agency_timezone or "Asia/Kolkata")
    except ZoneInfoNotFoundError:
        # Some Windows Python installs lack IANA tzdata; IST has no DST.
        from datetime import timezone
        return timezone(timedelta(hours=5, minutes=30))


def _gtfs_seconds(value: Optional[str]) -> Optional[int]:
    if not value:
        return None
    try:
        hours, minutes, seconds = (int(part) for part in value.split(":"))
        if hours < 0 or not (0 <= minutes < 60 and 0 <= seconds < 60):
            return None
        return hours * 3600 + minutes * 60 + seconds
    except (ValueError, TypeError):
        return None


def _route_key(value: Optional[str]) -> str:
    return "".join(character for character in (value or "").casefold() if character.isalnum())


async def _services_on_date(
    db: AsyncSession, feed_id: str, service_date: date
) -> set[str]:
    date_key = service_date.strftime("%Y%m%d")
    weekday = service_date.strftime("%A").lower()
    calendars = (await db.execute(
        select(TransitFeedCalendar).where(
            TransitFeedCalendar.feed_id == feed_id,
            TransitFeedCalendar.start_date <= date_key,
            TransitFeedCalendar.end_date >= date_key,
        )
    )).scalars().all()
    active = {calendar.service_id for calendar in calendars if getattr(calendar, weekday)}

    exceptions = (await db.execute(
        select(TransitFeedCalendarDate.service_id, TransitFeedCalendarDate.exception_type).where(
            TransitFeedCalendarDate.feed_id == feed_id,
            TransitFeedCalendarDate.service_date == date_key,
        )
    )).all()
    for service_id, exception_type in exceptions:
        if exception_type == 1:
            active.add(service_id)
        elif exception_type == 2:
            active.discard(service_id)
    return active


async def _trip_metadata(
    db: AsyncSession, feed_id: str, trip_ids: set[str]
) -> dict[str, dict]:
    metadata = {}
    trip_list = list(trip_ids)
    for start in range(0, len(trip_list), 500):
        rows = (await db.execute(
            select(
                TransitFeedTrip.gtfs_trip_id,
                TransitFeedTrip.gtfs_route_id,
                TransitFeedTrip.trip_headsign,
                TransitFeedRoute.route_short_name,
                TransitFeedRoute.route_long_name,
            ).join(
                TransitFeedRoute,
                and_(
                    TransitFeedRoute.feed_id == TransitFeedTrip.feed_id,
                    TransitFeedRoute.gtfs_route_id == TransitFeedTrip.gtfs_route_id,
                ),
            ).where(
                TransitFeedTrip.feed_id == feed_id,
                TransitFeedTrip.gtfs_trip_id.in_(trip_list[start:start + 500]),
            )
        )).all()
        for row in rows:
            metadata[row.gtfs_trip_id] = {
                "route_id": row.gtfs_route_id,
                "route_number": row.route_short_name,
                "route_name": row.route_long_name,
                "destination": row.trip_headsign,
            }
    return metadata


async def get_stop_arrivals(
    db: AsyncSession,
    feed: TransitFeedImport,
    stop: TransitFeedStop,
    route_filter: Optional[str] = None,
    limit: int = 30,
) -> dict:
    """Return active scheduled arrivals and fresh realtime predictions at one stop."""
    zone = _feed_timezone(feed)
    now = datetime.now(zone)
    now_utc = datetime.now(timezone.utc)
    service_dates = (now.date() - timedelta(days=1), now.date())
    services_by_date = {
        service_date: await _services_on_date(db, feed.id, service_date)
        for service_date in service_dates
    }
    all_services = set().union(*services_by_date.values())
    schedule_rows = []
    route_options = {}
    if all_services:
        rows = (await db.execute(
            select(
                TransitFeedStopTime.arrival_time,
                TransitFeedStopTime.departure_time,
                TransitFeedTrip.gtfs_trip_id,
                TransitFeedTrip.service_id,
                TransitFeedTrip.trip_headsign,
                TransitFeedRoute.route_short_name,
                TransitFeedRoute.route_long_name,
            ).join(
                TransitFeedTrip,
                and_(
                    TransitFeedTrip.feed_id == TransitFeedStopTime.feed_id,
                    TransitFeedTrip.gtfs_trip_id == TransitFeedStopTime.gtfs_trip_id,
                ),
            ).join(
                TransitFeedRoute,
                and_(
                    TransitFeedRoute.feed_id == TransitFeedTrip.feed_id,
                    TransitFeedRoute.gtfs_route_id == TransitFeedTrip.gtfs_route_id,
                ),
            ).where(
                TransitFeedStopTime.feed_id == feed.id,
                TransitFeedStopTime.gtfs_stop_id == stop.gtfs_stop_id,
                TransitFeedTrip.service_id.in_(all_services),
            )
        )).all()
        window_end = now + timedelta(hours=ARRIVAL_WINDOW_HOURS)
        for row in rows:
            route_number = row.route_short_name
            if route_number:
                route_options[route_number] = row.route_long_name
            if route_filter and _route_key(route_number) != _route_key(route_filter):
                continue
            seconds = _gtfs_seconds(row.arrival_time or row.departure_time)
            if seconds is None:
                continue
            for service_date, active_services in services_by_date.items():
                if row.service_id not in active_services:
                    continue
                scheduled_at = datetime.combine(service_date, day_time.min, tzinfo=zone) + timedelta(seconds=seconds)
                if now <= scheduled_at <= window_end:
                    schedule_rows.append({
                        "route_number": route_number,
                        "route_name": row.route_long_name,
                        "destination": row.trip_headsign,
                        "vehicle_number": None,
                        "stop_id": stop.gtfs_stop_id,
                        "trip_id": row.gtfs_trip_id,
                        "arrival_at": scheduled_at.isoformat(),
                        "minutes_away": max(0, math.ceil((scheduled_at - now).total_seconds() / 60)),
                        "scheduled_time": row.arrival_time or row.departure_time,
                        "source": "scheduled",
                    })

    realtime, fetch_status = await get_realtime_feed()
    feed_time = None
    realtime_status = fetch_status
    live_candidates = []
    if realtime is not None:
        try:
            timestamp = int(realtime["header"]["timestamp"])
            age = now_utc.timestamp() - timestamp
            feed_time = datetime.fromtimestamp(timestamp, timezone.utc).astimezone(zone).isoformat()
            if age < -30 or age > MAX_FEED_AGE_SECONDS:
                realtime_status = "stale_feed"
            else:
                realtime_status = "no_live_prediction"
                for entity in realtime.get("entity", []):
                    update = entity.get("tripUpdate") or {}
                    trip = update.get("trip") or {}
                    if trip.get("scheduleRelationship") in ("CANCELED", "DELETED"):
                        continue
                    updated_at = int(update.get("timestamp") or timestamp)
                    if not 0 <= now_utc.timestamp() - updated_at <= MAX_FEED_AGE_SECONDS:
                        continue
                    trip_id = trip.get("tripId")
                    for stop_update in update.get("stopTimeUpdate", []):
                        if stop_update.get("stopId") != stop.gtfs_stop_id:
                            continue
                        if stop_update.get("scheduleRelationship") in ("SKIPPED", "NO_DATA"):
                            continue
                        time_data = stop_update.get("arrival") or stop_update.get("departure") or {}
                        eta = int(time_data.get("time") or 0)
                        if eta < now_utc.timestamp() or eta > (now_utc + timedelta(hours=ARRIVAL_WINDOW_HOURS)).timestamp():
                            continue
                        live_candidates.append({
                            "trip_id": trip_id,
                            "route_id": trip.get("routeId"),
                            "vehicle_number": (update.get("vehicle") or {}).get("label"),
                            "timestamp": eta,
                        })
                trip_ids = {candidate["trip_id"] for candidate in live_candidates if candidate["trip_id"]}
                metadata = await _trip_metadata(db, feed.id, trip_ids)
                route_ids = {
                    candidate["route_id"] for candidate in live_candidates
                    if candidate["route_id"] and candidate["trip_id"] not in metadata
                }
                route_metadata = {}
                route_list = list(route_ids)
                for start in range(0, len(route_list), 500):
                    route_rows = (await db.execute(
                        select(
                            TransitFeedRoute.gtfs_route_id,
                            TransitFeedRoute.route_short_name,
                            TransitFeedRoute.route_long_name,
                        ).where(
                            TransitFeedRoute.feed_id == feed.id,
                            TransitFeedRoute.gtfs_route_id.in_(route_list[start:start + 500]),
                        )
                    )).all()
                    route_metadata.update({row.gtfs_route_id: {
                        "route_number": row.route_short_name,
                        "route_name": row.route_long_name,
                    } for row in route_rows})

                live_rows = []
                for candidate in live_candidates:
                    route_info = metadata.get(candidate["trip_id"], {})
                    if not route_info:
                        route_info = route_metadata.get(candidate["route_id"], {})
                    route_number = route_info.get("route_number")
                    if not route_number or (route_filter and _route_key(route_number) != _route_key(route_filter)):
                        continue
                    arrival_at = datetime.fromtimestamp(candidate["timestamp"], timezone.utc).astimezone(zone)
                    route_options[route_number] = route_info.get("route_name")
                    live_rows.append({
                        "route_number": route_number,
                        "route_name": route_info.get("route_name"),
                        "destination": route_info.get("destination"),
                        "vehicle_number": candidate["vehicle_number"],
                        "stop_id": stop.gtfs_stop_id,
                        "trip_id": candidate["trip_id"],
                        "arrival_at": arrival_at.isoformat(),
                        "minutes_away": max(0, math.ceil((arrival_at - now).total_seconds() / 60)),
                        "scheduled_time": None,
                        "source": "live_prediction",
                    })
                if live_rows:
                    realtime_status = "live"
                live_trip_ids = {row["trip_id"] for row in live_rows if row["trip_id"]}
                schedule_rows = [row for row in schedule_rows if row["trip_id"] not in live_trip_ids]
                schedule_rows.extend(live_rows)
        except (KeyError, TypeError, ValueError, OverflowError):
            realtime_status = "feed_unavailable"

    schedule_note = "Vonter BMTC community GTFS (ODbL). Timings may be inaccurate and are not official BMTC timetable guarantees."
    final_status = "live" if realtime_status == "live" else "scheduled" if schedule_rows else realtime_status
    return {
        "status": final_status,
        "realtime_status": realtime_status,
        "realtime_source": REALTIME_SOURCE,
        "realtime_url": REALTIME_URL,
        "feed_updated_at": feed_time,
        "checked_at": now.isoformat(),
        "stop": {
            "id": stop.gtfs_stop_id,
            "name": stop.stop_name,
            "latitude": stop.latitude,
            "longitude": stop.longitude,
        },
        "routes": [
            {"route_number": number, "route_name": name}
            for number, name in sorted(route_options.items(), key=lambda item: item[0].casefold())
        ],
        "arrivals": sorted(schedule_rows, key=lambda row: row["arrival_at"])[:limit],
        "schedule_note": schedule_note,
        "schedule_feed": {
            "publisher_name": feed.publisher_name,
            "publisher_url": feed.publisher_url,
            "source_name": feed.source_name,
            "source_url": feed.source_url,
            "feed_version": feed.feed_version,
            "license_name": feed.license_name,
        },
    }
