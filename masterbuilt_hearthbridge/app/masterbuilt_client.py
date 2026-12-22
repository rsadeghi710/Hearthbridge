"""Unified multi-generation driver for Masterbuilt WiFi smokers."""
from __future__ import annotations

import logging
import time
from typing import Any

import aiohttp

LOG = logging.getLogger("hearthbridge.client")

CAS_BASE_URLS = {
    "us": "https://cas.masterbuilt.com",
    "eu": "https://cas-eu.masterbuilt.com",
    "au": "https://cas-au.masterbuilt.com",
}

SUPPORTED_AWS_MODELS = {
    "MB20040220": "Gravity Series 560",
    "MB20041220": "Gravity Series 1050",
    "MB20040122": "Gravity Series 800",
    "MB20040624": "Gravity Series 600",
    "MB20041223": "Gravity Series XT",
    "MB20042424": "AutoIgnite Series 545",
    "MB20071324": "710 WiFi Digital Electric Smoker",
}

CLASSIC_MES_MODELS = {
    "MB20071117": "MES 130P / 140G WiFi",
    "MB20072918": "MES 340G / 440G WiFi",
}


class UnifiedMasterbuiltClient:
    """Bridges both Gen 2 (AWS IoT Shadow + REST) and Gen 1 (Classic MES + BLE)."""

    def __init__(self, options: dict[str, Any]) -> None:
        self.email = options.get("masterbuilt_email", "")
        self.password = options.get("masterbuilt_password", "")
        self.region = options.get("region", "us")
        self.enable_classic = bool(options.get("enable_classic_mes_support", True))
        self.enable_ble = bool(options.get("enable_ble_fallback", True))
        self.safety_lock = bool(options.get("safety_lock_remote_power_on", True))
        self._session: aiohttp.ClientSession | None = None
        self._auth_token: str | None = None
        self._device_registry: dict[str, dict[str, Any]] = {}
        self._last_shadow_ts: dict[str, float] = {}

    async def authenticate(self) -> None:
        if not self._session:
            self._session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15))

        if not self.email or not self.password:
            LOG.warning("Masterbuilt credentials missing in options.json")
            return

        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        try:
            async with self._session.post(
                f"{base}/v1/auth/login",
                json={"email": self.email, "password": self.password},
            ) as resp:
                resp.raise_for_status()
                payload = await resp.json()
                self._auth_token = payload.get("token") or payload.get("access_token")
                LOG.info("Authenticated with Masterbuilt CAS (%s)", self.region)
        except Exception as exc:
            LOG.error("CAS login failed: %s", exc)

        await self.discover_devices()

    async def discover_devices(self) -> list[dict[str, Any]]:
        devices: list[dict[str, Any]] = []
        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        if self._session and self._auth_token:
            headers = {"Authorization": f"Bearer {self._auth_token}"}
            try:
                async with self._session.get(f"{base}/v1/devices", headers=headers) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        for raw in data.get("devices", []):
                            sku = raw.get("model", "")
                            protocol = "classic_mes_v1" if sku in CLASSIC_MES_MODELS else "aws_iot_v2"
                            if protocol == "classic_mes_v1" and not self.enable_classic:
                                continue
                            dev = self._normalize_device(raw, protocol)
                            self._device_registry[dev["id"]] = dev
                            devices.append(dev)
            except Exception as exc:
                LOG.warning("Device discovery request failed: %s", exc)
        return devices

    def _normalize_device(self, raw: dict[str, Any], protocol: str) -> dict[str, Any]:
        state = raw.get("state", {})
        did = str(raw.get("id") or raw.get("serial"))
        ts = float(raw.get("updated_at_epoch") or time.time())
        self._last_shadow_ts[did] = ts

        probes = []
        for idx in range(1, 5):
            val = state.get(f"probe_{idx}_temp")
            target = state.get(f"probe_{idx}_target", 0)
            if val is None or val <= -10 or val >= 999:
                probes.append({"id": idx, "connected": False, "temp_f": None, "target_temp_f": target})
            else:
                probes.append({"id": idx, "connected": True, "temp_f": float(val), "target_temp_f": float(target or 0)})

        return {
            "id": did,
            "name": raw.get("name") or raw.get("model_name") or "Masterbuilt Smoker",
            "model": raw.get("model", "unknown"),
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
            "error_code": state.get("error_code"),
            "firmware": raw.get("firmware", "unknown"),
            "data_age_sec": max(0, int(time.time() - self._last_shadow_ts.get(did, time.time()))),
            "probes": probes,
        }

    async def poll_all_devices(self) -> list[dict[str, Any]]:
        results = await self.discover_devices()
        if not results and self.enable_ble:
            ble_readings = await self._poll_ble_fallback()
            results.extend(ble_readings)
        return results

    async def _poll_ble_fallback(self) -> list[dict[str, Any]]:
        try:
            from bleak import BleakScanner  # type: ignore
            found = await BleakScanner.discover(timeout=4.0)
            matched = [d for d in found if d.name and "masterbuilt" in d.name.lower()]
            LOG.debug("BLE fallback scan matched %d Masterbuilt device(s)", len(matched))
        except Exception as exc:
            LOG.debug("BLE fallback unavailable: %s", exc)
        return []

    async def fetch_cloud_history(self, limit: int = 25) -> list[dict[str, Any]]:
        if not (self._session and self._auth_token):
            return []
        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        headers = {"Authorization": f"Bearer {self._auth_token}"}
        async with self._session.get(f"{base}/v1/cooks?limit={limit}", headers=headers) as resp:
            if resp.status != 200:
                return []
            payload = await resp.json()
            return payload.get("cooks", [])

    async def send_command(self, device_id: str, cmd: dict[str, Any]) -> dict[str, Any]:
        action = cmd.get("action")
        if action == "power_on" and self.safety_lock:
            raise PermissionError("Remote power-on is disabled for safety")

        desired: dict[str, Any] = {}
        if action == "set_pit_target":
            desired["grill_target"] = int(cmd["temp_f"])
        elif action == "set_probe_target":
            idx = int(cmd["probe_id"])
            desired[f"probe_{idx}_target"] = int(cmd["temp_f"])
        elif action == "set_timer":
            desired["timer_duration_sec"] = int(cmd["seconds"])
        elif action == "set_light":
            desired["chamber_light"] = bool(cmd["on"])
        elif action == "power_off":
            desired["power"] = False

        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        if self._session and self._auth_token and desired:
            headers = {"Authorization": f"Bearer {self._auth_token}"}
            async with self._session.post(
                f"{base}/v1/devices/{device_id}/shadow",
                json={"desired": desired},
                headers=headers,
            ) as resp:
                return {"ok": resp.status < 300, "desired": desired}
        return {"ok": False, "reason": "not_authenticated", "desired": desired}

    async def close(self) -> None:
        if self._session:
            await self._session.close()
