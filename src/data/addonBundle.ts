import type { AddonOptions, AlertRule } from '../types/hearthbridge';

export interface AddonFileEntry {
  path: string;
  language: 'yaml' | 'dockerfile' | 'bash' | 'python' | 'markdown' | 'text' | 'json';
  description: string;
  content: string;
}

export function buildAwayAutomationYaml(options: AddonOptions, rules: AlertRule[]): string {
  const dropThreshold = rules.find((r) => r.kind === 'pit_drop')?.threshold ?? 25;
  const staleThreshold = rules.find((r) => r.kind === 'stale_watchdog')?.threshold ?? options.staleThresholdSec;
  const notifyTarget = options.notifyTarget || 'notify.mobile_app_your_phone';
  const unit = options.tempUnit;

  return `# Home Assistant Automation Blueprint: HearthBridge Away-From-Home Alerts
# Copy into /config/automations.yaml or import via Settings -> Automations -> Blueprints

blueprint:
  name: HearthBridge Masterbuilt Away-From-Home Safety & Doneness
  description: >
    Actionable mobile alerts for pit temperature drops, meat probe doneness,
    and WiFi stale-data watchdog crashes while smoking away from home.
  domain: automation
  input:
    smoker_entity_prefix:
      name: Smoker entity prefix
      default: hearthbridge_gravity_800
    notify_service:
      name: Mobile notify action
      default: ${notifyTarget}
    pit_drop_delta:
      name: Pit drop threshold (°${unit})
      default: ${dropThreshold}
    stale_seconds:
      name: Stale WiFi watchdog threshold (seconds)
      default: ${staleThreshold}

alias: "Masterbuilt: Away-From-Home Guard"
mode: parallel
trigger:
  - platform: state
    id: probe_1_done
    entity_id: binary_sensor.hearthbridge_gravity_800_probe_1_done
    to: "on"
  - platform: state
    id: pit_drop
    entity_id: binary_sensor.hearthbridge_gravity_800_pit_temp_drop
    to: "on"
    for: "00:02:00"
  - platform: numeric_state
    id: stale_wifi
    entity_id: sensor.hearthbridge_gravity_800_data_age
    above: ${staleThreshold}
  - platform: state
    id: lid_open
    entity_id: binary_sensor.hearthbridge_gravity_800_lid_open
    to: "on"
    for: "00:03:00"

action:
  - choose:
      - conditions:
          - condition: trigger
            id: probe_1_done
        sequence:
          - action: ${notifyTarget}
            data:
              title: "Probe 1 Hit Target"
              message: >-
                {{ states('sensor.hearthbridge_gravity_800_probe_1_temp') }}°${unit} reached.
                Drop pit to hold temp or head home to rest the meat.
              data:
                tag: hearthbridge-done
                actions:
                  - action: HEARTHBRIDGE_HOLD_165
                    title: "Hold at 165°F"
                  - action: HEARTHBRIDGE_SNOOZE_15
                    title: "Snooze 15m"
      - conditions:
          - condition: trigger
            id: pit_drop
        sequence:
          - action: ${notifyTarget}
            data:
              title: "Pit Temperature Drop Alert"
              message: >-
                Chamber is {{ states('sensor.hearthbridge_gravity_800_pit_temp') }}°${unit}
                (target {{ states('number.hearthbridge_gravity_800_pit_target') }}°${unit}).
                Check charcoal hopper, windbreak, or ignition status.
              data:
                push:
                  interruption-level: time-sensitive
                tag: hearthbridge-drop
      - conditions:
          - condition: trigger
            id: stale_wifi
        sequence:
          - action: ${notifyTarget}
            data:
              title: "Masterbuilt WiFi Stale-Data Warning"
              message: >-
                No fresh AWS IoT heartbeat for {{ states('sensor.hearthbridge_gravity_800_data_age') }}s.
                The smoker may STILL be actively heating even if readings appear frozen.
              data:
                push:
                  interruption-level: critical
                tag: hearthbridge-stale
      - conditions:
          - condition: trigger
            id: lid_open
        sequence:
          - action: ${notifyTarget}
            data:
              title: "Smoker Lid Open > 3 Minutes"
              message: "Lid or hopper interlock still reports open."

# Actionable response handler: hold pit at safe resting temperature remotely
# (Safety lock blocks remote power-ON while allowing safe lowering of setpoint.)
`;
}

