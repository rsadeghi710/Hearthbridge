"""Constants for the HearthBridge Masterbuilt WiFi integration."""
from __future__ import annotations

DOMAIN = "hearthbridge"
PLATFORMS = ["sensor", "binary_sensor", "number", "switch", "button"]

CONF_AUTH_MODE = "auth_mode"
CONF_EMAIL = "email"
CONF_PASSWORD = "password"
CONF_REGION = "region"
CONF_API_BASE_URL = "api_base_url"
CONF_AUTH_PATH = "auth_path"
CONF_OTP_REQUEST_PATH = "otp_request_path"
CONF_OTP_VERIFY_PATH = "otp_verify_path"
CONF_REFRESH_PATH = "refresh_path"
CONF_OTP_CODE = "otp_code"
CONF_ACCESS_TOKEN = "access_token"
CONF_REFRESH_TOKEN = "refresh_token"
CONF_TEMP_UNIT = "temp_unit"
CONF_POLL_INTERVAL = "poll_interval_sec"
CONF_WEATHER_ENABLED = "weather_enabled"
CONF_LATITUDE = "latitude"
CONF_LONGITUDE = "longitude"
CONF_STALE_THRESHOLD = "stale_threshold_sec"
CONF_SAFETY_LOCK = "safety_lock_remote_power_on"
CONF_PIT_DROP_DELTA = "pit_drop_delta_f"
CONF_PIT_SPIKE_DELTA = "pit_spike_delta_f"
CONF_CLASSIC_MES = "enable_classic_mes"

AUTH_MODE_EMAIL_OTP = "email_otp"
AUTH_MODE_TOKEN = "token"
AUTH_MODE_PASSWORD = "password"

DEFAULT_AUTH_MODE = AUTH_MODE_EMAIL_OTP
DEFAULT_REGION = "us"
DEFAULT_API_BASE_URL = "https://cas.masterbuilt.com"
DEFAULT_OTP_REQUEST_PATH = "/v1/auth/otp/request"
DEFAULT_OTP_VERIFY_PATH = "/v1/auth/otp/verify"
DEFAULT_REFRESH_PATH = "/v1/auth/refresh"
DEFAULT_AUTH_PATH = "/v1/auth/login"
DEFAULT_TEMP_UNIT = "F"
DEFAULT_POLL_INTERVAL = 15
DEFAULT_WEATHER_ENABLED = True
DEFAULT_STALE_THRESHOLD = 180
DEFAULT_SAFETY_LOCK = True
DEFAULT_PIT_DROP_DELTA = 25
DEFAULT_PIT_SPIKE_DELTA = 35
DEFAULT_CLASSIC_MES = True

CAS_BASE_URLS = {
    "us": "https://cas.masterbuilt.com",
    "eu": "https://cas-eu.masterbuilt.com",
    "au": "https://cas-au.masterbuilt.com",
}

SUPPORTED_AWS_MODELS = {
    "MB20040220": "Gravity Series 560",
    "MB20041220": "Gravity Series 1050",
    "MB20040122": "Gravity Series 800",
    "MB20040624": "Gravity Series 600",
    "MB20041223": "Gravity Series XT",
    "MB20042424": "AutoIgnite Series 545",
    "MB20071324": "710 WiFi Digital Electric Smoker",
}

CLASSIC_MES_MODELS = {
    "MB20071117": "MES 130P / 140G WiFi",
    "MB20072918": "MES 340G / 440G WiFi",
}

BASE_RATES_HRS_PER_LB = {
    "brisket": 1.08,
    "pork_butt": 1.35,
    "pork_ribs": 1.45,
    "beef_ribs": 1.25,
    "chicken_whole": 0.72,
    "turkey_breast": 0.58,
    "tri_tip": 0.42,
    "salmon": 0.48,
    "custom": 0.95,
}

STALL_WINDOWS = {
    "brisket": (158, 174, 105),
    "pork_butt": (160, 175, 95),
    "pork_ribs": (162, 172, 42),
    "beef_ribs": (162, 176, 80),
}
