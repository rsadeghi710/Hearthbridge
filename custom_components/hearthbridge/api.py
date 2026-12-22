"""Unified Masterbuilt WiFi API client and Open-Meteo weather fetcher."""
from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Any

import aiohttp

from .const import CAS_BASE_URLS, CLASSIC_MES_MODELS, DEFAULT_AUTH_PATH

_LOGGER = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"


class HearthBridgeAuthError(Exception):
    """Raised when Masterbuilt credentials or login route are rejected."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class HearthBridgeConnectionError(Exception):
    """Raised when Masterbuilt cloud cannot be reached."""


def _extract_token(payload: Any) -> str | None:
    """Extract JWT/bearer token from common REST, Firebase, or Cognito JSON payloads."""
    if not isinstance(payload, dict):
        return None
    for key in ("token", "access_token", "id_token", "idToken", "jwt"):
        val = payload.get(key)
        if isinstance(val, str) and val:
            return val
    data = payload.get("data")
    if isinstance(data, dict):
        nested = _extract_token(data)
        if nested:
            return nested
    auth_result = payload.get("AuthenticationResult")
    if isinstance(auth_result, dict):
        for key in ("IdToken", "AccessToken"):
            val = auth_result.get(key)
            if isinstance(val, str) and val:
                return val
    return None


class MasterbuiltApiClient:
    """Async client covering Gravity Series, AutoIgnite, 710 Electric, and Classic MES."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        email: str = "",
        password: str = "",
        region: str = "us",
        enable_classic_mes: bool = True,
        safety_lock_power_on: bool = True,
        api_base_url: str | None = None,
        auth_path: str = DEFAULT_AUTH_PATH,
        access_token: str | None = None,
    ) -> None:
        self._session = session
        self._email = email
        self._password = password
        self._base_url = (api_base_url or CAS_BASE_URLS.get(region, CAS_BASE_URLS["us"])).rstrip("/")
        self._auth_path = auth_path if auth_path.startswith("/") else f"/{auth_path}"
        self._enable_classic = enable_classic_mes
        self._safety_lock = safety_lock_power_on
        self._token: str | None = access_token.strip() if access_token else None
        self._static_token = bool(self._token)
        self._last_shadow_ts: dict[str, float] = {}

    async def async_authenticate(self) -> str:
        """Authenticate against configured Masterbuilt CAS endpoint and log diagnostics."""
        if self._static_token and self._token:
            return self._token

        url = f"{self._base_url}{self._auth_path}"
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "User-Agent": "Masterbuilt/3.0 (HomeAssistant HearthBridge)",
        }
        body = {"email": self._email, "password": self._password}

        try:
            async with self._session.post(
                url,
                json=body,
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=15),
            ) as resp:
                raw_text = await resp.text()
                if resp.status == 404:
                    _LOGGER.error(
                        "Masterbuilt login endpoint returned 404 Not Found at %s. "
                        "Response: %s",
                        url,
                        raw_text[:300],
                    )
                    raise HearthBridgeAuthError(
                        f"HTTP 404 at {url} — login route not found. "
                        "Masterbuilt uses an undocumented cloud auth endpoint; "
                        "supply the exact auth path, use Token mode, or see README.",
                        status=404,
                    )
                if resp.status in (401, 403):
                    _LOGGER.error(
                        "Masterbuilt login rejected (HTTP %s) at %s. Response: %s",
                        resp.status,
                        url,
                        raw_text[:300],
                    )
                    raise HearthBridgeAuthError(
                        f"HTTP {resp.status} from {url}: {raw_text[:180] or 'Unauthorized'}",
                        status=resp.status,
                    )
                if resp.status >= 400:
                    _LOGGER.error(
                        "Masterbuilt login error HTTP %s at %s. Response: %s",
                        resp.status,
                        url,
                        raw_text[:300],
                    )
                    raise HearthBridgeAuthError(
                        f"HTTP {resp.status} from {url}: {raw_text[:180]}",
                        status=resp.status,
                    )

                try:
                    payload = await resp.json(content_type=None)
                except Exception as parse_err:
                    _LOGGER.error(
                        "Non-JSON response from %s: %s", url, raw_text[:300]
                    )
                    raise HearthBridgeAuthError(
                        f"Non-JSON response from {url} (HTTP {resp.status})"
                    ) from parse_err

                token = _extract_token(payload)
                if not token:
                    _LOGGER.error(
                        "No bearer token found in response keys %s from %s",
                        list(payload.keys()) if isinstance(payload, dict) else type(payload).__name__,
                        url,
                    )
                    raise HearthBridgeAuthError(
                        f"Authenticated HTTP {resp.status} at {url}, but no token key was recognized."
                    )
                self._token = token
                return token
        except HearthBridgeAuthError:
            raise
        except aiohttp.ClientError as err:
            _LOGGER.error("Connection failed to %s: %s", url, err)
            raise HearthBridgeConnectionError(f"Could not connect to {url}: {err}") from err

    async def async_get_devices(self) -> dict[str, dict[str, Any]]:
        """Discover and normalize all WiFi smokers on the account."""
        if not self._token:
            await self.async_authenticate()

        headers = {
            "Authorization": f"Bearer {self._token}",
            "Accept": "application/json",
        }
        url = f"{self._base_url}/v1/devices"
        try:
            async with self._session.get(
                url,
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=15),
            ) as resp:
                if resp.status == 401 and not self._static_token:
                    await self.async_authenticate()
                    headers["Authorization"] = f"Bearer {self._token}"
                    async with self._session.get(
                        url,
                        headers=headers,
                        timeout=aiohttp.ClientTimeout(total=15),
                    ) as retry_resp:
                        retry_resp.raise_for_status()
                        data = await retry_resp.json(content_type=None)
                else:
                    if resp.status >= 400:
                        text = await resp.text()
                        _LOGGER.error(
                            "Device list failed HTTP %s at %s: %s",
                            resp.status,
                            url,
                            text[:300],
                        )
                    resp.raise_for_status()
                    data = await resp.json(content_type=None)
        except aiohttp.ClientError as err:
            raise HearthBridgeConnectionError(str(err)) from err

        raw_list = data.get("devices", []) if isinstance(data, dict) else (data if isinstance(data, list) else [])
        devices: dict[str, dict[str, Any]] = {}
        for raw in raw_list:
            sku = str(raw.get("model", ""))
            protocol = "classic_mes_v1" if sku in CLASSIC_MES_MODELS else "aws_iot_v2"
            if protocol == "classic_mes_v1" and not self._enable_classic:
                continue
            dev = self._normalize(raw, protocol)
            devices[dev["id"]] = dev
        return devices

    def _normalize(self, raw: dict[str, Any], protocol: str) -> dict[str, Any]:
        state = raw.get("state", raw)
        did = str(raw.get("id") or raw.get("serial") or "masterbuilt")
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
        """Send control command to Masterbuilt device shadow / configured endpoint."""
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
