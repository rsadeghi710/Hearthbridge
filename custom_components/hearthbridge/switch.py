"""Switch platform for smoker power (safety locked), chamber light, and wrap tracking."""
from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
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
    entities: list[SwitchEntity] = []
    for device_id in (coordinator.data or {}).get("devices", {}):
        entities.append(SmokerPowerSwitch(coordinator, device_id))
        entities.append(ChamberLightSwitch(coordinator, device_id))
        for idx in range(1, 5):
            entities.append(ProbeWrappedSwitch(coordinator, device_id, idx))
    async_add_entities(entities)


class SmokerPowerSwitch(HearthBridgeEntity, SwitchEntity):
    """Power control (remote power-ON blocked when safety lock is enabled)."""

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str) -> None:
        super().__init__(coordinator, device_id)
        self._attr_unique_id = f"{device_id}_power"
        self._attr_name = "Smoker Power"

    @property
    def is_on(self) -> bool:
        return bool(self._device.get("power_on"))

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command(self._device_id, {"action": "power_on"})

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command(self._device_id, {"action": "power_off"})


class ChamberLightSwitch(HearthBridgeEntity, SwitchEntity):
    """Interior chamber light switch (for supported Digital Electric models)."""

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str) -> None:
        super().__init__(coordinator, device_id)
        self._attr_unique_id = f"{device_id}_light"
        self._attr_name = "Chamber Light"

    @property
    def is_on(self) -> bool:
        return bool(self._device.get("light_on"))

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command(
            self._device_id, {"action": "set_light", "on": True}
        )

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.coordinator.async_send_command(
            self._device_id, {"action": "set_light", "on": False}
        )


class ProbeWrappedSwitch(HearthBridgeEntity, SwitchEntity):
    """Tracks whether the cut on a probe is wrapped to refine learned ETA."""

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str, idx: int) -> None:
        super().__init__(coordinator, device_id)
        self._idx = idx
        self._attr_unique_id = f"{device_id}_probe_{idx}_wrapped"
        self._attr_name = f"Probe {idx} Wrapped"

    @property
    def is_on(self) -> bool:
        return self.coordinator.probe_wrapped.get(self._device_id, {}).get(self._idx, False)

    async def async_turn_on(self, **kwargs: Any) -> None:
        self.coordinator.probe_wrapped.setdefault(self._device_id, {})[self._idx] = True
        self.coordinator.async_set_updated_data(self.coordinator.data or {})

    async def async_turn_off(self, **kwargs: Any) -> None:
        self.coordinator.probe_wrapped.setdefault(self._device_id, {})[self._idx] = False
        self.coordinator.async_set_updated_data(self.coordinator.data or {})
