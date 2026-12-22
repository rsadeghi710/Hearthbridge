"""UI Config Flow with 2-step passwordless Email 2FA/OTP and Reauth support."""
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
    AUTH_MODE_EMAIL_OTP,
    AUTH_MODE_PASSWORD,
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
    CONF_OTP_CODE,
    CONF_OTP_REQUEST_PATH,
    CONF_OTP_VERIFY_PATH,
    CONF_PASSWORD,
    CONF_PIT_DROP_DELTA,
    CONF_PIT_SPIKE_DELTA,
    CONF_POLL_INTERVAL,
    CONF_REFRESH_PATH,
    CONF_REFRESH_TOKEN,
    CONF_REGION,
    CONF_SAFETY_LOCK,
    CONF_STALE_THRESHOLD,
    CONF_TEMP_UNIT,
    CONF_WEATHER_ENABLED,
    DEFAULT_AUTH_PATH,
    DEFAULT_CLASSIC_MES,
    DEFAULT_OTP_REQUEST_PATH,
    DEFAULT_OTP_VERIFY_PATH,
    DEFAULT_PIT_DROP_DELTA,
    DEFAULT_PIT_SPIKE_DELTA,
    DEFAULT_POLL_INTERVAL,
    DEFAULT_REFRESH_PATH,
    DEFAULT_REGION,
    DEFAULT_SAFETY_LOCK,
    DEFAULT_STALE_THRESHOLD,
    DEFAULT_TEMP_UNIT,
    DEFAULT_WEATHER_ENABLED,
    DOMAIN,
)


class HearthBridgeConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle setup and reauthentication flows for HearthBridge."""

    VERSION = 1

    def __init__(self) -> None:
        self._pending: dict[str, Any] = {}
        self._otp_session: str | None = None
        self._reauth_entry: config_entries.ConfigEntry | None = None

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        if user_input is not None:
            mode = user_input.get(CONF_AUTH_MODE)
            if mode == AUTH_MODE_TOKEN:
                return await self.async_step_token()
            if mode == AUTH_MODE_PASSWORD:
                return await self.async_step_password()
            return await self.async_step_email_otp()

        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_AUTH_MODE, default=AUTH_MODE_EMAIL_OTP): vol.In(
                        {
                            AUTH_MODE_EMAIL_OTP: "Masterbuilt Email Verification Code (2FA, no password)",
                            AUTH_MODE_TOKEN: "Existing Bearer Token / Bridge URL",
                            AUTH_MODE_PASSWORD: "Legacy Classic Email & Password",
                        }
                    )
                }
            ),
        )

    async def async_step_email_otp(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Step 1 of passwordless login: send 2FA verification code to email."""
        errors: dict[str, str] = {}
        placeholders: dict[str, str] = {"detail": ""}

        if user_input is not None:
            email = user_input[CONF_EMAIL].strip()
            region = user_input[CONF_REGION]
            base_url = user_input.get(CONF_API_BASE_URL, "").strip() or CAS_BASE_URLS[region]
            req_path = user_input.get(CONF_OTP_REQUEST_PATH, DEFAULT_OTP_REQUEST_PATH).strip() or DEFAULT_OTP_REQUEST_PATH
            ver_path = user_input.get(CONF_OTP_VERIFY_PATH, DEFAULT_OTP_VERIFY_PATH).strip() or DEFAULT_OTP_VERIFY_PATH
            ref_path = user_input.get(CONF_REFRESH_PATH, DEFAULT_REFRESH_PATH).strip() or DEFAULT_REFRESH_PATH

            if not self._reauth_entry:
                await self.async_set_unique_id(f"{region}:{email.lower()}")
                self._abort_if_unique_id_configured()

            session = async_get_clientsession(self.hass)
            client = MasterbuiltApiClient(
                session=session,
                email=email,
                region=region,
                api_base_url=base_url,
                otp_request_path=req_path,
                otp_verify_path=ver_path,
                refresh_path=ref_path,
                enable_classic_mes=user_input.get(CONF_CLASSIC_MES, DEFAULT_CLASSIC_MES),
                safety_lock_power_on=user_input.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK),
            )
            try:
                self._otp_session = await client.async_request_email_otp(email)
            except HearthBridgeAuthError as err:
                errors["base"] = "route_not_found" if err.status == 404 else "invalid_auth"
                placeholders["detail"] = str(err)
            except HearthBridgeConnectionError as err:
                errors["base"] = "cannot_connect"
                placeholders["detail"] = str(err)
            else:
                self._pending = {
                    **user_input,
                    CONF_AUTH_MODE: AUTH_MODE_EMAIL_OTP,
                    CONF_EMAIL: email,
                    CONF_REGION: region,
                    CONF_API_BASE_URL: base_url,
                    CONF_OTP_REQUEST_PATH: req_path,
                    CONF_OTP_VERIFY_PATH: ver_path,
                    CONF_REFRESH_PATH: ref_path,
                }
                return await self.async_step_verify_otp()

        default_email = (
            self._reauth_entry.data.get(CONF_EMAIL, "") if self._reauth_entry else ""
        )
        schema = vol.Schema(
            {
                vol.Required(CONF_EMAIL, default=default_email): str,
                vol.Required(CONF_REGION, default=DEFAULT_REGION): vol.In(["us", "eu", "au"]),
                vol.Optional(CONF_API_BASE_URL, default=""): str,
                vol.Optional(CONF_OTP_REQUEST_PATH, default=DEFAULT_OTP_REQUEST_PATH): str,
                vol.Optional(CONF_OTP_VERIFY_PATH, default=DEFAULT_OTP_VERIFY_PATH): str,
                vol.Optional(CONF_TEMP_UNIT, default=DEFAULT_TEMP_UNIT): vol.In(["F", "C"]),
                vol.Optional(CONF_WEATHER_ENABLED, default=DEFAULT_WEATHER_ENABLED): bool,
                vol.Optional(CONF_CLASSIC_MES, default=DEFAULT_CLASSIC_MES): bool,
                vol.Optional(CONF_SAFETY_LOCK, default=DEFAULT_SAFETY_LOCK): bool,
            }
        )
        return self.async_show_form(
            step_id="email_otp",
            data_schema=schema,
            errors=errors,
            description_placeholders=placeholders,
        )

    async def async_step_verify_otp(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        """Step 2 of passwordless login: submit the emailed 2FA code."""
        errors: dict[str, str] = {}
        email = self._pending.get(CONF_EMAIL, "")
        placeholders: dict[str, str] = {"email": email, "detail": ""}

        if user_input is not None:
            code = user_input[CONF_OTP_CODE].strip()
            session = async_get_clientsession(self.hass)
            client = MasterbuiltApiClient(
                session=session,
                email=email,
                region=self._pending.get(CONF_REGION, DEFAULT_REGION),
                api_base_url=self._pending.get(CONF_API_BASE_URL),
                otp_request_path=self._pending.get(CONF_OTP_REQUEST_PATH, DEFAULT_OTP_REQUEST_PATH),
                otp_verify_path=self._pending.get(CONF_OTP_VERIFY_PATH, DEFAULT_OTP_VERIFY_PATH),
                refresh_path=self._pending.get(CONF_REFRESH_PATH, DEFAULT_REFRESH_PATH),
            )
            try:
                tokens = await client.async_verify_email_otp(
                    email=email,
                    code=code,
                    session_token=self._otp_session,
                )
            except HearthBridgeAuthError as err:
                errors["base"] = "invalid_otp"
                placeholders["detail"] = str(err)
            except HearthBridgeConnectionError as err:
                errors["base"] = "cannot_connect"
                placeholders["detail"] = str(err)
            else:
                final_data = {
                    **self._pending,
                    CONF_ACCESS_TOKEN: tokens["access_token"],
                    CONF_REFRESH_TOKEN: tokens["refresh_token"],
                }
                if self._reauth_entry:
                    self.hass.config_entries.async_update_entry(
                        self._reauth_entry, data={**self._reauth_entry.data, **final_data}
                    )
                    await self.hass.config_entries.async_reload(self._reauth_entry.entry_id)
                    return self.async_abort(reason="reauth_successful")
                return self.async_create_entry(
                    title=f"Masterbuilt ({email})",
                    data=final_data,
                )

        return self.async_show_form(
            step_id="verify_otp",
            data_schema=vol.Schema({vol.Required(CONF_OTP_CODE): str}),
            errors=errors,
            description_placeholders=placeholders,
        )

    async def async_step_reauth(
        self, entry_data: dict[str, Any]
    ) -> FlowResult:
        """Trigger fresh email 2FA verification if session token expires."""
        self._reauth_entry = self.hass.config_entries.async_get_entry(
            self.context["entry_id"]
        )
        return await self.async_step_email_otp()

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
                refresh_token=user_input.get(CONF_REFRESH_TOKEN),
                safety_lock_power_on=user_input.get(CONF_SAFETY_LOCK, DEFAULT_SAFETY_LOCK),
            )
            try:
                await client.async_get_devices()
            except HearthBridgeAuthError as err:
                errors["base"] = "invalid_auth"
                placeholders["detail"] = str(err)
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
                        CONF_REGION: DEFAULT_REGION,
                        CONF_API_BASE_URL: base_url,
                        CONF_ACCESS_TOKEN: token,
                    },
                )

        schema = vol.Schema(
            {
                vol.Required(CONF_API_BASE_URL, default=CAS_BASE_URLS["us"]): str,
                vol.Required(CONF_ACCESS_TOKEN): str,
                vol.Optional(CONF_REFRESH_TOKEN, default=""): str,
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

    async def async_step_password(
        self, user_input: dict[str, Any] | None = None
    ) -> FlowResult:
        errors: dict[str, str] = {}
        placeholders: dict[str, str] = {"detail": ""}

        if user_input is not None:
            email = user_input[CONF_EMAIL].strip()
            region = user_input[CONF_REGION]
            base_url = user_input.get(CONF_API_BASE_URL, "").strip() or CAS_BASE_URLS[region]
            auth_path = user_input.get(CONF_AUTH_PATH, DEFAULT_AUTH_PATH).strip() or DEFAULT_AUTH_PATH
            await self.async_set_unique_id(f"{region}:{email.lower()}")
            self._abort_if_unique_id_configured()

            session = async_get_clientsession(self.hass)
            client = MasterbuiltApiClient(
                session=session,
                email=email,
                password=user_input[CONF_PASSWORD],
                region=region,
                api_base_url=base_url,
                auth_path=auth_path,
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
                        CONF_AUTH_MODE: AUTH_MODE_PASSWORD,
                        CONF_EMAIL: email,
                        CONF_API_BASE_URL: base_url,
                        CONF_AUTH_PATH: auth_path,
                        CONF_ACCESS_TOKEN: client.access_token,
                        CONF_REFRESH_TOKEN: client.refresh_token,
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
            step_id="password",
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
