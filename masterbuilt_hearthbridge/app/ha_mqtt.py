"""Home Assistant MQTT Auto-Discovery bridge."""
from __future__ import annotations

import json
import logging
import os
from typing import Any

import paho.mqtt.client as mqtt

LOG = logging.getLogger("hearthbridge.mqtt")


class HomeAssistantMqttBridge:
    def __init__(self, options: dict[str, Any]) -> None:
        self.discovery_prefix = options.get("mqtt_discovery_prefix", "homeassistant")
        self.topic_prefix = options.get("mqtt_topic_prefix", "hearthbridge")
        self.unit = options.get("temp_unit", "F")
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
