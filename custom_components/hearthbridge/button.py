"""Button platform for exporting history + weather and logging cook events."""
from __future__ import annotations

from homeassistant.components.button import ButtonEntity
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
    entities: list[ButtonEntity] = []
    for device_id in (coordinator.data or {}).get("devices", {}):
        entities.extend(
            [
                ExportHistoryButton(coordinator, device_id, "csv", "Export CSV + Weather"),
                ExportHistoryButton(coordinator, device_id, "json", "Export JSON Archive"),
                LogEventButton(coordinator, device_id, "spritz", "Log Spritz"),
                LogEventButton(coordinator, device_id, "fuel", "Log Hopper Refill"),
            ]
        )
    async_add_entities(entities)


class ExportHistoryButton(HearthBridgeEntity, ButtonEntity):
    """Writes telemetry + weather export to /config/www/hearthbridge/."""

    def __init__(
        self, coordinator: HearthBridgeCoordinator, device_id: str, fmt: str, label: str
    ) -> None:
        super().__init__(coordinator, device_id)
        self._fmt = fmt
        self._attr_unique_id = f"{device_id}_export_{fmt}"
        self._attr_name = label

    async def async_press(self) -> None:
        path = await self.hass.async_add_executor_job(
            self.coordinator.storage.export_history, self._fmt
        )
        self.hass.components.persistent_notification.async_create(
            f"Saved export to `{path}`.",
            title="HearthBridge Export Complete",
            notification_id="hearthbridge_export",
        )


class LogEventButton(HearthBridgeEntity, ButtonEntity):
    """Records a cook event tag for future ETA learning."""

    def __init__(
        self, coordinator: HearthBridgeCoordinator, device_id: str, ev_type: str, label: str
    ) -> None:
        super().__init__(coordinator, device_id)
        self._ev_type = ev_type
        self._label = label
        self._attr_unique_id = f"{device_id}_event_{ev_type}"
        self._attr_name = label

    async def async_press(self) -> None:
        await self.hass.async_add_executor_job(
            self.coordinator.storage.log_event,
            self._device_id,
            self._ev_type,
            self._label,
        )
