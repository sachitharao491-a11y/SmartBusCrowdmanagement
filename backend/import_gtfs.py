"""Import a validated GTFS Schedule ZIP into the separate transit-feed tables."""

import argparse
import asyncio
import csv
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

from sqlalchemy import insert, select, update

import app.models.models as models  # Register every table on Base.metadata.
from app.db.base import Base
from app.db.session import async_session_factory, engine
from validate_gtfs import main as validate_gtfs


BATCH_SIZE = 20000
GTFS_MODELS = (
    models.TransitFeedImport,
    models.TransitFeedAttribution,
    models.TransitFeedRoute,
    models.TransitFeedStop,
    models.TransitFeedTrip,
    models.TransitFeedCalendar,
    models.TransitFeedCalendarDate,
    models.TransitFeedStopTime,
    models.TransitFeedShapePoint,
)


def csv_rows(archive, name, transform):
    """Yield mapped GTFS rows while the archive member remains open."""
    try:
        member = archive.getinfo(name)
    except KeyError:
        return
    with archive.open(member) as raw:
        with io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as text:
            reader = csv.DictReader(text)
            for row in reader:
                yield transform(row)


def optional_int(value):
    return int(value) if value not in (None, "") else None


def optional_float(value):
    return float(value) if value not in (None, "") else None


def boolean_field(value):
    return str(value).strip() == "1"


async def insert_in_batches(session, model, rows):
    inserted = 0
    batch = []
    for row in rows:
        batch.append(row)
        if len(batch) >= BATCH_SIZE:
            await session.execute(insert(model), batch)
            inserted += len(batch)
            batch.clear()
            if inserted % 100_000 < BATCH_SIZE:
                print(f"Imported {inserted:,} {model.__tablename__} rows...", file=sys.stderr, flush=True)
    if batch:
        await session.execute(insert(model), batch)
        inserted += len(batch)
    print(f"Imported {inserted:,} {model.__tablename__} rows", file=sys.stderr, flush=True)
    return inserted


