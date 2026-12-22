"""Number platform for target pit and meat probe setpoints."""
from __future__ import annotations

from homeassistant.components.number import NumberDeviceClass, NumberEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfTemperature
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
    entities: list[NumberEntity] = []
    for device_id in (coordinator.data or {}).get("devices", {}):
        entities.append(PitTargetNumber(coordinator, device_id))
        for idx in range(1, 5):
            entities.append(ProbeTargetNumber(coordinator, device_id, idx))
    async_add_entities(entities)


class PitTargetNumber(HearthBridgeEntity, NumberEntity):
    """Remote smoker chamber setpoint."""

    _attr_device_class = NumberDeviceClass.TEMPERATURE
    _attr_native_unit_of_measurement = UnitOfTemperature.FAHRENHEIT
    _attr_native_min_value = 100
    _attr_native_max_value = 700
    _attr_native_step = 5

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str) -> None:
        super().__init__(coordinator, device_id)
        self._attr_unique_id = f"{device_id}_pit_target"
        self._attr_name = "Pit Target Temperature"

    @property
    def native_value(self) -> float | None:
        return self._device.get("target_pit_temp_f")

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_send_command(
            self._device_id, {"action": "set_pit_target", "temp_f": value}
        )


class ProbeTargetNumber(HearthBridgeEntity, NumberEntity):
    """Meat probe target temperature setpoint."""

    _attr_device_class = NumberDeviceClass.TEMPERATURE
    _attr_native_unit_of_measurement = UnitOfTemperature.FAHRENHEIT
    _attr_native_min_value = 100
    _attr_native_max_value = 250
    _attr_native_step = 1

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str, idx: int) -> None:
        super().__init__(coordinator, device_id)
        self._idx = idx
        self._attr_unique_id = f"{device_id}_probe_{idx}_target"
        self._attr_name = f"Probe {idx} Target Temperature"

    @property
    def native_value(self) -> float | None:
        for p in self._device.get("probes", []):
            if p["id"] == self._idx:
                return p.get("target_temp_f")
        return None

    async def async_set_native_value(self, value: float) -> None:
        await self.coordinator.async_send_command(
            self._device_id,
            {"action": "set_probe_target", "probe_id": self._idx, "temp_f": value},
        )
