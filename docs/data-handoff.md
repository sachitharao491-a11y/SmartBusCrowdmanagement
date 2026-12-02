# Genuine Data Handoff Checklist

No fabricated buses, routes, passenger counts, or sensor readings are inserted into the operational database. The community-sourced GTFS feed has been structurally validated and imported locally with source and accuracy notes. Its route network, representative scheduled patterns, and feed geometry are available locally. The public route planner and smart boarding tools use this network and stop coordinates; crowd ranking in those tools is illustrative only and uses the synthetic sample described below. Live fleet positions and historical crowd predictions still require their own verified sources.

## BMTC network explorer (required)

Provide an official or otherwise verified BMTC dataset. A single GTFS Schedule ZIP is preferred when it includes `agency.txt`, `routes.txt`, `trips.txt`, `stops.txt`, `stop_times.txt`, `calendar.txt` or `calendar_dates.txt`, and `shapes.txt` where route geometry is available. CSV, JSON, or GeoJSON can also be provided if they include equivalent fields:

- Route identifier, public route number/name, and direction.
- Stop identifier, stop name, and coordinates (latitude/longitude).
- Ordered route-to-stop relationship (stop sequence).
- Route geometry as GeoJSON or GTFS shapes, if official/verified geometry is available.
- Timetable service days and scheduled arrival/departure times, if timetable features are required.
- Dataset source, publisher, retrieval date/version, coverage, license/terms, and any known limitations.

Coordinates must be WGS84 latitude/longitude. Route IDs and stop IDs must be stable within the feed. Route shape is optional; the app must not infer or draw a road path from stop coordinates. A GTFS feed provides scheduled service information, not live bus positions.

The original manually managed route tables remain simple. Separate GTFS tables now preserve feed provenance, duplicate short names, direction/trip variants, stop sequences, calendars, timetables, and route shape points. The public Routes pages read from the active imported GTFS feed and display its community-source and accuracy caveats. The admin CRUD screens remain for individually entered operational routes; a bulk upload/import UI is not implemented. Use the documented backend CLI importer for feed files.

## Live bus locations and arrivals (optional, required for live tracking)

Provide an authorized location API/feed or an actual hardware location source, along with its documentation, credentials/configuration through a secure channel, update frequency, bus identifier mapping, timestamps/time zone, and licensing/usage terms. GTFS Realtime vehicle positions/trip updates may be used if BMTC or an authorized provider supplies access. Do not send credentials in uploaded data files or public frontend configuration.

Without this source, the app cannot show live locations or real-time/estimated arrivals. A static timetable alone is not evidence of a bus's current position.

## Passenger occupancy (required for actual crowd information)

Provide actual fleet records through the authenticated bus management flow (registration number and seating/standing capacity) and the real sensor setup details:

- Readable sensor identifier and sensor type.
- Gateway/connection identifier and the bus it is physically assigned to.
- Hardware model/firmware and the actual serial/API protocol, including entry/exit or absolute-count semantics.
- Connection settings required by the backend bridge, provided securely.

Live occupancy requires a working hardware feed and a verified bus-to-sensor assignment. Without it, occupancy stays unavailable; no counts are generated to fill the UI.

## Historical analytics and predictions (optional)

For predictions, provide genuine historical records with at least a timestamp (including timezone), stable bus ID, count or entry/exit quantity, event type, and source/device provenance. Include capacity or a reliable bus reference so occupancy can be checked. The needed history length and coverage will be assessed after the files are reviewed. No minimum will be invented in advance, and predictions remain unavailable until the data is sufficient and validated.

## Validation and integration sequence

1. Review source, licensing/terms, coverage, version, and file structure before importing.
2. Validate required fields, stable IDs, coordinate ranges, route/stop references, stop order uniqueness, timetable references, and geometry validity.
3. Preview counts and validation errors for administrator review. Invalid or ambiguous records must not become operational.
4. Import transactionally with source/version provenance. Do not silently delete existing records; plan an explicit update/deactivation policy after comparing IDs and coverage.
5. Confirm the integrated coverage and limitations, then enable the relevant public features. Keep honest unavailable states for any missing layer.

