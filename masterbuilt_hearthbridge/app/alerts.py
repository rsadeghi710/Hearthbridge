"""Alert rule evaluator & Home Assistant notification dispatcher."""
from __future__ import annotations

import logging
import os
import time
from typing import Any

import aiohttp

LOG = logging.getLogger("hearthbridge.alerts")


class AlertEngine:
    def __init__(self, options: dict[str, Any]) -> None:
        self.stale_threshold = int(options.get("stale_threshold_sec", 180))
        self.notify_target = options.get("notify_target", "notify.mobile_app_your_phone")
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

        if dev.get("power_on") and dev.get("data_age_sec", 0) >= self.stale_threshold:
            if self._can_fire(f"{did}:stale"):
                fired.append({
                    "title": f"{dev['name']}: Stale Telemetry Warning",
                    "message": (
                        f"No fresh update for {dev['data_age_sec']}s while smoker was active. "
                        "Inspect physically before assuming shutdown."
                    ),
                })

        pit = float(dev.get("pit_temp_f", 0))
        tgt = float(dev.get("target_pit_temp_f", 0))
        if dev.get("power_on") and tgt >= 150 and pit < tgt - 25:
            if self._can_fire(f"{did}:pit_drop"):
                fired.append({
                    "title": f"{dev['name']}: Pit Temperature Drop",
                    "message": f"Pit fell to {pit:.0f}°F (target {tgt:.0f}°F).",
                })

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
