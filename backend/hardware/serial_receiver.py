"""Local USB serial bridge. Bus routing is resolved by the backend association."""

import json
import logging
import os
import re
import time
from pathlib import Path
from urllib.parse import quote

from dotenv import load_dotenv

try:
    import requests
except ImportError:
    requests = None
try:
    import serial
except ImportError:
    serial = None

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("smart_bus.serial")


def parse_count(line: str) -> int:
    """Parse one non-negative onboard count from supported serial line formats."""
    value = line.strip()
    if not value:
        raise ValueError("empty serial line")
    # Common counter firmware writes a human-readable label, for example
    # ``Crowd Count: 12``. Normalize that form to the documented integer format.
    labeled = re.fullmatch(r"(?:crowd\s+)?count\s*:\s*(\d+)", value, re.IGNORECASE)
    if labeled:
        value = labeled.group(1)
    try:
        decoded = json.loads(value)
    except json.JSONDecodeError:
        decoded = value
    if isinstance(decoded, dict):
        decoded = decoded.get("count")
    if isinstance(decoded, bool) or not isinstance(decoded, int) or decoded < 0:
        raise ValueError("count must be a non-negative integer")
    return decoded


def api_headers(api_key: str) -> dict:
    return {"X-API-Key": api_key}


def get_config(session, api_url: str, api_key: str, gateway_identifier: str) -> dict:
    response = session.get(
        f"{api_url.rstrip('/')}/api/v1/device/config/{quote(gateway_identifier, safe='')}",
        headers=api_headers(api_key), timeout=5,
    )
    response.raise_for_status()
    return response.json()


def report_status(session, api_url: str, api_key: str, gateway_identifier: str,
                  state: str, error_message: str = None) -> None:
    response = session.post(
        f"{api_url.rstrip('/')}/api/v1/device/heartbeat",
        json={"gateway_identifier": gateway_identifier, "status": state,
              "error_message": error_message},
        headers=api_headers(api_key), timeout=5,
    )
    response.raise_for_status()


def post_count(session, api_url: str, api_key: str, gateway_identifier: str, count: int) -> None:
    response = session.post(
        f"{api_url.rstrip('/')}/api/v1/device/occupancy",
        json={"gateway_identifier": gateway_identifier, "passenger_count": count},
        headers=api_headers(api_key), timeout=5,
    )
    response.raise_for_status()
    logger.info("Backend stored count %d for gateway %s", count, gateway_identifier)


def run() -> None:
    if serial is None or requests is None:
        raise RuntimeError("Install backend requirements before starting the serial bridge")
    gateway_identifier = os.getenv("ARDUINO_GATEWAY_ID", "").strip()
    api_url = os.getenv("BUS_API_URL", "http://127.0.0.1:8000")
    api_key = os.getenv("DEVICE_API_KEY", "").strip()
    if not gateway_identifier or not api_key:
        raise RuntimeError("Set ARDUINO_GATEWAY_ID and DEVICE_API_KEY in backend/.env")

    session = requests.Session()
    last_count = None
    last_count_sent_at = 0.0
    delay = 2
    while True:
        try:
            config = get_config(session, api_url, api_key, gateway_identifier)
            port, baud = config["serial_port"], int(config["baud_rate"])
            report_status(session, api_url, api_key, gateway_identifier, "connecting")
            logger.info("Opening local serial port %s at %d baud for configured bus %s",
                        port, baud, config["bus_id"])
            with serial.Serial(port, baud, timeout=2) as device:
                report_status(session, api_url, api_key, gateway_identifier, "connected")
                logger.info("Serial connection confirmed on %s", port)
                delay = 2
                last_count = None
                last_count_sent_at = 0.0
                last_heartbeat_at = time.monotonic()
                last_config_check = last_heartbeat_at
                while True:
                    raw = device.readline()
                    now = time.monotonic()
                    if now - last_config_check >= 20:
                        latest_config = get_config(session, api_url, api_key, gateway_identifier)
                        last_config_check = now
                        if latest_config != config:
                            logger.info("Gateway assignment or serial configuration changed; reopening the port")
                            break
                    if now - last_heartbeat_at >= 20:
                        report_status(session, api_url, api_key, gateway_identifier, "connected")
                        last_heartbeat_at = now
                    if not raw:
                        continue
                    line = raw.decode("utf-8", errors="replace").strip()
                    try:
                        count = parse_count(line)
                    except ValueError as exc:
                        logger.warning("Ignoring invalid serial data %r (%s)", line, exc)
                        continue
                    logger.info("Received onboard count %d", count)
                    if count == last_count and now - last_count_sent_at < 20:
                        continue
                    post_count(session, api_url, api_key, gateway_identifier, count)
                    last_count = count
                    last_count_sent_at = now
        except KeyboardInterrupt:
            try:
                report_status(session, api_url, api_key, gateway_identifier, "error", "Bridge stopped")
            except Exception:
                pass
            logger.info("Serial bridge stopped")
            return
        except Exception as exc:
            logger.error("Bridge connection failed: %s", exc)
            try:
                report_status(session, api_url, api_key, gateway_identifier, "error", str(exc)[:500])
            except Exception as status_error:
                logger.warning("Could not report bridge error to backend: %s", status_error)
            logger.info("Retrying bridge setup in %d seconds", delay)
            time.sleep(delay)
            delay = min(delay * 2, 30)


if __name__ == "__main__":
    run()
