"""The HearthBridge Masterbuilt WiFi integration."""
from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import MasterbuiltApiClient
from .const import (
    CONF_ACCESS_TOKEN,
    CONF_API_BASE_URL,
    CONF_AUTH_PATH,
    CONF_CLASSIC_MES,
    CONF_EMAIL,
    CONF_OTP_REQUEST_PATH,
    CONF_OTP_VERIFY_PATH,
    CONF_PASSWORD,
    CONF_REFRESH_PATH,
    CONF_REFRESH_TOKEN,
    CONF_REGION,
    CONF_SAFETY_LOCK,
    DEFAULT_AUTH_PATH,
    DEFAULT_CLASSIC_MES,
    DEFAULT_OTP_REQUEST_PATH,
    DEFAULT_OTP_VERIFY_PATH,
    DEFAULT_REFRESH_PATH,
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
        email=entry.data.get(CONF_EMAIL, ""),
        password=entry.data.get(CONF_PASSWORD, ""),
        region=entry.data.get(CONF_REGION, DEFAULT_REGION),
        api_base_url=entry.data.get(CONF_API_BASE_URL),
        auth_path=entry.data.get(CONF_AUTH_PATH, DEFAULT_AUTH_PATH),
        otp_request_path=entry.data.get(CONF_OTP_REQUEST_PATH, DEFAULT_OTP_REQUEST_PATH),
        otp_verify_path=entry.data.get(CONF_OTP_VERIFY_PATH, DEFAULT_OTP_VERIFY_PATH),
        refresh_path=entry.data.get(CONF_REFRESH_PATH, DEFAULT_REFRESH_PATH),
        access_token=entry.data.get(CONF_ACCESS_TOKEN),
        refresh_token=entry.data.get(CONF_REFRESH_TOKEN),
        enable_classic_mes=entry.data.get(CONF_CLASSIC_MES, DEFAULT_CLASSIC_MES),
        safety_lock_power_on=entry.options.get(
            CONF_SAFETY_LOCK, entry.data.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK)
        ),
    )

    def _persist_tokens(access: str | None, refresh: str | None) -> None:
        hass.config_entries.async_update_entry(
            entry,
            data={
                **entry.data,
                CONF_ACCESS_TOKEN: access,
                CONF_REFRESH_TOKEN: refresh,
            },
        )

    client.on_token_update = _persist_tokens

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
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        hass.data.get(DOMAIN, {}).pop(entry.entry_id, None)
    return unload_ok
