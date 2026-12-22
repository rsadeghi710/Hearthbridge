"""Sensor platform for HearthBridge Masterbuilt WiFi."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import (
    PERCENTAGE,
    SIGNAL_STRENGTH_DECIBELS_MILLIWATT,
    UnitOfPressure,
    UnitOfSpeed,
    UnitOfTemperature,
    UnitOfTime,
)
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
    entities: list[SensorEntity] = []
    for device_id in (coordinator.data or {}).get("devices", {}):
        entities.extend(
            [
                SmokerValueSensor(
                    coordinator, device_id, "pit_temp", "Pit Temperature",
                    lambda d, _: d.get("pit_temp_f"),
                    SensorDeviceClass.TEMPERATURE, UnitOfTemperature.FAHRENHEIT,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "fan_duty", "Fan / Heat Duty",
                    lambda d, _: d.get("fan_duty_pct"),
                    None, PERCENTAGE,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "wifi_rssi", "WiFi Signal",
                    lambda d, _: d.get("wifi_rssi_dbm"),
                    SensorDeviceClass.SIGNAL_STRENGTH, SIGNAL_STRENGTH_DECIBELS_MILLIWATT,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "data_age", "Cloud Data Age",
                    lambda d, _: d.get("data_age_sec"),
                    SensorDeviceClass.DURATION, UnitOfTime.SECONDS,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "timer_remaining", "Cook Timer Remaining",
                    lambda d, _: d.get("timer_remaining_sec"),
                    SensorDeviceClass.DURATION, UnitOfTime.SECONDS,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "weather_temp", "Outdoor Temperature",
                    lambda _, w: w.get("ambient_temp_f"),
                    SensorDeviceClass.TEMPERATURE, UnitOfTemperature.FAHRENHEIT,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "weather_wind", "Outdoor Wind Speed",
                    lambda _, w: w.get("wind_mph"),
                    SensorDeviceClass.WIND_SPEED, UnitOfSpeed.MILES_PER_HOUR,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "weather_humidity", "Outdoor Humidity",
                    lambda _, w: w.get("humidity_pct"),
                    SensorDeviceClass.HUMIDITY, PERCENTAGE,
                ),
                SmokerValueSensor(
                    coordinator, device_id, "weather_pressure", "Barometric Pressure",
                    lambda _, w: w.get("pressure_inhg"),
                    SensorDeviceClass.ATMOSPHERIC_PRESSURE, UnitOfPressure.INHG,
                ),
            ]
        )
        for idx in range(1, 5):
            entities.append(ProbeTempSensor(coordinator, device_id, idx))
            entities.append(ProbeEtaSensor(coordinator, device_id, idx))
            entities.append(ProbeFinishSensor(coordinator, device_id, idx))

    async_add_entities(entities)


class SmokerValueSensor(HearthBridgeEntity, SensorEntity):
    """Generic numeric telemetry sensor for a Masterbuilt smoker."""

    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(
        self,
        coordinator: HearthBridgeCoordinator,
        device_id: str,
        key: str,
        name: str,
        getter: Any,
        device_class: SensorDeviceClass | None,
        unit: str | None,
    ) -> None:
        super().__init__(coordinator, device_id)
        self._getter = getter
        self._attr_unique_id = f"{device_id}_{key}"
        self._attr_name = name
        self._attr_device_class = device_class
        self._attr_native_unit_of_measurement = unit

    @property
    def native_value(self) -> Any:
        data = self.coordinator.data or {}
        return self._getter(self._device, data.get("weather", {}))


class ProbeTempSensor(HearthBridgeEntity, SensorEntity):
    """Meat probe internal temperature sensor."""

    _attr_device_class = SensorDeviceClass.TEMPERATURE
    _attr_native_unit_of_measurement = UnitOfTemperature.FAHRENHEIT
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str, idx: int) -> None:
        super().__init__(coordinator, device_id)
        self._idx = idx
        self._attr_unique_id = f"{device_id}_probe_{idx}_temp"
        self._attr_name = f"Probe {idx} Temperature"

    @property
    def native_value(self) -> float | None:
        for p in self._device.get("probes", []):
            if p["id"] == self._idx and p.get("connected"):
                return p.get("temp_f")
        return None


class ProbeEtaSensor(HearthBridgeEntity, SensorEntity):
    """Learned estimated remaining minutes for a meat probe."""

    _attr_device_class = SensorDeviceClass.DURATION
    _attr_native_unit_of_measurement = UnitOfTime.MINUTES

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str, idx: int) -> None:
        super().__init__(coordinator, device_id)
        self._idx = idx
        self._attr_unique_id = f"{device_id}_probe_{idx}_eta_min"
        self._attr_name = f"Probe {idx} ETA Remaining"

    @property
    def native_value(self) -> int | None:
        eta = self._device.get("eta", {}).get(self._idx)
        return eta.get("remaining_min") if eta else None


class ProbeFinishSensor(HearthBridgeEntity, SensorEntity):
    """Predicted finish timestamp for a meat probe."""

    _attr_device_class = SensorDeviceClass.TIMESTAMP

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str, idx: int) -> None:
        super().__init__(coordinator, device_id)
        self._idx = idx
        self._attr_unique_id = f"{device_id}_probe_{idx}_finish"
        self._attr_name = f"Probe {idx} Predicted Finish"

    @property
    def native_value(self) -> datetime | None:
        eta = self._device.get("eta", {}).get(self._idx)
        iso = eta.get("estimated_finish_iso") if eta else None
        if not iso:
            return None
        return datetime.fromisoformat(iso)
