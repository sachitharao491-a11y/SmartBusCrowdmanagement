"""
Integration tests for the API endpoints.
Tests against an in-memory SQLite database.
"""

import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.db.session import init_db, engine
from app.db.base import Base
from app.core.config import settings


@pytest_asyncio.fixture(autouse=True)
async def setup_database():
    """Create fresh tables for each test."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)


@pytest_asyncio.fixture
async def client():
    """Async HTTP test client."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def admin_token(client: AsyncClient):
    """Create a test admin and return a token."""
    from app.db.session import async_session_factory
    from app.models.models import AdminUser, new_uuid
    from app.core.security import hash_password

    async with async_session_factory() as db:
        admin = AdminUser(
            id=new_uuid(),
            email="test@admin.com",
            hashed_password=hash_password("TestPass123!"),
            display_name="Test Admin",
            role="admin",
        )
        db.add(admin)
        await db.commit()

    response = await client.post("/api/v1/auth/login", json={
        "email": "test@admin.com",
        "password": "TestPass123!",
    })
    assert response.status_code == 200
    return response.json()["access_token"]


@pytest.mark.asyncio
async def test_health(client: AsyncClient):
    response = await client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"


@pytest.mark.asyncio
async def test_public_buses_empty(client: AsyncClient):
    response = await client.get("/api/v1/public/buses")
    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 0
    assert data["items"] == []