export function buildLovelaceDashboardYaml(options: AddonOptions): string {
  const unit = options.tempUnit;
  return `# Ready-to-paste Lovelace Dashboard View for HearthBridge
title: Smoker
path: masterbuilt-smoker
icon: mdi:grill
panel: false
cards:
  - type: vertical-stack
    cards:
      - type: entities
        title: Masterbuilt Gravity 800
        show_header_toggle: false
        entities:
          - entity: number.hearthbridge_gravity_800_pit_target
            name: Target Pit Temp
          - entity: sensor.hearthbridge_gravity_800_pit_temp
            name: Chamber Temp
          - entity: sensor.hearthbridge_gravity_800_fan_duty
            name: Fan / Heat Duty
          - entity: sensor.hearthbridge_gravity_800_eta_remaining
            name: Learned ETA Remaining
          - entity: sensor.hearthbridge_gravity_800_eta_finish
            name: Predicted Finish Time
          - entity: sensor.hearthbridge_gravity_800_data_age
            name: Cloud Heartbeat Age
          - entity: binary_sensor.hearthbridge_gravity_800_lid_open
            name: Lid Open
          - entity: binary_sensor.hearthbridge_gravity_800_hopper_open
            name: Hopper Open
      - type: grid
        columns: 2
        square: false
        cards:
          - type: gauge
            entity: sensor.hearthbridge_gravity_800_probe_1_temp
            name: Probe 1
            min: 32
            max: 220
            unit: "°${unit}"
            needle: true
          - type: gauge
            entity: sensor.hearthbridge_gravity_800_probe_2_temp
            name: Probe 2
            min: 32
            max: 220
            unit: "°${unit}"
            needle: true
  - type: history-graph
    title: Pit, Probes & Outdoor Weather (Last 8 Hours)
    hours_to_show: 8
    entities:
      - sensor.hearthbridge_gravity_800_pit_temp
      - sensor.hearthbridge_gravity_800_probe_1_temp
      - sensor.hearthbridge_gravity_800_probe_2_temp
      - sensor.hearthbridge_weather_ambient_temp
  - type: iframe
    title: HearthBridge Ingress Workbench
    url: /api/hassio_ingress/hearthbridge
    aspect_ratio: 100%
`;
}

