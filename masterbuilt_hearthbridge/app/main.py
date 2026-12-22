"""HearthBridge — Native Home Assistant Add-on Entrypoint."""
from __future__ import annotations

import asyncio
import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from aiohttp import web

from .alerts import AlertEngine
from .database import CookDatabase
from .eta_learner import EtaLearner
from .ha_mqtt import HomeAssistantMqttBridge
from .masterbuilt_client import UnifiedMasterbuiltClient
from .weather_logger import OpenMeteoWeatherLogger

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
LOG = logging.getLogger("hearthbridge")

STATIC_DIR = Path(__file__).resolve().parent / "static"


class HearthBridgeService:
    def __init__(self, options: dict[str, Any]) -> None:
        self.options = options
        self.data_dir = Path(os.environ.get("DATA_DIR", "/data"))
        self.db = CookDatabase(self.data_dir / "hearthbridge.db")
        self.weather = OpenMeteoWeatherLogger(
            lat=float(options.get("weather_latitude", 30.2672)),
            lon=float(options.get("weather_longitude", -97.7431)),
            enabled=bool(options.get("weather_enabled", True)),
        )
        self.eta = EtaLearner(self.db)
        self.alerts = AlertEngine(options)
        self.client = UnifiedMasterbuiltClient(options)
        self.mqtt = HomeAssistantMqttBridge(options)
        self._stop = asyncio.Event()
        self._tasks: list[asyncio.Task[Any]] = []
        self.latest_weather: dict[str, Any] = {}
        self.latest_devices: dict[str, dict[str, Any]] = {}

    async def start(self) -> None:
        log_level = str(self.options.get("log_level", "info")).upper()
        logging.getLogger().setLevel(getattr(logging, log_level, logging.INFO))

        await self.db.open()
        await self.mqtt.connect()
        await self.client.authenticate()

        if self.options.get("cloud_history_backfill", True):
            await self._backfill_cloud_sessions()

        self._tasks = [
            asyncio.create_task(self._telemetry_loop(), name="telemetry"),
            asyncio.create_task(self._weather_loop(), name="weather"),
        ]

    async def stop(self) -> None:
        self._stop.set()
        for task in self._tasks:
            task.cancel()
        await self.client.close()
        await self.mqtt.disconnect()
        await self.db.close()

    async def _backfill_cloud_sessions(self) -> None:
        try:
            sessions = await self.client.fetch_cloud_history(limit=25)
            for session in sessions:
                await self.db.upsert_cloud_session(session)
            rows = await self.db.export_json()
            self.eta.refit(rows)
            LOG.info("Backfilled %d cloud sessions into SQLite", len(sessions))
        except Exception as exc:
            LOG.warning("Cloud history backfill skipped: %s", exc)

    async def _weather_loop(self) -> None:
        interval = max(5, int(self.options.get("weather_poll_minutes", 15))) * 60
        while not self._stop.is_set():
            snap = await self.weather.fetch_current()
            if snap:
                self.latest_weather = snap
                await self.mqtt.publish_weather(snap)
            await asyncio.sleep(interval)

    async def _telemetry_loop(self) -> None:
        interval = max(5, int(self.options.get("poll_interval_sec", 10)))
        while not self._stop.is_set():
            devices = await self.client.poll_all_devices()
            for dev in devices:
                did = dev["id"]
                self.latest_devices[did] = dev
                await self.db.record_telemetry(dev, self.latest_weather)

                predictions = {}
                for probe in dev.get("probes", []):
                    if probe.get("connected") and probe.get("target_temp_f", 0) > 0:
                        predictions[probe["id"]] = self.eta.predict(
                            probe=probe,
                            pit_temp_f=dev["pit_temp_f"],
                            weather=self.latest_weather,
                        )
                dev["eta"] = predictions

                await self.mqtt.publish_device_state(dev)
                triggered = self.alerts.evaluate(dev)
                for alert in triggered:
                    await self.alerts.dispatch_ha_notify(alert)

            await asyncio.sleep(interval)


def build_web_app(service: HearthBridgeService) -> web.Application:
    app = web.Application()

    async def handle_index(_: web.Request) -> web.Response:
        index_path = STATIC_DIR / "index.html"
        if index_path.exists():
            return web.FileResponse(index_path)
        return web.Response(text="HearthBridge add-on is running.", content_type="text/plain")

    async def handle_health(_: web.Request) -> web.Response:
        return web.json_response({"ok": True, "ts": datetime.now(timezone.utc).isoformat()})

    async def handle_state(_: web.Request) -> web.Response:
        return web.json_response({
            "devices": list(service.latest_devices.values()),
            "weather": service.latest_weather,
            "learned_stats": service.eta.summary(),
            "temp_unit": service.options.get("temp_unit", "F"),
        })

    async def handle_command(req: web.Request) -> web.Response:
        device_id = req.match_info["device_id"]
        body = await req.json()
        action = body.get("action")
        if action == "power_on" and service.options.get("safety_lock_remote_power_on", True):
            return web.json_response(
                {"error": "Remote power-on disabled by safety_lock_remote_power_on"},
                status=403,
            )
        result = await service.client.send_command(device_id, body)
        return web.json_response(result)

    async def handle_export(req: web.Request) -> web.Response:
        fmt = req.query.get("format", "csv").lower()
        if fmt == "json":
            data = await service.db.export_json()
            return web.Response(
                text=json.dumps(data, indent=2),
                content_type="application/json",
                headers={"Content-Disposition": 'attachment; filename="hearthbridge_cooks.json"'},
            )
        csv_text = await service.db.export_csv()
        return web.Response(
            text=csv_text,
            content_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="hearthbridge_telemetry.csv"'},
        )

    app.router.add_get("/", handle_index)
    app.router.add_get("/api/health", handle_health)
    app.router.add_get("/api/state", handle_state)
    app.router.add_post("/api/devices/{device_id}/command", handle_command)
    app.router.add_get("/api/export", handle_export)
    return app


async def main() -> None:
    opts_path = Path(os.environ.get("HEARTHBRIDGE_OPTIONS", "/data/options.json"))
    options = json.loads(opts_path.read_text(encoding="utf-8"))
    service = HearthBridgeService(options)
    await service.start()

    app = build_web_app(service)
    runner = web.AppRunner(app)
    await runner.setup()
    port = int(os.environ.get("HEARTHBRIDGE_PORT", "8099"))
    site = web.TCPSite(runner, "0.0.0.0", port)
    await site.start()
    LOG.info("HearthBridge Ingress API listening on :%d", port)

    try:
        while True:
            await asyncio.sleep(3600)
    finally:
        await runner.cleanup()
        await service.stop()


if __name__ == "__main__":
    asyncio.run(main())
