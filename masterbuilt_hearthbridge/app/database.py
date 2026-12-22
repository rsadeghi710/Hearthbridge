"""SQLite persistence and CSV/JSON export engine."""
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