async def import_feed(args):
    path = args.gtfs_zip.resolve()
    if not path.is_file():
        raise ValueError(f"GTFS ZIP not found: {path}")
    if validate_gtfs(path) != 0:
        raise ValueError("GTFS structural validation failed; nothing was imported")

    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    sha256 = digest.hexdigest()
    feed_id = f"gtfs-{sha256[:32]}"

    with zipfile.ZipFile(path) as archive:
        def read_small(name):
            try:
                member = archive.getinfo(name)
            except KeyError:
                return []
            with archive.open(member) as raw:
                return list(csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig", newline="")))

        agencies = read_small("agency.txt")
        feed_infos = read_small("feed_info.txt")
        attributions = read_small("attributions.txt")
        feed_info = feed_infos[0] if feed_infos else {}
        agency = agencies[0] if agencies else {}

        async with engine.begin() as connection:
            await connection.run_sync(
                lambda sync_connection: Base.metadata.create_all(
                    sync_connection,
                    tables=[model.__table__ for model in GTFS_MODELS],
                )
            )

        counts = {}
        async with async_session_factory() as session:
            async with session.begin():
                existing = await session.execute(
                    select(models.TransitFeedImport.id).where(models.TransitFeedImport.sha256 == sha256)
                )
                if existing.scalar_one_or_none():
                    raise ValueError("This exact feed file has already been imported")

                if args.activate:
                    await session.execute(
                        update(models.TransitFeedImport).values(is_active=False)
                    )

                session.add(models.TransitFeedImport(
                    id=feed_id,
                    file_name=path.name,
                    sha256=sha256,
                    publisher_name=feed_info.get("feed_publisher_name"),
                    publisher_url=feed_info.get("feed_publisher_url"),
                    source_name=args.source_name,
                    source_url=args.source_url,
                    license_name=args.license_name,
                    feed_version=feed_info.get("feed_version"),
                    feed_start_date=feed_info.get("feed_start_date"),
                    feed_end_date=feed_info.get("feed_end_date"),
                    agency_timezone=agency.get("agency_timezone"),
                    is_active=args.activate,
                    data_quality_note=args.data_quality_note,
                ))
                await session.flush()

                counts["attributions"] = await insert_in_batches(
                    session, models.TransitFeedAttribution,
                    ({
                        "feed_id": feed_id,
                        "attribution_id": r.get("attribution_id") or r.get("organization_name") or "unknown",
                        "organization_name": r.get("organization_name"),
                        "is_producer": optional_int(r.get("is_producer")),
                        "is_operator": optional_int(r.get("is_operator")),
                        "is_authority": optional_int(r.get("is_authority")),
                        "attribution_url": r.get("attribution_url"),
                    } for r in attributions),
                )
                counts["routes"] = await insert_in_batches(
                    session, models.TransitFeedRoute,
                    ({
                        "feed_id": feed_id,
                        "gtfs_route_id": r["route_id"],
                        "agency_id": r.get("agency_id"),
                        "route_short_name": r.get("route_short_name"),
                        "route_long_name": r.get("route_long_name"),
                        "route_desc": r.get("route_desc"),
                        "route_type": int(r["route_type"]),
                        "route_url": r.get("route_url"),
                    } for r in csv_rows(archive, "routes.txt", lambda r: r)),
                )
                counts["stops"] = await insert_in_batches(
                    session, models.TransitFeedStop,
                    ({
                        "feed_id": feed_id,
                        "gtfs_stop_id": r["stop_id"],
                        "stop_code": r.get("stop_code"),
                        "stop_name": r["stop_name"],
                        "stop_desc": r.get("stop_desc"),
                        "latitude": float(r["stop_lat"]),
                        "longitude": float(r["stop_lon"]),
                        "zone_id": r.get("zone_id"),
                        "stop_url": r.get("stop_url"),
                        "location_type": optional_int(r.get("location_type")),
                        "parent_station": r.get("parent_station"),
                        "platform_code": r.get("platform_code"),
                        "wheelchair_boarding": optional_int(r.get("wheelchair_boarding")),
                    } for r in csv_rows(archive, "stops.txt", lambda r: r)),
                )
                counts["calendars"] = await insert_in_batches(
                    session, models.TransitFeedCalendar,
                    ({
                        "feed_id": feed_id,
                        "service_id": r["service_id"],
                        "monday": boolean_field(r["monday"]),
                        "tuesday": boolean_field(r["tuesday"]),
                        "wednesday": boolean_field(r["wednesday"]),
                        "thursday": boolean_field(r["thursday"]),
                        "friday": boolean_field(r["friday"]),
                        "saturday": boolean_field(r["saturday"]),
                        "sunday": boolean_field(r["sunday"]),
                        "start_date": r["start_date"],
                        "end_date": r["end_date"],
                    } for r in csv_rows(archive, "calendar.txt", lambda r: r)),
                )
                counts["calendar_dates"] = await insert_in_batches(
                    session, models.TransitFeedCalendarDate,
                    ({
                        "feed_id": feed_id,
                        "service_id": r["service_id"],
                        "service_date": r["date"],
                        "exception_type": int(r["exception_type"]),
                    } for r in csv_rows(archive, "calendar_dates.txt", lambda r: r)),
                )
                counts["trips"] = await insert_in_batches(
                    session, models.TransitFeedTrip,
                    ({
                        "feed_id": feed_id,
                        "gtfs_trip_id": r["trip_id"],
                        "gtfs_route_id": r["route_id"],
                        "service_id": r["service_id"],
                        "trip_headsign": r.get("trip_headsign"),
                        "trip_short_name": r.get("trip_short_name"),
                        "direction_id": optional_int(r.get("direction_id")),
                        "shape_id": r.get("shape_id") or None,
                        "wheelchair_accessible": optional_int(r.get("wheelchair_accessible")),
                        "bikes_allowed": optional_int(r.get("bikes_allowed")),
                    } for r in csv_rows(archive, "trips.txt", lambda r: r)),
                )
                counts["stop_times"] = await insert_in_batches(
                    session, models.TransitFeedStopTime,
                    ({
                        "feed_id": feed_id,
                        "gtfs_trip_id": r["trip_id"],
                        "stop_sequence": int(r["stop_sequence"]),
                        "gtfs_stop_id": r["stop_id"],
                        "arrival_time": r.get("arrival_time") or None,
                        "departure_time": r.get("departure_time") or None,
                        "shape_dist_traveled": optional_float(r.get("shape_dist_traveled")),
                        "timepoint": optional_int(r.get("timepoint")),
                    } for r in csv_rows(archive, "stop_times.txt", lambda r: r)),
                )
                counts["shape_points"] = await insert_in_batches(
                    session, models.TransitFeedShapePoint,
                    ({
                        "feed_id": feed_id,
                        "shape_id": r["shape_id"],
                        "point_sequence": int(r["shape_pt_sequence"]),
                        "latitude": float(r["shape_pt_lat"]),
                        "longitude": float(r["shape_pt_lon"]),
                        "shape_dist_traveled": optional_float(r.get("shape_dist_traveled")),
                    } for r in csv_rows(archive, "shapes.txt", lambda r: r)),
                )

    return {"feed_id": feed_id, "sha256": sha256, "activated": args.activate, "imported": counts}


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gtfs_zip", type=Path)
    parser.add_argument("--source-name", required=True)
    parser.add_argument("--source-url", required=True)
    parser.add_argument("--license-name", required=True)
    parser.add_argument("--data-quality-note", required=True)
    parser.add_argument("--activate", action="store_true", help="mark this feed as the active transit feed")
    return parser.parse_args()


if __name__ == "__main__":
    try:
        print(json.dumps(asyncio.run(import_feed(parse_args())), indent=2))
    except (ValueError, zipfile.BadZipFile) as error:
        raise SystemExit(str(error))
