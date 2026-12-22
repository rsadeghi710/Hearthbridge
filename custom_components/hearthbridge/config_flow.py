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
    AUTH_MODE_CLOUD,
    AUTH_MODE_TOKEN,
    CAS_BASE_URLS,
    CONF_ACCESS_TOKEN,
    CONF_API_BASE_URL,
    CONF_AUTH_MODE,
    CONF_AUTH_PATH,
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
    DEFAULT_AUTH_PATH,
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
        if user_input is not None:
            if user_input.get(CONF_AUTH_MODE) == AUTH_MODE_TOKEN:
                return await self.async_step_token()
            return await self.async_step_cloud()

        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_AUTH_MODE, default=AUTH_MODE_CLOUD): vol.In(
                        {
                            AUTH_MODE_CLOUD: "Masterbuilt Cloud Account (Email & Password)",
                            AUTH_MODE_TOKEN: "Existing Bearer Token / Custom Cloud Bridge URL",
                        }
                    )
                }
            ),
        )

    async def async_step_cloud(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        errors: dict[str, str] = {}
        placeholders: dict[str, str] = {"detail": ""}

        if user_input is not None:
            email = user_input[CONF_EMAIL].strip()
            region = user_input[CONF_REGION]
            base_url = user_input.get(CONF_API_BASE_URL, "").strip() or CAS_BASE_URLS[region]
            auth_path = user_input.get(CONF_AUTH_PATH, DEFAULT_AUTH_PATH).strip() or DEFAULT_AUTH_PATH

            unique_id = f"{region}:{email.lower()}"
            await self.async_set_unique_id(unique_id)
            self._abort_if_unique_id_configured()

            session = async_get_clientsession(self.hass)
            client = MasterbuiltApiClient(
                session=session,
                email=email,
                password=user_input[CONF_PASSWORD],
                region=region,
                api_base_url=base_url,
                auth_path=auth_path,
                enable_classic_mes=user_input.get(CONF_CLASSIC_MES, DEFAULT_CLASSIC_MES),
                safety_lock_power_on=user_input.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK),
            )
            try:
                await client.async_authenticate()
            except HearthBridgeAuthError as err:
                errors["base"] = "route_not_found" if err.status == 404 else "invalid_auth"
                placeholders["detail"] = str(err)
            except HearthBridgeConnectionError as err:
                errors["base"] = "cannot_connect"
                placeholders["detail"] = str(err)
            else:
                return self.async_create_entry(
                    title=f"Masterbuilt ({email})",
                    data={
                        **user_input,
                        CONF_AUTH_MODE: AUTH_MODE_CLOUD,
                        CONF_EMAIL: email,
                        CONF_API_BASE_URL: base_url,
                        CONF_AUTH_PATH: auth_path,
                    },
                )

        schema = vol.Schema(
            {
                vol.Required(CONF_EMAIL): str,
                vol.Required(CONF_PASSWORD): str,
                vol.Required(CONF_REGION, default=DEFAULT_REGION): vol.In(["us", "eu", "au"]),
                vol.Optional(CONF_API_BASE_URL, default=""): str,
                vol.Optional(CONF_AUTH_PATH, default=DEFAULT_AUTH_PATH): str,
                vol.Optional(CONF_TEMP_UNIT, default=DEFAULT_TEMP_UNIT): vol.In(["F", "C"]),
                vol.Optional(CONF_WEATHER_ENABLED, default=DEFAULT_WEATHER_ENABLED): bool,
                vol.Optional(CONF_CLASSIC_MES, default=DEFAULT_CLASSIC_MES): bool,
                vol.Optional(CONF_SAFETY_LOCK, default=DEFAULT_SAFETY_LOCK): bool,
            }
        )
        return self.async_show_form(
            step_id="cloud",
            data_schema=schema,
            errors=errors,
            description_placeholders=placeholders,
        )

    async def async_step_token(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        errors: dict[str, str] = {}
        placeholders: dict[str, str] = {"detail": ""}

        if user_input is not None:
            base_url = user_input[CONF_API_BASE_URL].strip().rstrip("/")
            token = user_input[CONF_ACCESS_TOKEN].strip()
            session = async_get_clientsession(self.hass)
            client = MasterbuiltApiClient(
                session=session,
                api_base_url=base_url,
                access_token=token,
                enable_classic_mes=user_input.get(CONF_CLASSIC_MES, DEFAULT_CLASSIC_MES),
                safety_lock_power_on=user_input.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK),
            )
            try:
                await client.async_get_devices()
            except HearthBridgeConnectionError as err:
                errors["base"] = "cannot_connect"
                placeholders["detail"] = str(err)
            else:
                return self.async_create_entry(
                    title=f"Masterbuilt ({base_url})",
                    data={
                        **user_input,
                        CONF_AUTH_MODE: AUTH_MODE_TOKEN,
                        CONF_EMAIL: "token-mode",
                        CONF_PASSWORD: "",
                        CONF_REGION: DEFAULT_REGION,
                        CONF_API_BASE_URL: base_url,
                        CONF_ACCESS_TOKEN: token,
                    },
                )

        schema = vol.Schema(
            {
                vol.Required(CONF_API_BASE_URL, default=CAS_BASE_URLS["us"]): str,
                vol.Required(CONF_ACCESS_TOKEN): str,
                vol.Optional(CONF_TEMP_UNIT, default=DEFAULT_TEMP_UNIT): vol.In(["F", "C"]),
                vol.Optional(CONF_WEATHER_ENABLED, default=DEFAULT_WEATHER_ENABLED): bool,
                vol.Optional(CONF_SAFETY_LOCK, default=DEFAULT_SAFETY_LOCK): bool,
            }
        )
        return self.async_show_form(
            step_id="token",
            data_schema=schema,
            errors=errors,
            description_placeholders=placeholders,
        )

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
