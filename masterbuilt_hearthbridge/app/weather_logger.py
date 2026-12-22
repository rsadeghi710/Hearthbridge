"""Keyless Open-Meteo weather snapshot logger for cook correlation."""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

import aiohttp

LOG = logging.getLogger("hearthbridge.weather")

ENDPOINT = "https://api.open-meteo.com/v1/forecast"


class OpenMeteoWeatherLogger:
    def __init__(self, lat: float, lon: float, enabled: bool = True) -> None:
        self.lat = lat
        self.lon = lon
        self.enabled = enabled

    async def fetch_current(self) -> dict[str, Any]:
        if not self.enabled:
            return {}
        params = {
            "latitude": self.lat,
            "longitude": self.lon,
            "current": ",".join([
                "temperature_2m",
                "apparent_temperature",
                "relative_humidity_2m",
                "precipitation",
                "pressure_msl",
                "wind_speed_10m",
                "wind_gusts_10m",
                "weather_code",
            ]),
            "temperature_unit": "fahrenheit",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
        }
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as session:
                async with session.get(ENDPOINT, params=params) as resp:
                    resp.raise_for_status()
                    cur = (await resp.json()).get("current", {})
                    pressure_hpa = float(cur.get("pressure_msl", 1013.25))
                    return {
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "ambient_temp_f": float(cur.get("temperature_2m", 65.0)),
                        "feels_like_f": float(cur.get("apparent_temperature", 65.0)),
                        "humidity_pct": int(cur.get("relative_humidity_2m", 50)),
                        "wind_mph": float(cur.get("wind_speed_10m", 0.0)),
                        "wind_gust_mph": float(cur.get("wind_gusts_10m", 0.0)),
                        "pressure_inhg": round(pressure_hpa * 0.02953, 2),
                        "precip_in": float(cur.get("precipitation", 0.0)),
                        "weather_code": int(cur.get("weather_code", 0)),
                    }
        except Exception as exc:
            LOG.warning("Weather snapshot fetch failed: %s", exc)
            return {}