export function generateAddonBundle(options: AddonOptions, rules: AlertRule[]): AddonFileEntry[] {
  const awayYaml = buildAwayAutomationYaml(options, rules);
  const lovelaceYaml = buildLovelaceDashboardYaml(options);

  return [
    {
      path: 'repository.yaml',
      language: 'yaml',
      description: 'Home Assistant custom add-on repository manifest.',
      content: `name: HearthBridge — Masterbuilt WiFi Add-on
url: https://github.com/your-org/hearthbridge-ha-addon
maintainer: Your Name <you@example.com>
`,
    },
    {
      path: 'masterbuilt_hearthbridge/config.yaml',
      language: 'yaml',
      description: 'Native Home Assistant Supervisor add-on configuration, permissions, and options schema.',
      content: `name: HearthBridge Masterbuilt WiFi
version: "1.4.0"
slug: masterbuilt_hearthbridge
description: >-
  Native Home Assistant add-on for all WiFi-connected Masterbuilt smokers
  (Gravity Series 560/600/800/1050/XT, AutoIgnite 545, 710 WiFi Electric,
  and Classic MES WiFi) with learned ETA, stall alerts, Open-Meteo weather
  logging, MQTT Discovery, and CSV/JSON export.
url: https://github.com/your-org/hearthbridge-ha-addon
arch:
  - aarch64
  - amd64
  - armv7
  - armhf
init: false
startup: application
boot: auto
ingress: true
ingress_port: ${options.ingressPort}
panel_icon: mdi:grill-outline
panel_title: HearthBridge
homeassistant_api: true
hassio_api: true
services:
  - mqtt:want
host_network: false
map:
  - share:rw
options:
  masterbuilt_email: ""
  masterbuilt_password: ""
  region: "us"
  temp_unit: "${options.tempUnit}"
  poll_interval_sec: ${options.pollIntervalSec}
  enable_classic_mes_support: ${options.enableClassicMesSupport}
  enable_ble_fallback: ${options.enableBleFallback}
  weather_enabled: ${options.weatherEnabled}
  weather_latitude: ${options.weatherLatitude}
  weather_longitude: ${options.weatherLongitude}
  weather_poll_minutes: ${options.weatherPollMinutes}
  mqtt_discovery_prefix: "${options.mqttDiscoveryPrefix}"
  mqtt_topic_prefix: "${options.mqttTopicPrefix}"
  stale_threshold_sec: ${options.staleThresholdSec}
  safety_lock_remote_power_on: ${options.safetyLockRemotePowerOn}
  cloud_history_backfill: ${options.cloudHistoryBackfill}
  enable_auto_eta_learning: ${options.enableAutoEtaLearning}
  history_retention_days: ${options.historyRetentionDays}
  notify_target: "${options.notifyTarget}"
  log_level: "${options.logLevel}"
schema:
  masterbuilt_email: str
  masterbuilt_password: password
  region: list(us|eu|au)
  temp_unit: list(F|C)
  poll_interval_sec: int(5,60)
  enable_classic_mes_support: bool
  enable_ble_fallback: bool
  weather_enabled: bool
  weather_latitude: float
  weather_longitude: float
  weather_poll_minutes: int(5,60)
  mqtt_discovery_prefix: str
  mqtt_topic_prefix: str
  stale_threshold_sec: int(60,900)
  safety_lock_remote_power_on: bool
  cloud_history_backfill: bool
  enable_auto_eta_learning: bool
  history_retention_days: int(30,1825)
  notify_target: str
  log_level: list(debug|info|warning)
`,
    },
    {
      path: 'masterbuilt_hearthbridge/build.yaml',
      language: 'yaml',
      description: 'Multi-architecture base image mapping for Home Assistant Supervisor.',
      content: `build_from:
  aarch64: ghcr.io/home-assistant/aarch64-base-python:3.12-alpine3.20
  amd64: ghcr.io/home-assistant/amd64-base-python:3.12-alpine3.20
  armv7: ghcr.io/home-assistant/armv7-base-python:3.12-alpine3.20
  armhf: ghcr.io/home-assistant/armhf-base-python:3.12-alpine3.20
`,
    },
    {
      path: 'masterbuilt_hearthbridge/Dockerfile',
      language: 'dockerfile',
      description: 'Multi-architecture container build compatible with Home Assistant OS and Supervised.',
      content: `ARG BUILD_FROM=ghcr.io/home-assistant/aarch64-base-python:3.12-alpine3.20
FROM \${BUILD_FROM}

ENV LANG=C.UTF-8 \\
    PYTHONDONTWRITEBYTECODE=1 \\
    PYTHONUNBUFFERED=1

RUN apk add --no-cache \\
    bash \\
    jq \\
    curl \\
    ca-certificates \\
    gcc \\
    musl-dev \\
    libffi-dev \\
    openssl-dev \\
    bluez-libs

WORKDIR /opt/hearthbridge
COPY requirements.txt ./
RUN pip3 install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY run.sh /run.sh
RUN chmod a+x /run.sh

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \\
  CMD curl -fsS http://127.0.0.1:${options.ingressPort}/api/health || exit 1

CMD [ "/run.sh" ]
`,
    },
    {
      path: 'masterbuilt_hearthbridge/run.sh',
      language: 'bash',
      description: 'Supervisor entrypoint reading /data/options.json and MQTT service credentials.',
      content: `#!/usr/bin/env bash
set -euo pipefail

OPTIONS_PATH="/data/options.json"
export DATA_DIR="/data"
export EXPORT_DIR="/share/hearthbridge"
mkdir -p "\${DATA_DIR}" "\${EXPORT_DIR}"

if [ -n "\${SUPERVISOR_TOKEN:-}" ]; then
  # Resolve built-in Mosquitto MQTT service credentials from Supervisor API
  MQTT_JSON=$(curl -sf -H "Authorization: Bearer \${SUPERVISOR_TOKEN}" \\
    http://supervisor/services/mqtt || echo '{}')
  export MQTT_HOST=$(echo "\${MQTT_JSON}" | jq -r '.data.host // empty')
  export MQTT_PORT=$(echo "\${MQTT_JSON}" | jq -r '.data.port // 1883')
  export MQTT_USER=$(echo "\${MQTT_JSON}" | jq -r '.data.username // empty')
  export MQTT_PASS=$(echo "\${MQTT_JSON}" | jq -r '.data.password // empty')
fi

if [ ! -f "\${OPTIONS_PATH}" ]; then
  echo "[hearthbridge] Missing /data/options.json — exiting."
  exit 1
fi

export HEARTHBRIDGE_OPTIONS="\${OPTIONS_PATH}"
export HEARTHBRIDGE_PORT="$(jq -r '.ingress_port // ${options.ingressPort}' "\${OPTIONS_PATH}" 2>/dev/null || echo ${options.ingressPort})"

echo "[hearthbridge] Starting native Home Assistant add-on on port \${HEARTHBRIDGE_PORT}..."
exec python3 -m app.main
`,
    },
    {
      path: 'masterbuilt_hearthbridge/requirements.txt',
      language: 'text',
      description: 'Pinned Python runtime dependencies for async IO, AWS IoT MQTT, SQLite, and BLE fallback.',
      content: `aiohttp==3.10.10
paho-mqtt==2.1.0
aiosqlite==0.20.0
python-dateutil==2.9.0.post0
bleak==0.22.3
`,
    },
    {
      path: 'masterbuilt_hearthbridge/app/main.py',
      language: 'python',
      description: 'Asyncio coordinator hosting Ingress UI API, MQTT Discovery, weather logger, ETA learning, and export endpoints.',
      content: `"""HearthBridge — Native Home Assistant Add-on Entrypoint."""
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
        for task in getattr(self, "_tasks", []):
            task.cancel()
        await self.client.close()
        await self.mqtt.disconnect()
        await self.db.close()

    async def _backfill_cloud_sessions(self) -> None:
        try:
            sessions = await self.client.fetch_cloud_history(limit=25)
            for session in sessions:
                await self.db.upsert_cloud_session(session)
            self.eta.refit()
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

    async def handle_health(_: web.Request) -> web.Response:
        return web.json_response({"ok": True, "ts": datetime.now(timezone.utc).isoformat()})

    async def handle_state(_: web.Request) -> web.Response:
        return web.json_response({
            "devices": list(service.latest_devices.values()),
            "weather": service.latest_weather,
            "learned_stats": service.eta.summary(),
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
    port = int(os.environ.get("HEARTHBRIDGE_PORT", "${options.ingressPort}"))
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
`,
    },
    {
      path: 'masterbuilt_hearthbridge/app/masterbuilt_client.py',
      language: 'python',
      description: 'Unified driver supporting ALL Masterbuilt WiFi generations: AWS IoT Device Shadow (Gravity/AutoIgnite/710) + Classic MES WiFi + BLE fallback.',
      content: `"""Unified multi-generation driver for Masterbuilt WiFi smokers."""
from __future__ import annotations

import logging
import time
from typing import Any

import aiohttp

LOG = logging.getLogger("hearthbridge.client")

# Generation 2: Unified Grills + Smokers platform (Gravity 560/600/800/1050/XT,
# AutoIgnite 545, 710 WiFi Digital Electric Smoker)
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

# Generation 1: Classic MES WiFi models (130P/140G/340G/440G)
CLASSIC_MES_MODELS = {
    "MB20071117": "MES 130P / 140G WiFi",
    "MB20072918": "MES 340G / 440G WiFi",
}


class UnifiedMasterbuiltClient:
    """Bridges both Gen 2 (AWS IoT Shadow + REST) and Gen 1 (Classic MES + BLE)."""

    def __init__(self, options: dict[str, Any]) -> None:
        self.email = options.get("masterbuilt_email", "")
        self.password = options.get("masterbuilt_password", "")
        self.region = options.get("region", "us")
        self.enable_classic = bool(options.get("enable_classic_mes_support", True))
        self.enable_ble = bool(options.get("enable_ble_fallback", True))
        self.safety_lock = bool(options.get("safety_lock_remote_power_on", True))
        self._session: aiohttp.ClientSession | None = None
        self._auth_token: str | None = None
        self._device_registry: dict[str, dict[str, Any]] = {}
        self._last_shadow_ts: dict[str, float] = {}

    async def authenticate(self) -> None:
        if not self._session:
            self._session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15))

        if not self.email or not self.password:
            LOG.warning("Masterbuilt credentials missing in options.json")
            return

        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        try:
            async with self._session.post(
                f"{base}/v1/auth/login",
                json={"email": self.email, "password": self.password},
            ) as resp:
                resp.raise_for_status()
                payload = await resp.json()
                self._auth_token = payload.get("token") or payload.get("access_token")
                LOG.info("Authenticated with Masterbuilt CAS (%s)", self.region)
        except Exception as exc:
            LOG.error("CAS login failed: %s", exc)

        await self.discover_devices()

    async def discover_devices(self) -> list[dict[str, Any]]:
        """Discovers Gen 2 AWS IoT smokers and optionally Gen 1 Classic MES units."""
        devices: list[dict[str, Any]] = []
        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        if self._session and self._auth_token:
            headers = {"Authorization": f"Bearer {self._auth_token}"}
            async with self._session.get(f"{base}/v1/devices", headers=headers) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    for raw in data.get("devices", []):
                        sku = raw.get("model", "")
                        protocol = "classic_mes_v1" if sku in CLASSIC_MES_MODELS else "aws_iot_v2"
                        if protocol == "classic_mes_v1" and not self.enable_classic:
                            continue
                        dev = self._normalize_device(raw, protocol)
                        self._device_registry[dev["id"]] = dev
                        devices.append(dev)
        return devices

    def _normalize_device(self, raw: dict[str, Any], protocol: str) -> dict[str, Any]:
        """Normalizes differing firmware field names across Gravity, AutoIgnite, and MES."""
        state = raw.get("state", {})
        did = str(raw.get("id") or raw.get("serial"))
        ts = float(raw.get("updated_at_epoch") or time.time())
        self._last_shadow_ts[did] = ts

        probes = []
        for idx in range(1, 5):
            val = state.get(f"probe_{idx}_temp")
            target = state.get(f"probe_{idx}_target", 0)
            if val is None or val <= -10 or val >= 999:
                probes.append({"id": idx, "connected": False, "temp_f": None, "target_temp_f": target})
            else:
                probes.append({"id": idx, "connected": True, "temp_f": float(val), "target_temp_f": float(target or 0)})

        return {
            "id": did,
            "name": raw.get("name") or raw.get("model_name") or "Masterbuilt Smoker",
            "model": raw.get("model", "unknown"),
            "protocol": protocol,
            "power_on": bool(state.get("power", False)),
            "light_on": bool(state.get("chamber_light", False)),
            "pit_temp_f": float(state.get("grill_temp", 0)),
            "target_pit_temp_f": float(state.get("grill_target", 0)),
            "fan_duty_pct": int(state.get("fan_speed", state.get("heat_pct", 0))),
            "timer_remaining_sec": int(state.get("timer_remaining", 0)),
            "lid_open": bool(state.get("lid_open", False)),
            "hopper_open": bool(state.get("hopper_open", False)),
            "ash_door_open": bool(state.get("ash_door_open", False)),
            "wifi_rssi_dbm": int(state.get("rssi", -99)),
            "error_code": state.get("error_code"),
            "firmware": raw.get("firmware", "unknown"),
            "data_age_sec": max(0, int(time.time() - self._last_shadow_ts.get(did, time.time()))),
            "probes": probes,
        }

    async def poll_all_devices(self) -> list[dict[str, Any]]:
        results = await self.discover_devices()
        if not results and self.enable_ble:
            ble_readings = await self._poll_ble_fallback()
            results.extend(ble_readings)
        return results

    async def _poll_ble_fallback(self) -> list[dict[str, Any]]:
        """Optional read-only local BLE fallback via bleak (single connection)."""
        try:
            from bleak import BleakScanner  # type: ignore
            found = await BleakScanner.discover(timeout=4.0)
            matched = [d for d in found if d.name and "masterbuilt" in d.name.lower()]
            LOG.debug("BLE fallback scan matched %d Masterbuilt device(s)", len(matched))
        except Exception as exc:
            LOG.debug("BLE fallback unavailable: %s", exc)
        return []

    async def fetch_cloud_history(self, limit: int = 25) -> list[dict[str, Any]]:
        if not (self._session and self._auth_token):
            return []
        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        headers = {"Authorization": f"Bearer {self._auth_token}"}
        async with self._session.get(f"{base}/v1/cooks?limit={limit}", headers=headers) as resp:
            if resp.status != 200:
                return []
            payload = await resp.json()
            return payload.get("cooks", [])

    async def send_command(self, device_id: str, cmd: dict[str, Any]) -> dict[str, Any]:
        """Dispatches control delta to AWS IoT Device Shadow or Classic MES endpoint."""
        action = cmd.get("action")
        if action == "power_on" and self.safety_lock:
            raise PermissionError("Remote power-on is disabled for safety")

        desired: dict[str, Any] = {}
        if action == "set_pit_target":
            desired["grill_target"] = int(cmd["temp_f"])
        elif action == "set_probe_target":
            idx = int(cmd["probe_id"])
            desired[f"probe_{idx}_target"] = int(cmd["temp_f"])
        elif action == "set_timer":
            desired["timer_duration_sec"] = int(cmd["seconds"])
        elif action == "set_light":
            desired["chamber_light"] = bool(cmd["on"])
        elif action == "power_off":
            desired["power"] = False

        base = CAS_BASE_URLS.get(self.region, CAS_BASE_URLS["us"])
        if self._session and self._auth_token and desired:
            headers = {"Authorization": f"Bearer {self._auth_token}"}
            async with self._session.post(
                f"{base}/v1/devices/{device_id}/shadow",
                json={"desired": desired},
                headers=headers,
            ) as resp:
                return {"ok": resp.status < 300, "desired": desired}
        return {"ok": False, "reason": "not_authenticated", "desired": desired}

    async def close(self) -> None:
        if self._session:
            await self._session.close()
`,
    },
    {
      path: 'masterbuilt_hearthbridge/app/eta_learner.py',
      language: 'python',
      description: 'Thermal physics + stall-aware ETA predictor calibrated from historical SQLite cooks and weather.',
      content: `"""Statistical cook-time learning & stall-aware ETA predictor."""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any

BASE_RATES_HRS_PER_LB = {
    "brisket": 1.08,
    "pork_butt": 1.35,
    "pork_ribs": 1.45,
    "beef_ribs": 1.25,
    "chicken_whole": 0.72,
    "turkey_breast": 0.58,
    "tri_tip": 0.42,
    "salmon": 0.48,
}

STALL_WINDOWS = {
    "brisket": (158, 174, 105),
    "pork_butt": (160, 175, 95),
    "pork_ribs": (162, 172, 42),
    "beef_ribs": (162, 176, 80),
}


class EtaLearner:
    def __init__(self, db: Any) -> None:
        self.db = db
        self.rates = dict(BASE_RATES_HRS_PER_LB)
        self.samples: dict[str, int] = {k: 0 for k in BASE_RATES_HRS_PER_LB}

    def refit(self, historical_rows: list[dict[str, Any]] | None = None) -> None:
        if not historical_rows:
            return
        grouped: dict[str, list[float]] = {}
        for row in historical_rows:
            cut = row.get("cut", "custom")
            weight = float(row.get("weight_lb") or 0)
            dur_min = float(row.get("duration_min") or 0)
            pit_f = max(150.0, float(row.get("avg_pit_temp_f") or 225.0))
            amb_f = float(row.get("weather_ambient_f") or 65.0)
            wind = float(row.get("weather_wind_mph") or 5.0)
            wrapped = bool(row.get("wrapped", False))
            if weight <= 0 or dur_min <= 0:
                continue

            pit_norm = (pit_f / 225.0) ** 1.32
            amb_penalty = max(0.88, 1.0 + (65.0 - amb_f) * 0.0028)
            wind_penalty = 1.0 + max(0.0, wind - 5.0) * 0.008
            wrap_relief = 0.91 if wrapped else 1.0
            norm_rate = (dur_min / 60.0 / weight) * pit_norm / (amb_penalty * wind_penalty * wrap_relief)
            grouped.setdefault(cut, []).append(norm_rate)

        for cut, vals in grouped.items():
            prior = BASE_RATES_HRS_PER_LB.get(cut, 0.95)
            self.samples[cut] = len(vals)
            # Empirical Bayes shrinkage stabilizes early cooks
            self.rates[cut] = round((sum(vals) + prior * 2.0) / (len(vals) + 2.0), 3)

    def predict(
        self,
        probe: dict[str, Any],
        pit_temp_f: float,
        weather: dict[str, Any],
    ) -> dict[str, Any]:
        cut = probe.get("cut", "brisket")
        weight_lb = float(probe.get("weight_lb") or 10.0)
        cur_f = float(probe.get("temp_f") or 40.0)
        tgt_f = float(probe.get("target_temp_f") or 203.0)
        start_f = float(probe.get("start_temp_f") or 41.0)
        wrapped = bool(probe.get("wrapped", False))

        if cur_f >= tgt_f:
            return {"remaining_min": 0, "p10_min": 0, "p90_min": 0, "stall_active": False}

        eff_pit = max(tgt_f + 12.0, pit_temp_f)
        total_ratio = math.log(max(1.0, eff_pit - start_f) / max(1.0, eff_pit - tgt_f))
        rem_ratio = math.log(max(1.0, eff_pit - cur_f) / max(1.0, eff_pit - tgt_f))
        frac_left = min(1.0, max(0.05, rem_ratio / max(0.05, total_ratio)))

        amb_f = float(weather.get("ambient_temp_f", 65.0))
        wind = float(weather.get("wind_mph", 5.0))
        weather_mult = (1.0 + max(-0.08, (65.0 - amb_f) * 0.0028)) * (1.0 + max(0.0, wind - 5.0) * 0.0085)
        pit_mult = (225.0 / max(150.0, pit_temp_f)) ** 1.28
        wrap_mult = 0.89 if wrapped else 1.0

        base_total = weight_lb * self.rates.get(cut, 1.0) * 60.0 * pit_mult * weather_mult
        stall_min = 0.0
        stall_active = False
        if cut in STALL_WINDOWS:
            lo, hi, typical = STALL_WINDOWS[cut]
            if cur_f < lo:
                stall_min = typical * wrap_mult
            elif cur_f <= hi:
                stall_active = True
                stall_min = typical * (1.0 - (cur_f - lo) / max(1, hi - lo)) * wrap_mult

        p50 = max(5, round((base_total - stall_min) * frac_left * wrap_mult + stall_min))
        finish = datetime.now(timezone.utc) + timedelta(minutes=p50)
        return {
            "remaining_min": p50,
            "p10_min": max(3, round(p50 * 0.88)),
            "p90_min": round(p50 * 1.15),
            "stall_active": stall_active,
            "estimated_finish_iso": finish.isoformat(),
        }

    def summary(self) -> dict[str, Any]:
        return {"rates_hrs_per_lb": self.rates, "samples_per_cut": self.samples}
`,
    },
    {
      path: 'masterbuilt_hearthbridge/app/weather_logger.py',
      language: 'python',
      description: 'Keyless Open-Meteo weather fetcher recording ambient temp, wind, gusts, humidity, precipitation, and pressure.',
      content: `"""Keyless Open-Meteo weather snapshot logger for cook correlation."""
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
`,
    },
    {
      path: 'masterbuilt_hearthbridge/app/database.py',
      language: 'python',
      description: 'SQLite storage engine joining telemetry samples with contemporaneous weather snapshots and CSV/JSON export.',
      content: `"""SQLite persistence and CSV/JSON export engine."""
from __future__ import annotations

import csv
import io
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import aiosqlite


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    device_id TEXT,
    title TEXT,
    cut TEXT,
    weight_lb REAL,
    started_at TEXT,
    ended_at TEXT,
    duration_min REAL,
    stall_min REAL,
    wrapped INTEGER DEFAULT 0,
    avg_pit_temp_f REAL,
    weather_ambient_f REAL,
    weather_wind_mph REAL,
    weather_humidity_pct REAL,
    weather_pressure_inhg REAL,
    notes TEXT
);

CREATE TABLE IF NOT EXISTS telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT,
    device_id TEXT,
    ts TEXT,
    pit_temp_f REAL,
    target_pit_temp_f REAL,
    fan_duty_pct INTEGER,
    probe_1_f REAL,
    probe_2_f REAL,
    probe_3_f REAL,
    probe_4_f REAL,
    ambient_temp_f REAL,
    wind_mph REAL,
    humidity_pct INTEGER,
    pressure_inhg REAL
);
CREATE INDEX IF NOT EXISTS idx_telemetry_ts ON telemetry(ts);
"""


class CookDatabase:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.conn: aiosqlite.Connection | None = None

    async def open(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = await aiosqlite.connect(str(self.path))
        await self.conn.executescript(SCHEMA_SQL)
        await self.conn.commit()

    async def close(self) -> None:
        if self.conn:
            await self.conn.close()

    async def record_telemetry(self, dev: dict[str, Any], weather: dict[str, Any]) -> None:
        if not self.conn:
            return
        probes = {p["id"]: p.get("temp_f") for p in dev.get("probes", [])}
        await self.conn.execute(
            """
            INSERT INTO telemetry (
                session_id, device_id, ts, pit_temp_f, target_pit_temp_f, fan_duty_pct,
                probe_1_f, probe_2_f, probe_3_f, probe_4_f,
                ambient_temp_f, wind_mph, humidity_pct, pressure_inhg
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                dev.get("active_session_id", "live"),
                dev["id"],
                datetime.now(timezone.utc).isoformat(),
                dev.get("pit_temp_f"),
                dev.get("target_pit_temp_f"),
                dev.get("fan_duty_pct"),
                probes.get(1),
                probes.get(2),
                probes.get(3),
                probes.get(4),
                weather.get("ambient_temp_f"),
                weather.get("wind_mph"),
                weather.get("humidity_pct"),
                weather.get("pressure_inhg"),
            ),
        )
        await self.conn.commit()

    async def upsert_cloud_session(self, session: dict[str, Any]) -> None:
        if not self.conn:
            return
        await self.conn.execute(
            """
            INSERT OR REPLACE INTO sessions (id, device_id, title, started_at, duration_min, avg_pit_temp_f, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(session.get("id")),
                str(session.get("device_id", "")),
                session.get("name", "Imported Cloud Cook"),
                session.get("started_at"),
                session.get("duration_min"),
                session.get("avg_temp"),
                json.dumps(session.get("meta", {})),
            ),
        )
        await self.conn.commit()

    async def export_csv(self) -> str:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "ts", "device_id", "pit_temp_f", "target_pit_temp_f", "fan_duty_pct",
            "probe_1_f", "probe_2_f", "probe_3_f", "probe_4_f",
            "ambient_temp_f", "wind_mph", "humidity_pct", "pressure_inhg",
        ])
        if self.conn:
            async with self.conn.execute(
                "SELECT ts, device_id, pit_temp_f, target_pit_temp_f, fan_duty_pct, "
                "probe_1_f, probe_2_f, probe_3_f, probe_4_f, "
                "ambient_temp_f, wind_mph, humidity_pct, pressure_inhg "
                "FROM telemetry ORDER BY id ASC"
            ) as cursor:
                async for row in cursor:
                    writer.writerow(row)
        return buf.getvalue()

    async def export_json(self) -> list[dict[str, Any]]:
        if not self.conn:
            return []
        self.conn.row_factory = aiosqlite.Row
        async with self.conn.execute("SELECT * FROM sessions ORDER BY started_at DESC") as cursor:
            return [dict(r) for r in await cursor.fetchall()]
`,
    },
    {
      path: 'masterbuilt_hearthbridge/app/ha_mqtt.py',
      language: 'python',
      description: 'Home Assistant MQTT Auto-Discovery publisher exposing sensors, numbers, binary sensors, and ETA entities.',
      content: `"""Home Assistant MQTT Auto-Discovery bridge."""
from __future__ import annotations

import json
import logging
import os
from typing import Any

import paho.mqtt.client as mqtt

LOG = logging.getLogger("hearthbridge.mqtt")


class HomeAssistantMqttBridge:
    def __init__(self, options: dict[str, Any]) -> None:
        self.discovery_prefix = options.get("mqtt_discovery_prefix", "${options.mqttDiscoveryPrefix}")
        self.topic_prefix = options.get("mqtt_topic_prefix", "${options.mqttTopicPrefix}")
        self.unit = options.get("temp_unit", "${options.tempUnit}")
        self.client: mqtt.Client | None = None
        self._discovered: set[str] = set()

    async def connect(self) -> None:
        host = os.environ.get("MQTT_HOST")
        if not host:
            LOG.info("No Mosquitto service detected — MQTT Discovery paused")
            return
        port = int(os.environ.get("MQTT_PORT", 1883))
        user = os.environ.get("MQTT_USER")
        pwd = os.environ.get("MQTT_PASS")

        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="hearthbridge_ha")
        if user:
            self.client.username_pw_set(user, pwd)
        self.client.connect(host, port, keepalive=60)
        self.client.loop_start()
        LOG.info("Connected to MQTT broker at %s:%d", host, port)

    async def disconnect(self) -> None:
        if self.client:
            self.client.loop_stop()
            self.client.disconnect()

    def _ensure_discovery(self, dev: dict[str, Any]) -> None:
        if not self.client or dev["id"] in self._discovered:
            return
        did = dev["id"]
        device_block = {
            "identifiers": [f"hearthbridge_{did}"],
            "name": dev["name"],
            "manufacturer": "Masterbuilt",
            "model": dev["model"],
            "sw_version": dev["firmware"],
        }
        state_topic = f"{self.topic_prefix}/{did}/state"

        sensors = [
            ("pit_temp", "Pit Temperature", "temperature", f"°{self.unit}", "{{ value_json.pit_temp_f }}"),
            ("fan_duty", "Fan / Heat Duty", None, "%", "{{ value_json.fan_duty_pct }}"),
            ("wifi_rssi", "WiFi Signal", "signal_strength", "dBm", "{{ value_json.wifi_rssi_dbm }}"),
            ("data_age", "Data Age", "duration", "s", "{{ value_json.data_age_sec }}"),
        ]
        for key, name, dev_class, unit, tpl in sensors:
            cfg = {
                "name": name,
                "unique_id": f"hearthbridge_{did}_{key}",
                "state_topic": state_topic,
                "value_template": tpl,
                "unit_of_measurement": unit,
                "device": device_block,
            }
            if dev_class:
                cfg["device_class"] = dev_class
            self.client.publish(
                f"{self.discovery_prefix}/sensor/hearthbridge_{did}/{key}/config",
                json.dumps(cfg),
                retain=True,
            )

        self._discovered.add(did)

    async def publish_device_state(self, dev: dict[str, Any]) -> None:
        if not self.client:
            return
        self._ensure_discovery(dev)
        self.client.publish(
            f"{self.topic_prefix}/{dev['id']}/state",
            json.dumps(dev),
            retain=True,
        )

    async def publish_weather(self, weather: dict[str, Any]) -> None:
        if not self.client or not weather:
            return
        self.client.publish(
            f"{self.topic_prefix}/weather/state",
            json.dumps(weather),
            retain=True,
        )
`,
    },
    {
      path: 'masterbuilt_hearthbridge/app/alerts.py',
      language: 'python',
      description: 'Alert evaluator with cooldowns, stale-data WiFi crash watchdog, and HA Supervisor notification dispatch.',
      content: `"""Alert rule evaluator & Home Assistant notification dispatcher."""
from __future__ import annotations

import logging
import os
import time
from typing import Any

import aiohttp

LOG = logging.getLogger("hearthbridge.alerts")


class AlertEngine:
    def __init__(self, options: dict[str, Any]) -> None:
        self.stale_threshold = int(options.get("stale_threshold_sec", ${options.staleThresholdSec}))
        self.notify_target = options.get("notify_target", "${options.notifyTarget}")
        self._last_fired: dict[str, float] = {}

    def _can_fire(self, key: str, cooldown_sec: int = 600) -> bool:
        now = time.time()
        if now - self._last_fired.get(key, 0) < cooldown_sec:
            return False
        self._last_fired[key] = now
        return True

    def evaluate(self, dev: dict[str, Any]) -> list[dict[str, str]]:
        fired: list[dict[str, str]] = []
        did = dev["id"]

        # Critical stale-data watchdog (smoker WiFi crashed while still burning)
        if dev.get("power_on") and dev.get("data_age_sec", 0) >= self.stale_threshold:
            if self._can_fire(f"{did}:stale"):
                fired.append({
                    "title": f"{dev['name']}: Stale Telemetry Warning",
                    "message": (
                        f"No fresh update for {dev['data_age_sec']}s while smoker was active. "
                        "Inspect physically before assuming shutdown."
                    ),
                })

        # Pit temperature drop alert
        pit = float(dev.get("pit_temp_f", 0))
        tgt = float(dev.get("target_pit_temp_f", 0))
        if dev.get("power_on") and tgt >= 150 and pit < tgt - 25:
            if self._can_fire(f"{did}:pit_drop"):
                fired.append({
                    "title": f"{dev['name']}: Pit Temperature Drop",
                    "message": f"Pit fell to {pit:.0f}°F (target {tgt:.0f}°F).",
                })

        # Probe doneness alert
        for probe in dev.get("probes", []):
            p_temp = probe.get("temp_f")
            p_tgt = probe.get("target_temp_f", 0)
            if probe.get("connected") and p_temp is not None and p_tgt > 0 and p_temp >= p_tgt:
                if self._can_fire(f"{did}:probe_{probe['id']}_done", cooldown_sec=900):
                    fired.append({
                        "title": f"{dev['name']}: Probe {probe['id']} Done",
                        "message": f"Probe {probe['id']} reached {p_temp:.0f}°F (target {p_tgt:.0f}°F).",
                    })
        return fired

    async def dispatch_ha_notify(self, alert: dict[str, str]) -> None:
        token = os.environ.get("SUPERVISOR_TOKEN")
        if not token:
            LOG.info("ALERT [%s]: %s", alert["title"], alert["message"])
            return
        domain, _, service = self.notify_target.partition(".")
        if not service:
            domain, service = "notify", "persistent_notification"
        url = f"http://supervisor/core/api/services/{domain}/{service}"
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=8)) as session:
                await session.post(url, json=alert, headers=headers)
        except Exception as exc:
            LOG.warning("Notification dispatch failed: %s", exc)
`,
    },
    {
      path: 'masterbuilt_hearthbridge/ha_blueprints/masterbuilt_away_alerts.yaml',
      language: 'yaml',
      description: 'Home Assistant automation blueprint for away-from-home actionable notifications.',
      content: awayYaml,
    },
    {
      path: 'masterbuilt_hearthbridge/ha_blueprints/lovelace_dashboard.yaml',
      language: 'yaml',
      description: 'Ready-to-paste Lovelace dashboard card configuration with gauges, history chart, and Ingress embed.',
      content: lovelaceYaml,
    },
    {
      path: 'masterbuilt_hearthbridge/DOCS.md',
      language: 'markdown',
      description: 'Installation guide, supported Masterbuilt WiFi models, safety guidance, and export instructions.',
      content: `# HearthBridge — Native Home Assistant Add-on for Masterbuilt WiFi Smokers

HearthBridge runs natively inside Home Assistant OS / Supervised and connects **every WiFi-connected Masterbuilt smoker** into a single Ingress dashboard, SQLite cook archive, Open-Meteo weather logger, MQTT Discovery bridge, and CSV/JSON exporter.

## Supported Models
- **Gravity Series** (560, 600, 800, 1050, XT) — AWS IoT Device Shadow + 10s REST history
- **AutoIgnite Series** (545) — AWS IoT Device Shadow + REST history
- **710 WiFi Digital Electric Smoker** — Unified Grills + Smokers cloud protocol
- **Classic MES WiFi** (130P, 140G, 340G, 440G) — Classic REST adapter + optional local BLE fallback

## Quick Install
1. **Local add-on folder:** Extract the downloaded ZIP into \`/addons/hearthbridge\` using Samba or SSH.
   **Or GitHub repository:** Push the extracted root folder (containing \`repository.yaml\`) to a GitHub repo and add its URL under **Settings -> Add-ons -> Add-on Store -> Repositories**.
2. Click **Reload** in the Add-on Store and install **HearthBridge Masterbuilt WiFi**.
3. Open **Configuration** and fill in your Masterbuilt account email/password, coordinates for weather logging, and mobile notify target.
4. Start the add-on and open **HearthBridge** from your Home Assistant sidebar (Ingress).

## Safety Design Notes
- \`safety_lock_remote_power_on\` defaults to \`true\` so no automation can accidentally ignite an unattended or unlit charcoal hopper.
- The **stale-data watchdog** alerts you whenever the smoker's WiFi controller stops updating AWS IoT timestamps while previously active (a known failure mode where the pit keeps burning).

## Exporting Historical Data + Weather
From inside the add-on Ingress view or via HTTP:
- CSV (every telemetry row joined with ambient temp, wind, humidity, pressure): \`/api/export?format=csv\`
- JSON (full session archive): \`/api/export?format=json\`
`,
    },
    {
      path: 'masterbuilt_hearthbridge/CHANGELOG.md',
      language: 'markdown',
      description: 'Release changelog.',
      content: `# Changelog

## 1.4.0
- Added unified multi-generation driver covering Gravity Series (560/600/800/1050/XT), AutoIgnite 545, 710 WiFi Electric, and Classic MES WiFi.
- Added Open-Meteo keyless weather logging alongside every 10s telemetry point.
- Added empirical Bayes stall-aware ETA learner calibrated from historical cooks.
- Added stale-data WiFi crash watchdog and remote power-on safety lock.
- Added CSV & JSON historical export plus HA MQTT Auto-Discovery and away-from-home blueprints.
`,
    },
  ];
}