## Source investigation (reviewed 29 November 2026)

- The [OpenCity BMTC organization dataset listing](https://data.opencity.in/dataset?organization=bengaluru-metropolitan-transport-corporation) lists BMTC-attributed bus stops/routes datasets in CSV and KML. The page was not accessible to the browser tool during this review (403), so actual files, freshness, coverage, and terms were not verified or downloaded.
- A [TUMI Datahub Bengaluru GTFS listing](https://hub.tumidata.org/dataset/gtfs-bengaluru) identifies a BMTC GTFS feed last updated 4 June 2024, and warns that data may contain errors/become outdated and that license information may be stale. Treat it as a candidate for review, not as current operational truth.
- A [July 2025 MBRDI/WRI/Villgro announcement](https://www.mbrdi.co.in/assets/docs/Open%20Data%20Fuels%20Bengaluru%E2%80%99s%20First-Ever%20End-to-End%20Public%20Transport%20App%20Solutions.pdf) reports that partner applications used open GTFS data from BMTC and points to the [DULT Transit Data Hub](https://tdh.dult-karnataka.com). This confirms that a GTFS source was available to those partners, but does not establish public download access, current feed coverage, or this project's access rights.
- No official BMTC live feed endpoint or credentials were verified for this project. Real-time location access remains an external dependency.

## Uploaded feed audit

### Timetable and live-arrivals package

The uploaded `crowd-monitoring-project.zip` (not included in this repository; SHA-256 `79ca49fac4a7ad33c17be7351300808c60688df657610973308d7cfd4bbb59fe`) contains a nested `bmtc-schedule.zip` (SHA-256 `dbd654f2307d3cb3c246a6115a936bae11086fb6466b0f280051e170027f279c`) plus a local demo server, webpage, and captured recording. The nested GTFS identifies Vonter as publisher, BMTC as operator/authority, ODbL as the upstream dataset license, version `20261109`, and feed dates 9 November 2026–9 November 2027. It has 5,359 routes, 10,165 stops, 76,675 trips, 2,273,542 stop-time rows, 1,626,526 shape points, and 62 calendar rows; `calendar_dates.txt` is absent. The feed has the same known Vonter timetable accuracy caveat described above.

The active local database already contains an earlier import of this same feed version: all 5,063 existing route IDs, 10,128 stop IDs, and 69,642 trip IDs are present in the uploaded nested feed. The package adds some records, but the drive had no free space when it was reviewed, so a second 374 MB uncompressed feed was not duplicated in SQLite. The arrivals feature uses the active imported schedule, which already covers its existing routes, stops, trips, and timing records.

The uploaded package points to Reclaim.city's public Bengaluru GTFS-Realtime API: <https://api.reclaim.city/docs/> and `https://maps.reclaim.city/bengaluru/rt/trip_updates.json`. The API documentation describes JSON and Protocol Buffers trip-update feeds; no API key is required. A read-only check on 1 December 2026 returned 1,666 updates, with 1,293 of 1,308 unique trip IDs matching the active schedule. The FastAPI service now uses the JSON endpoint, caches responses for 30 seconds, and accepts predictions only when both feed and update timestamps are no more than five minutes old. The public arrivals and admin Timetable & arrivals pages display scheduled GTFS times when the live feed is stale, unavailable, or has no prediction for the selected stop. The captured `station-recording.js` is a point-in-time demo, not a live source, and is not used by the application.

The Reclaim.city feed is a third-party data service based on BMTC tracking, not an official BMTC API operated by this project. Live availability depends on that upstream service and the backend's internet connection. Timetable attribution remains to Vonter under ODbL; preserve its attribution and accuracy caveats.

The supplied [`mdb-2595-202611100148.zip`](../data/incoming/mdb-2595-202611100148.zip) is retained unchanged under `data/incoming/` and was imported into the local SQLite database. Its SHA-256 is `812c7d472ff116024ca1e0a7ff6e28662f762ca09265da8d5c7e9f6241cf8a45`. The feed identifies Vonter as publisher/producer, BMTC as operator/authority, and a service date range of 2026-11-09 through 2027-11-09. The matching [Vonter repository](https://github.com/Vonter/bmtc-gtfs) describes the feed as unofficial, says it is sourced from the Namma BMTC 2.0 app, licenses the dataset under ODbL, and warns that timetable/stop timings can be inaccurate; missing arrival times may be interpolated and departures copied from arrivals. Keep that attribution and caveat with any use. Do not present its schedules as official or real-time.

Archive inspection found 5,063 route records, 10,128 stops, 69,642 trips, 2,238,693 stop-time rows, 4,237,296 shape points, and 61 service-calendar rows. All route IDs were unique, the inspected trips and stop times referenced existing routes/stops, and stop coordinates were within valid latitude/longitude ranges. The feed has 62 route short-name values that appear more than once (63 extra rows beyond unique short names) and 3,579 route IDs with multiple directions, so the existing one-route-number/one-stop-sequence schema cannot represent this feed without losing variants. `calendar_dates.txt` is absent. The ZIP contains no license file, although the upstream repository currently states ODbL; retain the feed attribution and license notice.

The reusable read-only checker is `python validate_gtfs.py <feed.zip>` from `backend/`. It passed against this archive (required tables, references, and coordinate structure). This is structural validation only; it cannot verify route accuracy, timetable accuracy, license rights, or official BMTC status.

The append-only importer is `python import_gtfs.py <feed.zip> --source-name ... --source-url ... --license-name ... --data-quality-note ...`; add `--activate` to select the imported feed for the GTFS public API. It validates first, uses the file SHA-256 as an idempotency key, stores provenance and the ODbL attribution, and imports routes, stops, trips, service calendars, stop times, and shape points in one transaction. It does not import legacy fare tables or translations. It never deletes previous feed versions or changes manually managed route/bus assignments.

This uploaded feed has now been imported and activated in the local `backend/data/smart_bus.db`. Counts: 5,063 routes, 10,128 stops, 69,642 trips, 61 calendars, 2,238,693 stop-time rows, 4,237,296 shape points, and 2 attribution rows. It has no `calendar_dates.txt`, so calendar exceptions/holidays are unavailable. The public route list and detail APIs read from this feed and display the community-source notice. Route detail can draw feed shape coordinates as a schematic without a street basemap. Route stop patterns show one representative trip for each direction/headsign/shape group; all underlying trips and stop times remain stored.

The configured PostgreSQL database reported a disk-space error during a transactional feed import. A subsequent read-only catalog check through the current backend connection did not list GTFS tables, so the reported migration operation is not verifiable from this connection and no remote feed rows are confirmed. Do not retry until the database target is confirmed and sufficient storage is available. The current local database contains the imported transit feed, one registered bus and one administrator, but no gateway, sensor, bus-route assignment, or occupancy history. The supplied import occupies about 1.2 GB in SQLite; account for storage and ODbL obligations before loading it into a remote database.

The feed is useful as a community-sourced network snapshot, but it is not an official BMTC feed and its timetable accuracy is explicitly limited. The public Routes, route planner, and smart boarding pages use it with provenance and accuracy caveats. Timetable arrivals may be supplemented by the separate Reclaim.city trip-update feed described above; these are not official BMTC guarantees. No synthetic data is written into operational records.

### Synthetic crowd demonstration sample

`frontend/src/data/manyata_synthetic_bmtc_crowd_dataset.csv` contains simulated route/stop occupancy values for interface demonstrations. The route planner and smart boarding tools may use matching labels to show an illustrative sample crowd estimate. This CSV is not a verified source, does not represent current passengers, and must not be used for operational decisions or predictions. Keep the synthetic label visible wherever its values are displayed.