@pytest.mark.asyncio
async def test_admin_create_bus(client: AsyncClient, admin_token: str):
    response = await client.post(
        "/api/v1/admin/buses",
        json={
            "registration_number": "TEST-001",
            "capacity": 50,
            "display_name": "Test Bus",
        },
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert response.status_code == 201
    data = response.json()
    assert data["registration_number"] == "TEST-001"
    assert data["capacity"] == 50

    duplicate = await client.post(
        "/api/v1/admin/buses",
        json={"registration_number": " test-001 ", "capacity": 45},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert duplicate.status_code == 409


@pytest.mark.asyncio
async def test_admin_requires_auth(client: AsyncClient):
    response = await client.get("/api/v1/admin/buses")
    assert response.status_code == 403 or response.status_code == 401


@pytest.mark.asyncio
async def test_disabled_admin_token_is_revoked(client: AsyncClient):
    """An issued token must stop working after its account is disabled."""
    from app.db.session import async_session_factory
    from app.models.models import AdminUser, new_uuid
    from app.core.security import hash_password

    admin_id = new_uuid()
    async with async_session_factory() as db:
        db.add(AdminUser(
            id=admin_id,
            email="disabled@admin.com",
            hashed_password=hash_password("TestPass123!"),
            display_name="Disabled Admin",
            role="admin",
        ))
        await db.commit()

    login = await client.post("/api/v1/auth/login", json={
        "email": "disabled@admin.com",
        "password": "TestPass123!",
    })
    token = login.json()["access_token"]
    async with async_session_factory() as db:
        admin = await db.get(AdminUser, admin_id)
        admin.is_enabled = False
        await db.commit()

    response = await client.get("/api/v1/admin/buses", headers={
        "Authorization": f"Bearer {token}",
    })
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_device_event_requires_api_key(client: AsyncClient):
    response = await client.post("/api/v1/device/events", json={
        "event_id": "test-1",
        "bus_id": "bus-1",
        "event_type": "ENTRY",
        "quantity": 1,
        "event_timestamp": "2024-01-01T00:00:00Z",
    })
    assert response.status_code == 422 or response.status_code == 401


@pytest.mark.asyncio
async def test_device_event_invalid_key(client: AsyncClient):
    response = await client.post(
        "/api/v1/device/events",
        json={
            "event_id": "test-1",
            "bus_id": "bus-1",
            "event_type": "ENTRY",
            "quantity": 1,
            "event_timestamp": "2024-01-01T00:00:00Z",
        },
        headers={"X-API-Key": "wrong-key"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_full_occupancy_flow(client: AsyncClient, admin_token: str):
    """End-to-end: create bus, send ENTRY event, check occupancy."""
    # Create bus
    bus_resp = await client.post(
        "/api/v1/admin/buses",
        json={"registration_number": "FLOW-001", "capacity": 40, "display_name": "Flow Test"},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert bus_resp.status_code == 201
    bus_id = bus_resp.json()["id"]
    connection = await client.post(f"/api/v1/admin/buses/{bus_id}/connect-sensor", json={
        "gateway_identifier": "flow-gateway", "sensor_identifier": "flow-sensor",
        "serial_port": "COM3", "baud_rate": 9600,
    }, headers={"Authorization": f"Bearer {admin_token}"})
    assert connection.status_code == 200
    await client.post("/api/v1/device/heartbeat", json={
        "gateway_identifier": "flow-gateway", "status": "connected",
    }, headers={"X-API-Key": settings.DEVICE_API_KEY})

    # Send ENTRY event
    event_resp = await client.post(
        "/api/v1/device/events",
        json={
            "event_id": "flow-event-001",
            "bus_id": bus_id,
            "gateway_id": "flow-gateway",
            "sensor_id": "flow-sensor",
            "event_type": "ENTRY",
            "quantity": 5,
            "event_timestamp": "2024-06-01T12:00:00Z",
            "is_simulated": False,
        },
        headers={"X-API-Key": settings.DEVICE_API_KEY},
    )
    assert event_resp.status_code == 201
    event_data = event_resp.json()
    assert event_data["status"] == "accepted"
    assert event_data["snapshot"]["current_occupancy"] == 5

    # Send EXIT event
    exit_resp = await client.post(
        "/api/v1/device/events",
        json={
            "event_id": "flow-event-002",
            "bus_id": bus_id,
            "gateway_id": "flow-gateway",
            "sensor_id": "flow-sensor",
            "event_type": "EXIT",
            "quantity": 2,
            "event_timestamp": "2024-06-01T12:01:00Z",
            "is_simulated": False,
        },
        headers={"X-API-Key": settings.DEVICE_API_KEY},
    )
    assert exit_resp.status_code == 201
    assert exit_resp.json()["snapshot"]["current_occupancy"] == 3

    # Check public occupancy
    occ_resp = await client.get(f"/api/v1/public/occupancy/{bus_id}")
    assert occ_resp.status_code == 200
    occ = occ_resp.json()
    assert occ["current_occupancy"] == 3
    assert occ["capacity"] == 40

    # Test idempotency: resend same event
    dup_resp = await client.post(
        "/api/v1/device/events",
        json={
            "event_id": "flow-event-001",
            "bus_id": bus_id,
            "gateway_id": "flow-gateway",
            "sensor_id": "flow-sensor",
            "event_type": "ENTRY",
            "quantity": 5,
            "event_timestamp": "2024-06-01T12:00:00Z",
            "is_simulated": False,
        },
        headers={"X-API-Key": settings.DEVICE_API_KEY},
    )
    assert dup_resp.status_code == 201
    # Occupancy should not have changed
    assert dup_resp.json()["snapshot"]["current_occupancy"] == 3


@pytest.mark.asyncio
async def test_absolute_occupancy_is_bus_scoped_and_deduplicates_history(client, admin_token):
    headers = {"Authorization": f"Bearer {admin_token}"}
    bus_ids = []
    gateway_ids = []
    for suffix in ("A", "B"):
        response = await client.post("/api/v1/admin/buses", json={
            "registration_number": f"SERIAL-{suffix}", "capacity": 40,
        }, headers=headers)
        bus_id = response.json()["id"]
        bus_ids.append(bus_id)
        gateway_id = f"gateway-{suffix}"
        gateway_ids.append(gateway_id)
        connected = await client.post(f"/api/v1/admin/buses/{bus_id}/connect-sensor", json={
            "gateway_identifier": gateway_id,
            "sensor_identifier": f"sensor-{suffix}",
            "serial_port": f"COM{suffix == 'B' and 4 or 3}",
            "baud_rate": 9600,
        }, headers=headers)
        assert connected.status_code == 200
        assert connected.json()["gateway"]["connection_state"] == "assigned_offline"

    device_headers = {"X-API-Key": settings.DEVICE_API_KEY}
    for gateway_id, count in zip(gateway_ids, (12, 4)):
        heartbeat = await client.post("/api/v1/device/heartbeat", json={
            "gateway_identifier": gateway_id, "status": "connected",
        }, headers=device_headers)
        assert heartbeat.status_code == 200
        response = await client.post("/api/v1/device/occupancy", json={
            "gateway_identifier": gateway_id, "passenger_count": count,
        }, headers=device_headers)
        assert response.status_code == 200
        assert response.json()["current_occupancy"] == count

    await client.post("/api/v1/device/occupancy", json={
        "gateway_identifier": gateway_ids[0], "passenger_count": 12,
    }, headers=device_headers)
    assert (await client.get(f"/api/v1/public/occupancy/{bus_ids[0]}")).json()["current_occupancy"] == 12
    assert (await client.get(f"/api/v1/public/occupancy/{bus_ids[1]}")).json()["current_occupancy"] == 4
    history = await client.get(f"/api/v1/public/occupancy/{bus_ids[0]}/history")
    assert [row["passenger_count"] for row in history.json()] == [12]
    assert history.json()[0]["bus_id"] == bus_ids[0]


@pytest.mark.asyncio
async def test_absolute_occupancy_rejects_unknown_bus_and_negative_count(client):
    headers = {"X-API-Key": settings.DEVICE_API_KEY}
    missing = await client.post("/api/v1/device/occupancy", json={
        "gateway_identifier": "missing-gateway", "passenger_count": 2,
    }, headers=headers)
    negative = await client.post("/api/v1/device/occupancy", json={
        "gateway_identifier": "missing-gateway", "passenger_count": -1,
    }, headers=headers)
    bus_id_override = await client.post("/api/v1/device/occupancy", json={
        "gateway_identifier": "missing-gateway", "bus_id": "some-other-bus", "passenger_count": 2,
    }, headers=headers)
    assert missing.status_code == 404
    assert negative.status_code == 422
    assert bus_id_override.status_code == 422


@pytest.mark.asyncio
async def test_sensor_association_disconnect_and_reassignment_reject_old_data(client, admin_token):
    auth = {"Authorization": f"Bearer {admin_token}"}
    device = {"X-API-Key": settings.DEVICE_API_KEY}
    buses = []
    for reg in ("ASSOC-1", "ASSOC-2"):
        response = await client.post("/api/v1/admin/buses", json={"registration_number": reg, "capacity": 30}, headers=auth)
        buses.append(response.json()["id"])

    path = f"/api/v1/admin/buses/{buses[0]}/connect-sensor"
    result = await client.post(path, json={
        "gateway_identifier": "reassignable-device", "sensor_identifier": "reassignable-sensor",
        "serial_port": "COM9", "baud_rate": 115200,
    }, headers=auth)
    assert result.status_code == 200
    gateway_id = result.json()["gateway"]["id"]
    config = await client.get("/api/v1/device/config/reassignable-device", headers=device)
    assert config.status_code == 200
    assert config.json()["bus_id"] == buses[0]

    await client.post("/api/v1/device/heartbeat", json={"gateway_identifier": "reassignable-device", "status": "connected"}, headers=device)
    reassigned = await client.put(f"/api/v1/admin/gateways/{gateway_id}", json={"bus_id": buses[1]}, headers=auth)
    assert reassigned.status_code == 200
    assert reassigned.json()["connection_state"] == "assigned_offline"
    stale_count = await client.post("/api/v1/device/occupancy", json={
        "gateway_identifier": "reassignable-device", "passenger_count": 7,
    }, headers=device)
    assert stale_count.status_code == 409

    await client.post("/api/v1/device/heartbeat", json={"gateway_identifier": "reassignable-device", "status": "connected"}, headers=device)
    accepted = await client.post("/api/v1/device/occupancy", json={
        "gateway_identifier": "reassignable-device", "passenger_count": 7,
    }, headers=device)
    assert accepted.status_code == 200
    assert (await client.get(f"/api/v1/public/occupancy/{buses[0]}")).json()["current_occupancy"] == 0
    assert (await client.get(f"/api/v1/public/occupancy/{buses[1]}")).json()["current_occupancy"] == 7

    disconnected = await client.put(f"/api/v1/admin/gateways/{gateway_id}", json={"bus_id": None}, headers=auth)
    assert disconnected.status_code == 200
    assert disconnected.json()["connection_state"] == "not_assigned"
    assert (await client.get("/api/v1/device/config/reassignable-device", headers=device)).status_code == 404


@pytest.mark.asyncio
async def test_occupancy_cannot_go_negative(client: AsyncClient, admin_token: str):
    """EXIT more than current occupancy is recorded as rejected, without a clamp."""
    bus_resp = await client.post(
        "/api/v1/admin/buses",
        json={"registration_number": "NEG-001", "capacity": 30},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    bus_id = bus_resp.json()["id"]

    # EXIT without any ENTRY
    exit_resp = await client.post(
        "/api/v1/device/events",
        json={
            "event_id": "neg-event-001",
            "bus_id": bus_id,
            "event_type": "EXIT",
            "quantity": 5,
            "event_timestamp": "2024-06-01T12:00:00Z",
            "is_simulated": True,
        },
        headers={"X-API-Key": settings.DEVICE_API_KEY},
    )
    assert exit_resp.status_code == 201
    assert exit_resp.json()["status"] == "rejected"
    assert exit_resp.json()["event"]["processing_status"] == "rejected"
    assert exit_resp.json()["snapshot"]["current_occupancy"] == 0


@pytest.mark.asyncio
async def test_invalid_event_type(client: AsyncClient):
    """Invalid event_type should be rejected by validation."""
    response = await client.post(
        "/api/v1/device/events",
        json={
            "event_id": "bad-type-001",
            "bus_id": "some-bus",
            "event_type": "INVALID",
            "quantity": 1,
            "event_timestamp": "2024-06-01T12:00:00Z",
        },
        headers={"X-API-Key": settings.DEVICE_API_KEY},
    )
    assert response.status_code == 422  # Pydantic validation error


@pytest.mark.asyncio
async def test_invalid_quantity(client: AsyncClient):
    """Quantity must be positive."""
    response = await client.post(
        "/api/v1/device/events",
        json={
            "event_id": "bad-qty-001",
            "bus_id": "some-bus",
            "event_type": "ENTRY",
            "quantity": 0,
            "event_timestamp": "2024-06-01T12:00:00Z",
        },
        headers={"X-API-Key": settings.DEVICE_API_KEY},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_public_routes_empty(client: AsyncClient):
    response = await client.get("/api/v1/public/routes")
    assert response.status_code == 200
    assert response.json()["total"] == 0


@pytest.mark.asyncio
async def test_public_stops_empty(client: AsyncClient):
    response = await client.get("/api/v1/public/stops")
    assert response.status_code == 200
    assert response.json()["total"] == 0


@pytest.mark.asyncio
async def test_admin_login_wrong_password(client: AsyncClient):
    # First create an admin
    from app.db.session import async_session_factory
    from app.models.models import AdminUser, new_uuid
    from app.core.security import hash_password

    async with async_session_factory() as db:
        admin = AdminUser(
            id=new_uuid(),
            email="wrong@admin.com",
            hashed_password=hash_password("CorrectPass1!"),
            display_name="Wrong Test",
            role="admin",
        )
        db.add(admin)
        await db.commit()

    response = await client.post("/api/v1/auth/login", json={
        "email": "wrong@admin.com",
        "password": "WrongPassword!",
    })
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_admin_records_stop_count_and_updates_bus_snapshot(client: AsyncClient, admin_token: str):
    headers = {"Authorization": f"Bearer {admin_token}"}
    bus = (await client.post("/api/v1/admin/buses", json={
        "registration_number": "STOP-COUNT-001", "capacity": 40,
    }, headers=headers)).json()
    route = (await client.post("/api/v1/admin/routes", json={
        "route_number": "STOP-COUNT-R1", "name": "Count Test Route",
    }, headers=headers)).json()
    stop = (await client.post("/api/v1/admin/stops", json={
        "name": "Count Test Stop",
    }, headers=headers)).json()
    route_stop = await client.post("/api/v1/admin/route-stops", json={
        "route_id": route["id"], "stop_id": stop["id"], "stop_order": 1,
    }, headers=headers)
    assert route_stop.status_code == 201
    assignment = await client.post("/api/v1/admin/assignments", json={
        "bus_id": bus["id"], "route_id": route["id"],
    }, headers=headers)
    assert assignment.status_code == 201

    response = await client.post("/api/v1/admin/occupancy/stop-counts", json={
        "bus_id": bus["id"], "stop_id": stop["id"], "passenger_count": 12,
    }, headers=headers)
    assert response.status_code == 201
    assert response.json()["bus_registration"] == "STOP-COUNT-001"
    assert response.json()["stop_name"] == "Count Test Stop"
    assert response.json()["passenger_count"] == 12

    snapshot = await client.get(f"/api/v1/public/occupancy/{bus['id']}")
    assert snapshot.status_code == 200
    assert snapshot.json()["current_occupancy"] == 12

    history = await client.get("/api/v1/admin/occupancy/stop-counts", headers=headers)
    assert history.status_code == 200
    assert history.json()["total"] == 1
    assert history.json()["items"][0]["stop_id"] == stop["id"]

    deleted = await client.delete(f"/api/v1/admin/stops/{stop['id']}", headers=headers)
    assert deleted.status_code == 409


@pytest.mark.asyncio
async def test_admin_cannot_record_stop_count_outside_active_route(client: AsyncClient, admin_token: str):
    headers = {"Authorization": f"Bearer {admin_token}"}
    bus = (await client.post("/api/v1/admin/buses", json={
        "registration_number": "STOP-COUNT-002", "capacity": 40,
    }, headers=headers)).json()
    route = (await client.post("/api/v1/admin/routes", json={
        "route_number": "STOP-COUNT-R2", "name": "Count Test Route 2",
    }, headers=headers)).json()
    stop = (await client.post("/api/v1/admin/stops", json={
        "name": "Unassigned Count Test Stop",
    }, headers=headers)).json()
    await client.post("/api/v1/admin/assignments", json={
        "bus_id": bus["id"], "route_id": route["id"],
    }, headers=headers)

    response = await client.post("/api/v1/admin/occupancy/stop-counts", json={
        "bus_id": bus["id"], "stop_id": stop["id"], "passenger_count": 2,
    }, headers=headers)
    assert response.status_code == 409
