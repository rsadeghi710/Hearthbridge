"""UI Config Flow and Options Flow for HearthBridge."""
from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.data_entry_flow import FlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import (
    HearthBridgeAuthError,
    HearthBridgeConnectionError,
    MasterbuiltApiClient,
)
from .const import (
    CONF_CLASSIC_MES,
    CONF_EMAIL,
    CONF_LATITUDE,
    CONF_LONGITUDE,
    CONF_PASSWORD,
    CONF_PIT_DROP_DELTA,
    CONF_PIT_SPIKE_DELTA,
    CONF_POLL_INTERVAL,
    CONF_REGION,
    CONF_SAFETY_LOCK,
    CONF_STALE_THRESHOLD,
    CONF_TEMP_UNIT,
    CONF_WEATHER_ENABLED,
    DEFAULT_CLASSIC_MES,
    DEFAULT_PIT_DROP_DELTA,
    DEFAULT_PIT_SPIKE_DELTA,
    DEFAULT_POLL_INTERVAL,
    DEFAULT_REGION,
    DEFAULT_SAFETY_LOCK,
    DEFAULT_STALE_THRESHOLD,
    DEFAULT_TEMP_UNIT,
    DEFAULT_WEATHER_ENABLED,
    DOMAIN,
)


class HearthBridgeConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow for HearthBridge Masterbuilt WiFi."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        errors: dict[str, str] = {}

        if user_input is not None:
            unique_id = f"{user_input[CONF_REGION]}:{user_input[CONF_EMAIL].strip().lower()}"
            await self.async_set_unique_id(unique_id)
            self._abort_if_unique_id_configured()

            session = async_get_clientsession(self.hass)
            client = MasterbuiltApiClient(
                session=session,
                email=user_input[CONF_EMAIL].strip(),
                password=user_input[CONF_PASSWORD],
                region=user_input[CONF_REGION],
                enable_classic_mes=user_input.get(CONF_CLASSIC_MES, DEFAULT_CLASSIC_MES),
                safety_lock_power_on=user_input.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK),
            )
            try:
                await client.async_authenticate()
            except HearthBridgeAuthError:
                errors["base"] = "invalid_auth"
            except HearthBridgeConnectionError:
                errors["base"] = "cannot_connect"
            else:
                return self.async_create_entry(
                    title=f"Masterbuilt ({user_input[CONF_EMAIL].strip()})",
                    data=user_input,
                )

        schema = vol.Schema(
            {
                vol.Required(CONF_EMAIL): str,
                vol.Required(CONF_PASSWORD): str,
                vol.Required(CONF_REGION, default=DEFAULT_REGION): vol.In(["us", "eu", "au"]),
                vol.Optional(CONF_TEMP_UNIT, default=DEFAULT_TEMP_UNIT): vol.In(["F", "C"]),
                vol.Optional(CONF_WEATHER_ENABLED, default=DEFAULT_WEATHER_ENABLED): bool,
                vol.Optional(CONF_CLASSIC_MES, default=DEFAULT_CLASSIC_MES): bool,
                vol.Optional(CONF_SAFETY_LOCK, default=DEFAULT_SAFETY_LOCK): bool,
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    @staticmethod
    @callback
    def async_get_options_flow(
        config_entry: config_entries.ConfigEntry,
    ) -> HearthBridgeOptionsFlow:
        return HearthBridgeOptionsFlow(config_entry)


class HearthBridgeOptionsFlow(config_entries.OptionsFlow):
    """Handle HearthBridge options."""

    def __init__(self, config_entry: config_entries.ConfigEntry) -> None:
        self._entry = config_entry

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        if user_input is not None:
            return self.async_create_entry(title="", data=user_input)

        opts = self._entry.options
        schema = vol.Schema(
            {
                vol.Optional(
                    CONF_POLL_INTERVAL,
                    default=opts.get(CONF_POLL_INTERVAL, DEFAULT_POLL_INTERVAL),
                ): vol.All(int, vol.Range(min=10, max=120)),
                vol.Optional(
                    CONF_STALE_THRESHOLD,
                    default=opts.get(CONF_STALE_THRESHOLD, DEFAULT_STALE_THRESHOLD),
                ): vol.All(int, vol.Range(min=60, max=900)),
                vol.Optional(
                    CONF_PIT_DROP_DELTA,
                    default=opts.get(CONF_PIT_DROP_DELTA, DEFAULT_PIT_DROP_DELTA),
                ): vol.All(int, vol.Range(min=5, max=100)),
                vol.Optional(
                    CONF_PIT_SPIKE_DELTA,
                    default=opts.get(CONF_PIT_SPIKE_DELTA, DEFAULT_PIT_SPIKE_DELTA),
                ): vol.All(int, vol.Range(min=5, max=150)),
                vol.Optional(
                    CONF_WEATHER_ENABLED,
                    default=opts.get(
                        CONF_WEATHER_ENABLED,
                        self._entry.data.get(CONF_WEATHER_ENABLED, DEFAULT_WEATHER_ENABLED),
                    ),
                ): bool,
                vol.Optional(
                    CONF_LATITUDE,
                    default=opts.get(CONF_LATITUDE, self.hass.config.latitude),
                ): vol.Coerce(float),
                vol.Optional(
                    CONF_LONGITUDE,
                    default=opts.get(CONF_LONGITUDE, self.hass.config.longitude),
                ): vol.Coerce(float),
                vol.Optional(
                    CONF_SAFETY_LOCK,
                    default=opts.get(
                        CONF_SAFETY_LOCK,
                        self._entry.data.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK),
                    ),
                ): bool,
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)
