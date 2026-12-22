"""Unified Masterbuilt WiFi API client and Open-Meteo weather fetcher."""
from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Any

import aiohttp

from .const import CAS_BASE_URLS, CLASSIC_MES_MODELS

_LOGGER = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


class HearthBridgeAuthError(Exception):
    """Raised when Masterbuilt credentials are rejected."""


class HearthBridgeConnectionError(Exception):
    """Raised when Masterbuilt cloud cannot be reached."""


class MasterbuiltApiClient:
    """Async client covering Gravity Series, AutoIgnite, 710 Electric, and Classic MES."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        email: str,
        password: str,
        region: str = "us",
        enable_classic_mes: bool = True,
        safety_lock_power_on: bool = True,
    ) -> None:
        self._session = session
        self._email = email
        self._password = password
        self._base_url = CAS_BASE_URLS.get(region, CAS_BASE_URLS["us"])
        self._enable_classic = enable_classic_mes
        self._safety_lock = safety_lock_power_on
        self._token: str | None = None
        self._last_shadow_ts: dict[str, float] = {}

    async def async_authenticate(self) -> str:
        """Authenticate against Masterbuilt CAS and cache bearer token."""
        try:
            async with self._session.post(
                f"{self._base_url}/v1/auth/login",
                json={"email": self._email, "password": self._password},
                timeout=aiohttp.ClientTimeout(total=15),
            ) as resp:
                if resp.status in (401, 403):
                    raise HearthBridgeAuthError("Invalid Masterbuilt credentials")
                resp.raise_for_status()
                payload = await resp.json()
                token = payload.get("token") or payload.get("access_token")
                if not token:
                    raise HearthBridgeAuthError("No token returned from Masterbuilt")
                self._token = token
                return token
        except HearthBridgeAuthError:
            raise
        except aiohttp.ClientError as err:
            raise HearthBridgeConnectionError(str(err)) from err

    async def async_get_devices(self) -> dict[str, dict[str, Any]]:
        """Discover and normalize all WiFi smokers on the account."""
        if not self._token:
            await self.async_authenticate()

        headers = {"Authorization": f"Bearer {self._token}"}
        try:
            async with self._session.get(
                f"{self._base_url}/v1/devices",
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=15),
            ) as resp:
                if resp.status == 401:
                    await self.async_authenticate()
                    headers = {"Authorization": f"Bearer {self._token}"}
                    async with self._session.get(
                        f"{self._base_url}/v1/devices",
                        headers=headers,
                        timeout=aiohttp.ClientTimeout(total=15),
                    ) as retry_resp:
                        retry_resp.raise_for_status()
                        data = await retry_resp.json()
                else:
                    resp.raise_for_status()
                    data = await resp.json()
        except aiohttp.ClientError as err:
            raise HearthBridgeConnectionError(str(err)) from err

        devices: dict[str, dict[str, Any]] = {}
        for raw in data.get("devices", []):
            sku = str(raw.get("model", ""))
            protocol = "classic_mes_v1" if sku in CLASSIC_MES_MODELS else "aws_iot_v2"
            if protocol == "classic_mes_v1" and not self._enable_classic:
                continue
            dev = self._normalize(raw, protocol)
            devices[dev["id"]] = dev
        return devices

    def _normalize(self, raw: dict[str, Any], protocol: str) -> dict[str, Any]:
        state = raw.get("state", {})
        did = str(raw.get("id") or raw.get("serial"))
        ts = float(raw.get("updated_at_epoch") or time.time())
        self._last_shadow_ts[did] = ts

        probes = []
        for idx in range(1, 5):
            val = state.get(f"probe_{idx}_temp")
            target = state.get(f"probe_{idx}_target", 0)
            connected = val is not None and -10 < float(val) < 999
            probes.append(
                {
                    "id": idx,
                    "connected": connected,
                    "temp_f": float(val) if connected else None,
                    "target_temp_f": float(target or 0),
                }
            )

        return {
            "id": did,
            "name": raw.get("name") or raw.get("model_name") or "Masterbuilt Smoker",
            "model": raw.get("model", "Masterbuilt WiFi"),
            "serial": raw.get("serial", did),
            "firmware": str(raw.get("firmware", "unknown")),
            "protocol": protocol,
            "power_on": bool(state.get("power", False)),
            "light_on": bool(state.get("chamber_light", False)),
            "pit_temp_f": float(state.get("grill_temp", 0)),
            "target_pit_temp_f": float(state.get("grill_target", 0)),
            "fan_duty_pct": int(state.get("fan_speed", state.get("heat_pct", 0))),
            "timer_remaining_sec": int(state.get("timer_remaining", 0)),
            "lid_open": bool(state.get("lid_open", False)),
            "hopper_open": bool(state.get("hopper_open", False)),
            "ash_door_open": bool(state.get("ash_door_open", False)),
            "wifi_rssi_dbm": int(state.get("rssi", -99)),
            "data_age_sec": max(0, int(time.time() - self._last_shadow_ts[did])),
            "probes": probes,
        }

    async def async_send_command(self, device_id: str, command: dict[str, Any]) -> bool:
        """Send control command to Masterbuilt device shadow."""
        action = command.get("action")
        if action == "power_on" and self._safety_lock:
            _LOGGER.warning("Blocked remote power_on for %s (safety lock enabled)", device_id)
            return False

        desired: dict[str, Any] = {}
        if action == "set_pit_target":
            desired["grill_target"] = int(command["temp_f"])
        elif action == "set_probe_target":
            idx = int(command["probe_id"])
            desired[f"probe_{idx}_target"] = int(command["temp_f"])
        elif action == "set_timer":
            desired["timer_duration_sec"] = int(command["seconds"])
        elif action == "set_light":
            desired["chamber_light"] = bool(command["on"])
        elif action == "power_off":
            desired["power"] = False
        elif action == "power_on":
            desired["power"] = True

        if not desired:
            return False
        if not self._token:
            await self.async_authenticate()

        headers = {"Authorization": f"Bearer {self._token}"}
        async with self._session.post(
            f"{self._base_url}/v1/devices/{device_id}/shadow",
            json={"desired": desired},
            headers=headers,
            timeout=aiohttp.ClientTimeout(total=15),
        ) as resp:
            return resp.status < 300

    async def async_fetch_weather(self, lat: float, lon: float) -> dict[str, Any]:
        """Fetch keyless outdoor weather snapshot from Open-Meteo."""
        params = {
            "latitude": lat,
            "longitude": lon,
            "current": (
                "temperature_2m,apparent_temperature,relative_humidity_2m,"
                "precipitation,pressure_msl,wind_speed_10m,wind_gusts_10m"
            ),
            "temperature_unit": "fahrenheit",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
        }
        try:
            async with self._session.get(
                OPEN_METEO_URL,
                params=params,
                timeout=aiohttp.ClientTimeout(total=10),
            ) as resp:
                resp.raise_for_status()
                cur = (await resp.json()).get("current", {})
                pressure_hpa = float(cur.get("pressure_msl", 1013.25))
                return {
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "ambient_temp_f": float(cur.get("temperature_2m", 65.0)),
                    "feels_like_f": float(cur.get("apparent_temperature", 65.0)),
                    "humidity_pct": int(cur.get("relative_humidity_2m", 50)),
                    "wind_mph": float(cur.get("wind_speed_10m", 0.0)),
                    "wind_gust_mph": float(cur.get("wind_gusts_10m", 0.0)),
                    "pressure_inhg": round(pressure_hpa * 0.02953, 2),
                    "precip_in": float(cur.get("precipitation", 0.0)),
                }
        except Exception as err:
            _LOGGER.debug("Open-Meteo weather snapshot failed: %s", err)
            return {}
