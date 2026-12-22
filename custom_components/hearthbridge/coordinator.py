"""DataUpdateCoordinator for HearthBridge Masterbuilt WiFi."""
from __future__ import annotations

import logging
import time
from datetime import timedelta
from pathlib import Path
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import (
    HearthBridgeAuthError,
    HearthBridgeConnectionError,
    MasterbuiltApiClient,
)
from .const import (
    CONF_LATITUDE,
    CONF_LONGITUDE,
    CONF_PIT_DROP_DELTA,
    CONF_PIT_SPIKE_DELTA,
    CONF_POLL_INTERVAL,
    CONF_STALE_THRESHOLD,
    CONF_WEATHER_ENABLED,
    DEFAULT_PIT_DROP_DELTA,
    DEFAULT_PIT_SPIKE_DELTA,
    DEFAULT_POLL_INTERVAL,
    DEFAULT_STALE_THRESHOLD,
    DEFAULT_WEATHER_ENABLED,
    DOMAIN,
)
from .eta import EtaLearner
from .storage import HearthBridgeStorage

_LOGGER = logging.getLogger(__name__)


class HearthBridgeCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """Polls Masterbuilt smokers, Open-Meteo weather, ETAs, and alert flags."""

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ConfigEntry,
        client: MasterbuiltApiClient,
    ) -> None:
        self.entry = entry
        self.client = client
        self.storage = HearthBridgeStorage(Path(hass.config.config_dir))
        self.eta = EtaLearner()
        self.weather: dict[str, Any] = {}
        self._last_weather_fetch = 0.0
        self.probe_wrapped: dict[str, dict[int, bool]] = {}
        self.probe_cuts: dict[str, dict[int, str]] = {}

        poll_sec = int(entry.options.get(CONF_POLL_INTERVAL, DEFAULT_POLL_INTERVAL))
        super().__init__(
            hass,
            _LOGGER,
            name=DOMAIN,
            update_interval=timedelta(seconds=max(10, poll_sec)),
        )

    @property
    def stale_threshold(self) -> int:
        return int(self.entry.options.get(CONF_STALE_THRESHOLD, DEFAULT_STALE_THRESHOLD))

    @property
    def pit_drop_delta(self) -> float:
        return float(self.entry.options.get(CONF_PIT_DROP_DELTA, DEFAULT_PIT_DROP_DELTA))

    @property
    def pit_spike_delta(self) -> float:
        return float(self.entry.options.get(CONF_PIT_SPIKE_DELTA, DEFAULT_PIT_SPIKE_DELTA))

    async def async_init_storage(self) -> None:
        await self.hass.async_add_executor_job(self.storage.init_db)
        sessions = await self.hass.async_add_executor_job(self.storage.load_sessions)
        self.eta.refit(sessions)

    async def _async_update_data(self) -> dict[str, Any]:
        weather_enabled = self.entry.options.get(
            CONF_WEATHER_ENABLED,
            self.entry.data.get(CONF_WEATHER_ENABLED, DEFAULT_WEATHER_ENABLED),
        )
        if weather_enabled and time.time() - self._last_weather_fetch > 900:
            lat = float(self.entry.options.get(CONF_LATITUDE, self.hass.config.latitude))
            lon = float(self.entry.options.get(CONF_LONGITUDE, self.hass.config.longitude))
            snap = await self.client.async_fetch_weather(lat, lon)
            if snap:
                self.weather = snap
                self._last_weather_fetch = time.time()

        try:
            devices = await self.client.async_get_devices()
        except HearthBridgeAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except HearthBridgeConnectionError as err:
            raise UpdateFailed(f"Error communicating with Masterbuilt cloud: {err}") from err

        for did, dev in devices.items():
            wrapped_map = self.probe_wrapped.setdefault(did, {})
            cut_map = self.probe_cuts.setdefault(did, {})
            etas: dict[int, dict[str, Any]] = {}
            for probe in dev.get("probes", []):
                if probe.get("connected") and probe.get("target_temp_f", 0) > 0:
                    pid = probe["id"]
                    etas[pid] = self.eta.predict(
                        probe=probe,
                        pit_temp_f=dev["pit_temp_f"],
                        weather=self.weather,
                        wrapped=wrapped_map.get(pid, False),
                        cut=cut_map.get(pid, "brisket"),
                    )
            dev["eta"] = etas
            await self.hass.async_add_executor_job(
                self.storage.record_telemetry, dev, self.weather
            )

        return {"devices": devices, "weather": self.weather}

    async def async_send_command(self, device_id: str, command: dict[str, Any]) -> bool:
        ok = await self.client.async_send_command(device_id, command)
        if ok:
            await self.async_request_refresh()
        return ok
