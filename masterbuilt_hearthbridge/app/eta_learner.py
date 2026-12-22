"""Statistical cook-time learning & stall-aware ETA predictor."""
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
