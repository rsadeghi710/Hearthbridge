"""Binary sensor platform for alerts, interlocks, stall, and probe doneness."""
from __future__ import annotations

from typing import Any

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN
from .coordinator import HearthBridgeCoordinator
from .entity import HearthBridgeEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    coordinator: HearthBridgeCoordinator = hass.data[DOMAIN][entry.entry_id]
    entities: list[BinarySensorEntity] = []
    for device_id in (coordinator.data or {}).get("devices", {}):
        entities.extend(
            [
                SmokerFlagSensor(
                    coordinator, device_id, "heating_active", "Heating Active",
                    lambda d, _: bool(d.get("power_on")),
                    BinarySensorDeviceClass.HEAT,
                ),
                SmokerFlagSensor(
                    coordinator, device_id, "lid_open", "Lid Open",
                    lambda d, _: bool(d.get("lid_open")),
                    BinarySensorDeviceClass.OPENING,
                ),
                SmokerFlagSensor(
                    coordinator, device_id, "hopper_open", "Hopper Open",
                    lambda d, _: bool(d.get("hopper_open")),
                    BinarySensorDeviceClass.OPENING,
                ),
                SmokerFlagSensor(
                    coordinator, device_id, "ash_door_open", "Ash Door Open",
                    lambda d, _: bool(d.get("ash_door_open")),
                    BinarySensorDeviceClass.OPENING,
                ),
                SmokerFlagSensor(
                    coordinator, device_id, "pit_temp_drop", "Pit Temp Drop Alert",
                    lambda d, c: bool(
                        d.get("power_on")
                        and d.get("target_pit_temp_f", 0) >= 150
                        and d.get("pit_temp_f", 0) < d.get("target_pit_temp_f", 0) - c.pit_drop_delta
                    ),
                    BinarySensorDeviceClass.PROBLEM,
                ),
                SmokerFlagSensor(
                    coordinator, device_id, "pit_temp_spike", "Pit Temp Spike Alert",
                    lambda d, c: bool(
                        d.get("power_on")
                        and d.get("target_pit_temp_f", 0) >= 150
                        and d.get("pit_temp_f", 0) > d.get("target_pit_temp_f", 0) + c.pit_spike_delta
                    ),
                    BinarySensorDeviceClass.PROBLEM,
                ),
                SmokerFlagSensor(
                    coordinator, device_id, "stale_warning", "Stale WiFi Watchdog",
                    lambda d, c: bool(
                        d.get("power_on") and d.get("data_age_sec", 0) >= c.stale_threshold
                    ),
                    BinarySensorDeviceClass.PROBLEM,
                ),
            ]
        )
        for idx in range(1, 5):
            entities.append(ProbeDoneSensor(coordinator, device_id, idx))
            entities.append(ProbeStallSensor(coordinator, device_id, idx))

    async_add_entities(entities)


class SmokerFlagSensor(HearthBridgeEntity, BinarySensorEntity):
    """Boolean safety or alert sensor for a Masterbuilt smoker."""

    def __init__(
        self,
        coordinator: HearthBridgeCoordinator,
        device_id: str,
        key: str,
        name: str,
        check: Any,
        device_class: BinarySensorDeviceClass | None,
    ) -> None:
        super().__init__(coordinator, device_id)
        self._check = check
        self._attr_unique_id = f"{device_id}_{key}"
        self._attr_name = name
        self._attr_device_class = device_class

    @property
    def is_on(self) -> bool:
        return bool(self._check(self._device, self.coordinator))


class ProbeDoneSensor(HearthBridgeEntity, BinarySensorEntity):
    """On when meat probe reaches its configured target temperature."""

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str, idx: int) -> None:
        super().__init__(coordinator, device_id)
        self._idx = idx
        self._attr_unique_id = f"{device_id}_probe_{idx}_done"
        self._attr_name = f"Probe {idx} Doneness Reached"

    @property
    def is_on(self) -> bool:
        for p in self._device.get("probes", []):
            if p["id"] == self._idx and p.get("connected"):
                tgt = p.get("target_temp_f", 0)
                cur = p.get("temp_f")
                return bool(tgt > 0 and cur is not None and cur >= tgt)
        return False


class ProbeStallSensor(HearthBridgeEntity, BinarySensorEntity):
    """On when probe is inside the evaporative stall plateau."""

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str, idx: int) -> None:
        super().__init__(coordinator, device_id)
        self._idx = idx
        self._attr_unique_id = f"{device_id}_probe_{idx}_stall"
        self._attr_name = f"Probe {idx} In Stall"

    @property
    def is_on(self) -> bool:
        eta = self._device.get("eta", {}).get(self._idx)
        return bool(eta and eta.get("stall_active"))
