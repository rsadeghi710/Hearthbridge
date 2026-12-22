"""Shared entity base exposing native Home Assistant DeviceInfo for every smoker."""
from __future__ import annotations

from typing import Any

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import HearthBridgeCoordinator


class HearthBridgeEntity(CoordinatorEntity[HearthBridgeCoordinator]):
    """Base entity bound to a specific Masterbuilt smoker device."""

    _attr_has_entity_name = True

    def __init__(self, coordinator: HearthBridgeCoordinator, device_id: str) -> None:
        super().__init__(coordinator)
        self._device_id = device_id

    @property
    def _device(self) -> dict[str, Any]:
        return (self.coordinator.data or {}).get("devices", {}).get(self._device_id, {})

    @property
    def device_info(self) -> DeviceInfo:
        dev = self._device
        return DeviceInfo(
            identifiers={(DOMAIN, self._device_id)},
            name=dev.get("name", "Masterbuilt Smoker"),
            manufacturer="Masterbuilt",
            model=dev.get("model", "Masterbuilt WiFi"),
            serial_number=dev.get("serial", self._device_id),
            sw_version=dev.get("firmware", "unknown"),
        )
