"""Stall-aware thermal ETA learner calibrated from historical cooks."""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any

from .const import BASE_RATES_HRS_PER_LB, STALL_WINDOWS


class EtaLearner:
    """Empirical Bayes cook-time predictor adjusted for weather & wrapping."""

    def __init__(self) -> None:
        self.rates = dict(BASE_RATES_HRS_PER_LB)
        self.samples: dict[str, int] = {k: 0 for k in BASE_RATES_HRS_PER_LB}

    def refit(self, sessions: list[dict[str, Any]]) -> None:
        grouped: dict[str, list[float]] = {}
        for row in sessions:
            cut = str(row.get("cut") or "custom")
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
            norm_rate = (
                (dur_min / 60.0 / weight)
                * pit_norm
                / (amb_penalty * wind_penalty * wrap_relief)
            )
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
        wrapped: bool = False,
        cut: str = "brisket",
        weight_lb: float = 10.0,
    ) -> dict[str, Any]:
        cur_f = float(probe.get("temp_f") or 40.0)
        tgt_f = float(probe.get("target_temp_f") or 203.0)
        start_f = 41.0

        if cur_f >= tgt_f:
            return {
                "remaining_min": 0,
                "stall_active": False,
                "estimated_finish_iso": datetime.now(timezone.utc).isoformat(),
            }

        eff_pit = max(tgt_f + 12.0, pit_temp_f)
        total_ratio = math.log(max(1.0, eff_pit - start_f) / max(1.0, eff_pit - tgt_f))
        rem_ratio = math.log(max(1.0, eff_pit - cur_f) / max(1.0, eff_pit - tgt_f))
        frac_left = min(1.0, max(0.05, rem_ratio / max(0.05, total_ratio)))

        amb_f = float(weather.get("ambient_temp_f", 65.0))
        wind = float(weather.get("wind_mph", 5.0))
        weather_mult = (1.0 + max(-0.08, (65.0 - amb_f) * 0.0028)) * (
            1.0 + max(0.0, wind - 5.0) * 0.0085
        )
        pit_mult = (225.0 / max(150.0, pit_temp_f)) ** 1.28
        wrap_mult = 0.89 if wrapped else 1.0

        base_total = (
            weight_lb * self.rates.get(cut, 1.0) * 60.0 * pit_mult * weather_mult
        )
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
            "stall_active": stall_active,
            "estimated_finish_iso": finish.isoformat(),
        }
