# Register a Bus and Connect an Arduino Sensor

The frontend and API can run on a server, while the Python serial bridge must run on the computer physically connected to the Arduino. The bridge asks the backend for the saved gateway-to-bus association and COM settings. It never submits a bus ID with passenger data.

## 1. Prepare the database and accounts

- For an existing local SQLite database, run `python migrate_local_db.py` from `backend/` once.
- For PostgreSQL/Supabase, apply the new SQL migrations in timestamp order.
- Create the first administrator with `python create_admin.py` if the database has no admin account.
- No real bus, route, count, or hardware device is automatically seeded.

## 2. Register a bus

Sign in and open **Bus Management → Add Bus**. Enter the unique registration number and actual capacity. Display name, fleet number, and vehicle type are optional. The new bus is stored in the configured database and appears in the active fleet list. A bus starts with no count and no sensor association.

## 3. Associate a sensor

On the selected bus, choose the radio **Connect Sensor** action and enter:

- A unique gateway/Arduino identifier, for example a device label you assign.
- A sensor identifier and sensor type.
- The COM port and baud rate that match the Arduino sketch's `Serial.begin(...)` setting.

Saving creates or updates the Gateway and Sensor records. The state is **assigned offline**, not connected. The device's `serial_port` and `baud_rate` live in the `gateways` table. Disconnecting clears the gateway's `bus_id`, resets its reported state, and preserves occupancy history. Sensor Management can reassign a gateway to another active bus; reassignment resets connection confirmation and readings from the old association are rejected.

## 4. Start the backend, frontend, and local bridge

Start the FastAPI backend from `backend/`:

```powershell
.\venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8000
```

Start the React frontend from `frontend/` in a separate terminal:

```powershell
npm run dev
```

On the computer attached to the Arduino, find its port in Arduino IDE **Tools → Port** or Windows **Device Manager → Ports (COM & LPT)**. Close Arduino Serial Monitor because it and the bridge cannot share the same port.

Copy `backend/hardware/.env.example` to `backend/.env`. Set `ARDUINO_GATEWAY_ID` to the identifier saved in the admin UI, `BUS_API_URL` to the backend URL reachable from the bridge computer, and `DEVICE_API_KEY` to the backend's configured device key. Do not configure a bus ID or port in this file; the bridge retrieves the assigned bus, port, and baud rate from the authenticated backend.

Run the bridge locally:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python -m hardware.serial_receiver
```

When it can open the saved COM port it reports `connected`; the backend records a heartbeat every 20 seconds. If the COM port fails it reports an error and retries with backoff. The UI derives connection state from those backend reports and marks a silent bridge disconnected after the configured heartbeat timeout. Stopping the bridge does not instantly disconnect it; it becomes disconnected when its last heartbeat expires.

## 5. Arduino output and occupancy meaning

Print one newline-terminated absolute current onboard count per line, for example:

```text
{"count":25}
```

or:

```text
25
```

The bridge also accepts the common labeled counter format `Crowd Count: 25`.

Counts must be non-negative integers. This integration treats the value as the number currently onboard. A cumulative count of beam detections is not occupancy and must not be sent to this endpoint. Use the existing ENTRY/EXIT event contract for passenger movement events instead.

## 6. Data path and APIs

1. The bridge calls authenticated `GET /api/v1/device/config/{gateway_identifier}` to retrieve its bus association and serial settings.
2. It reports connection state to `POST /api/v1/device/heartbeat`.
3. It sends readings to authenticated `POST /api/v1/device/occupancy` with `gateway_identifier` and `passenger_count` only.
4. The backend resolves the gateway's currently assigned bus and requires a recent connected heartbeat before accepting a count.
5. Current counts update that bus's `occupancy_snapshots` row. Changed counts are stored in `occupancy_readings` with bus, gateway, timestamp, and source. Duplicate unchanged values refresh freshness without adding duplicate history rows.
6. Current occupancy is served from `GET /api/v1/public/occupancy/{bus_id}`; history from `GET /api/v1/public/occupancy/{bus_id}/history`. The public bus detail shows sensor state and renders no count as `No passenger count data available` until real data arrives.

Values above capacity are retained and shown as over capacity. The system does not generate counts if a sensor is offline or the API fails. The bridge retries; after reconnection, the next serial readings are posted. It does not persist an offline queue.

## Reassign or disconnect

- In **Bus Management**, use the sensor action to change its serial settings or choose **Disconnect Sensor**.
- In **Sensor Management**, edit a gateway and select another active bus to reassign it. Choose **Unassigned** to disconnect it.
- Any association or serial settings change clears its prior connection status. Restart/reconnect the local bridge to confirm the new association.

## Troubleshooting

- **Port busy/access denied:** Close Arduino Serial Monitor and other programs using that COM port.
- **Wrong device or no lines:** Confirm port, baud rate, newline output, and the count format above.
- **Assigned offline:** Start the bridge on the computer connected to the Arduino. The backend/frontend cannot access that computer's USB port remotely.
- **Connection error:** Inspect receiver logs; verify COM port and baud rate, backend URL reachability, API key, and saved gateway association.
- **Count rejected:** Ensure the device identifier matches a configured gateway currently assigned to an active bus and the last heartbeat is recent.
- **Stale/disconnected display:** Check the bridge process and serial input. A newly opened port sends a fresh connection report.

Automated tests use mocked serial/HTTP behavior and an isolated database. No physical Arduino or COM port has been tested as part of this change.
