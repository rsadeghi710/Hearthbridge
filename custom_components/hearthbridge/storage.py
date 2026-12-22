"""Persistent SQLite cook history and CSV/JSON exporter for HearthBridge."""
from __future__ import annotations

import csv
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    device_id TEXT,
    title TEXT,
    cut TEXT,
    weight_lb REAL,
    duration_min REAL,
    avg_pit_temp_f REAL,
    wrapped INTEGER DEFAULT 0,
    weather_ambient_f REAL,
    weather_wind_mph REAL,
    started_at TEXT
);

CREATE TABLE IF NOT EXISTS telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT,
    ts TEXT,
    event_type TEXT,
    label TEXT
);
"""


class HearthBridgeStorage:
    """Thread-safe sync SQLite wrapper invoked via hass.async_add_executor_job."""

    def __init__(self, config_dir: Path) -> None:
        self._db_dir = config_dir / "hearthbridge_data"
        self._db_path = self._db_dir / "hearthbridge.db"
        self._export_dir = config_dir / "www" / "hearthbridge"

    def init_db(self) -> None:
        self._db_dir.mkdir(parents=True, exist_ok=True)
        self._export_dir.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(self._db_path) as conn:
            conn.executescript(SCHEMA_SQL)
            conn.commit()

    def record_telemetry(self, dev: dict[str, Any], weather: dict[str, Any]) -> None:
        probes = {p["id"]: p.get("temp_f") for p in dev.get("probes", [])}
        with sqlite3.connect(self._db_path) as conn:
            conn.execute(
                """
                INSERT INTO telemetry (
                    device_id, ts, pit_temp_f, target_pit_temp_f, fan_duty_pct,
                    probe_1_f, probe_2_f, probe_3_f, probe_4_f,
                    ambient_temp_f, wind_mph, humidity_pct, pressure_inhg
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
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
            conn.commit()

    def log_event(self, device_id: str, event_type: str, label: str) -> None:
        with sqlite3.connect(self._db_path) as conn:
            conn.execute(
                "INSERT INTO events (device_id, ts, event_type, label) VALUES (?, ?, ?, ?)",
                (device_id, datetime.now(timezone.utc).isoformat(), event_type, label),
            )
            conn.commit()

    def load_sessions(self) -> list[dict[str, Any]]:
        with sqlite3.connect(self._db_path) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute("SELECT * FROM sessions ORDER BY started_at DESC").fetchall()
            return [dict(r) for r in rows]

    def export_history(self, fmt: str = "csv") -> str:
        """Write CSV or JSON export to /config/www/hearthbridge/ and return path."""
        self._export_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

        with sqlite3.connect(self._db_path) as conn:
            conn.row_factory = sqlite3.Row
            if fmt == "json":
                out_path = self._export_dir / f"hearthbridge_export_{stamp}.json"
                payload = {
                    "exported_at": datetime.now(timezone.utc).isoformat(),
                    "sessions": [dict(r) for r in conn.execute("SELECT * FROM sessions").fetchall()],
                    "telemetry": [dict(r) for r in conn.execute("SELECT * FROM telemetry ORDER BY id ASC").fetchall()],
                    "events": [dict(r) for r in conn.execute("SELECT * FROM events ORDER BY id ASC").fetchall()],
                }
                out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
                return str(out_path)

            out_path = self._export_dir / f"hearthbridge_telemetry_{stamp}.csv"
            rows = conn.execute(
                "SELECT ts, device_id, pit_temp_f, target_pit_temp_f, fan_duty_pct, "
                "probe_1_f, probe_2_f, probe_3_f, probe_4_f, "
                "ambient_temp_f, wind_mph, humidity_pct, pressure_inhg "
                "FROM telemetry ORDER BY id ASC"
            ).fetchall()
            with out_path.open("w", newline="", encoding="utf-8") as fh:
                writer = csv.writer(fh)
                writer.writerow([
                    "ts", "device_id", "pit_temp_f", "target_pit_temp_f", "fan_duty_pct",
                    "probe_1_f", "probe_2_f", "probe_3_f", "probe_4_f",
                    "ambient_temp_f", "wind_mph", "humidity_pct", "pressure_inhg",
                ])
                for r in rows:
                    writer.writerow(list(r))
            return str(out_path)
