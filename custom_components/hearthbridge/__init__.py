"""The HearthBridge Masterbuilt WiFi integration."""
from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import MasterbuiltApiClient
from .const import (
    CONF_CLASSIC_MES,
    CONF_EMAIL,
    CONF_PASSWORD,
    CONF_REGION,
    CONF_SAFETY_LOCK,
    DEFAULT_CLASSIC_MES,
    DEFAULT_REGION,
    DEFAULT_SAFETY_LOCK,
    DOMAIN,
    PLATFORMS,
)
from .coordinator import HearthBridgeCoordinator


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up HearthBridge from a config entry."""
    session = async_get_clientsession(hass)
    client = MasterbuiltApiClient(
        session=session,
        email=entry.data[CONF_EMAIL],
        password=entry.data[CONF_PASSWORD],
        region=entry.data.get(CONF_REGION, DEFAULT_REGION),
        enable_classic_mes=entry.data.get(CONF_CLASSIC_MES, DEFAULT_CLASSIC_MES),
        safety_lock_power_on=entry.options.get(
            CONF_SAFETY_LOCK, entry.data.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK)
        ),
    )

    coordinator = HearthBridgeCoordinator(hass, entry, client)
    await coordinator.async_init_storage()
    await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    if not hass.services.has_service(DOMAIN, "export_history"):
        async def _handle_export(call: ServiceCall) -> None:
            fmt = str(call.data.get("format", "csv")).lower()
            path = await hass.async_add_executor_job(coordinator.storage.export_history, fmt)
            hass.components.persistent_notification.async_create(
                f"Exported HearthBridge history to `{path}`.",
                title="HearthBridge Export Complete",
                notification_id="hearthbridge_export",
            )

        hass.services.async_register(DOMAIN, "export_history", _handle_export)

    if not hass.services.has_service(DOMAIN, "log_cook_event"):
        async def _handle_log_event(call: ServiceCall) -> None:
            did = str(call.data.get("device_id", "all"))
            ev_type = str(call.data.get("event_type", "note"))
            label = str(call.data.get("label", "Event"))
            await hass.async_add_executor_job(
                coordinator.storage.log_event, did, ev_type, label
            )

        hass.services.async_register(DOMAIN, "log_cook_event", _handle_log_event)

    entry.async_on_unload(entry.add_update_listener(_async_reload_entry))
    return True


async def _async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a HearthBridge config entry."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        hass.data.get(DOMAIN, {}).pop(entry.entry_id, None)
    return unload_ok
