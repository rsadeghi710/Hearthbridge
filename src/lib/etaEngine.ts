import { MEAT_PROFILES } from '../data/models';
import type {
  CookSessionRecord,
  EtaPrediction,
  LearnedModelStats,
  MeatCutId,
  ProbeState,
  WeatherSnapshot,
} from '../types/hearthbridge';

/**
 * Fits a weather-aware thermal regression model from historical cook sessions.
 * Uses ordinary least-squares inspired weighting for ambient temperature, wind speed,
 * and butcher-paper/foil wrapping adjustments.
 */
export function fitLearnedModel(sessions: CookSessionRecord[]): LearnedModelStats {
  const cutIds = Object.keys(MEAT_PROFILES) as MeatCutId[];
  const cutCoefficients = {} as LearnedModelStats['cutCoefficients'];

  for (const id of cutIds) {
    const profile = MEAT_PROFILES[id];
    const matching = sessions.filter((s) => s.cut === id && s.weightLb > 0);
    if (matching.length === 0) {
      cutCoefficients[id] = {
        sampleCount: 0,
        learnedHoursPerLb: profile.baseHoursPerLbAt225,
        baseHoursPerLb: profile.baseHoursPerLbAt225,
        avgStallMin: profile.stallStartF ? 95 : 0,
        avgErrorPct: 14,
      };
      continue;
    }

    // Normalize each cook back to 225°F pit, 65°F ambient, 5 mph wind
    const normalizedRates = matching.map((s) => {
      const pitFactor = Math.pow(s.avgPitTempF / 225, 1.32);
      const ambientPenalty = Math.max(0.88, 1 + (65 - s.weatherAvgAmbientF) * 0.0028);
      const windPenalty = 1 + Math.max(0, s.weatherAvgWindMph - 5) * 0.008;
      const wrapRelief = s.wrapped ? 0.91 : 1.0;
      const rawHrsPerLb = s.durationMinutes / 60 / s.weightLb;
      return (rawHrsPerLb * pitFactor) / (ambientPenalty * windPenalty * wrapRelief);
    });

    const avgRate =
      normalizedRates.reduce((acc, v) => acc + v, 0) / normalizedRates.length;

    // Empirical Bayes shrinkage toward physics prior so small sample counts stay stable
    const priorWeight = 2;
    const learnedRate =
      (avgRate * matching.length + profile.baseHoursPerLbAt225 * priorWeight) /
      (matching.length + priorWeight);

    const avgStallMin =
      matching.reduce((acc, s) => acc + s.stallDurationMinutes, 0) /
      matching.length;

    const variance =
      normalizedRates.reduce((acc, r) => acc + Math.pow(r - avgRate, 2), 0) /
      Math.max(1, normalizedRates.length);
    const stdPct = avgRate > 0 ? (Math.sqrt(variance) / avgRate) * 100 : 12;

    cutCoefficients[id] = {
      sampleCount: matching.length,
      learnedHoursPerLb: Number(learnedRate.toFixed(2)),
      baseHoursPerLb: profile.baseHoursPerLbAt225,
      avgStallMin: Math.round(avgStallMin),
      avgErrorPct: Math.min(22, Math.max(4, Math.round(stdPct))),
    };
  }

  // Estimate ambient temperature impact on fan/element duty cycle
  const coldCooks = sessions.filter((s) => s.weatherAvgAmbientF < 50);
  const mildCooks = sessions.filter((s) => s.weatherAvgAmbientF >= 50 && s.weatherAvgAmbientF <= 80);
  const avgMildDuty =
    mildCooks.length > 0
      ? mildCooks.reduce((a, s) => a + s.avgDutyPct, 0) / mildCooks.length
      : 28;
  const avgColdDuty =
    coldCooks.length > 0
      ? coldCooks.reduce((a, s) => a + s.avgDutyPct, 0) / coldCooks.length
      : 38;
  const mildTemp =
    mildCooks.length > 0
      ? mildCooks.reduce((a, s) => a + s.weatherAvgAmbientF, 0) / mildCooks.length
      : 66;
  const coldTemp =
    coldCooks.length > 0
      ? coldCooks.reduce((a, s) => a + s.weatherAvgAmbientF, 0) / coldCooks.length
      : 38;
  const deltaTemp = Math.max(8, mildTemp - coldTemp);
  const dutyPer10F = Math.max(1.2, Math.min(9.5, ((avgColdDuty - avgMildDuty) / deltaTemp) * 10));

  return {
    totalCooks: sessions.length,
    cutCoefficients,
    ambientSensitivityPctPer10F: Number((dutyPer10F * 0.72).toFixed(1)),
    windSensitivityPctPer10Mph: 8.2,
    wrapSpeedupPct: 9.5,
    avgPitDutyAt65F: Number(avgMildDuty.toFixed(1)),
    avgPitDutyPer10FDrop: Number(dutyPer10F.toFixed(1)),
  };
}

/**
 * Predicts live remaining cook time using Newton's Law of Cooling approach curve,
 * active evaporative stall modeling, and weather severity compensation.
 */
export function predictProbeEta(params: {
  probe: ProbeState;
  pitTempF: number;
  weather: WeatherSnapshot;
  modelStats: LearnedModelStats;
  elapsedMinutes: number;
  recentSlopeFPerHour?: number;
}): EtaPrediction {
  const { probe, pitTempF, weather, modelStats, recentSlopeFPerHour } = params;
  const profile = MEAT_PROFILES[probe.cut];
  const coeff = modelStats.cutCoefficients[probe.cut];

  if (probe.currentTempF >= probe.targetTempF) {
    return {
      remainingMinutesP50: 0,
      remainingMinutesP10: 0,
      remainingMinutesP90: 0,
      estimatedFinishIso: new Date().toISOString(),
      stallActive: false,
      stallRemainingMin: 0,
      weatherPenaltyPct: 0,
      confidenceLabel: coeff.sampleCount >= 2 ? 'High' : 'Moderate',
      basedOnCookCount: coeff.sampleCount,
      explanation: 'Target internal temperature reached. Pull and rest per cut profile.',
    };
  }

  const effectivePit = Math.max(probe.targetTempF + 12, pitTempF);
  const tempGapTotal = Math.max(1, effectivePit - probe.startTempF);
  const tempGapLeft = Math.max(1, effectivePit - probe.currentTempF);
  const rawApproachRatio = Math.log(tempGapTotal / Math.max(1, effectivePit - probe.targetTempF));
  const remApproachRatio = Math.log(tempGapLeft / Math.max(1, effectivePit - probe.targetTempF));
  const fracRemaining = Math.min(1, Math.max(0.05, remApproachRatio / Math.max(0.05, rawApproachRatio)));

  // Baseline duration adjusted for pit temp and weather
  const pitSpeedFactor = Math.pow(225 / Math.max(150, pitTempF), 1.28);
  const ambientPenalty = Math.max(-0.08, (65 - weather.ambientTempF) * 0.0028);
  const windPenalty = Math.max(0, (weather.windMph - 5) * 0.0085);
  const humidityBonus = Math.max(-0.04, (55 - weather.humidityPct) * 0.0008);
  const wrapMultiplier = probe.wrapped ? 0.89 : 1.0;

  const weatherMultiplier = 1 + ambientPenalty + windPenalty + humidityBonus;
  const totalBaseMinutes =
    probe.weightLb * coeff.learnedHoursPerLb * 60 * pitSpeedFactor * weatherMultiplier;

  // Stall modeling
  const hasStall = profile.stallStartF !== null && profile.stallEndF !== null;
  let stallActive = false;
  let stallRemainingMin = 0;

  if (hasStall && profile.stallStartF && profile.stallEndF) {
    if (probe.currentTempF < profile.stallStartF) {
      stallRemainingMin = coeff.avgStallMin * wrapMultiplier * (0.9 + Math.min(0.25, weather.windMph * 0.01));
    } else if (probe.currentTempF <= profile.stallEndF) {
      stallActive = true;
      const stallProgress =
        (probe.currentTempF - profile.stallStartF) /
        Math.max(1, profile.stallEndF - profile.stallStartF);
      stallRemainingMin = Math.round(
        coeff.avgStallMin * (1 - stallProgress) * wrapMultiplier
      );
    }
  }

  let physicsRemaining =
    Math.max(8, (totalBaseMinutes - (hasStall ? coeff.avgStallMin : 0)) * fracRemaining * wrapMultiplier) +
    stallRemainingMin;

  // Blend in observed live heating slope when outside the stall
  if (
    recentSlopeFPerHour &&
    recentSlopeFPerHour > 2.5 &&
    !stallActive
  ) {
    const linearRemMin = ((probe.targetTempF - probe.currentTempF) / recentSlopeFPerHour) * 60;
    const clampedLinear = Math.min(physicsRemaining * 1.45, Math.max(physicsRemaining * 0.55, linearRemMin));
    physicsRemaining = physicsRemaining * 0.6 + clampedLinear * 0.4;
  }

  const p50 = Math.round(Math.max(5, physicsRemaining));
  const uncertaintyBand = Math.max(0.08, (coeff.avgErrorPct + (stallActive ? 5 : 0)) / 100);
  const p10 = Math.round(Math.max(3, p50 * (1 - uncertaintyBand)));
  const p90 = Math.round(p50 * (1 + uncertaintyBand * 1.25));

  const finishTime = new Date(Date.now() + p50 * 60 * 1000);
  const weatherPenaltyPct = Math.round((weatherMultiplier - 1) * 100);

  const confidenceLabel: EtaPrediction['confidenceLabel'] =
    coeff.sampleCount >= 3 ? 'High' : coeff.sampleCount >= 1 ? 'Moderate' : 'Low';

  const explanation = stallActive
    ? `Currently inside evaporative stall (${profile.stallStartF}–${profile.stallEndF}°F). ${probe.wrapped ? 'Wrapped buffer applied.' : 'Wrapping will shave ~25–40 min.'}`
    : `${coeff.sampleCount > 0 ? `Calibrated on ${coeff.sampleCount} past ${profile.label.toLowerCase()} cook${coeff.sampleCount > 1 ? 's' : ''}` : 'Using thermal baseline (no matching past cooks yet)'} with ${weatherPenaltyPct >= 0 ? '+' : ''}${weatherPenaltyPct}% weather adjustment.`;

  return {
    remainingMinutesP50: p50,
    remainingMinutesP10: p10,
    remainingMinutesP90: p90,
    estimatedFinishIso: finishTime.toISOString(),
    stallActive,
    stallRemainingMin: Math.round(stallRemainingMin),
    weatherPenaltyPct,
    confidenceLabel,
    basedOnCookCount: coeff.sampleCount,
    explanation,
  };
}

/**
 * Computes a complete future cook plan (start time, stall window, fuel estimate)
 * working backward from a desired serving time.
 */
export function buildSessionPlan(params: {
  cut: MeatCutId;
  weightLb: number;
  pitTempF: number;
  ambientTempF: number;
  windMph: number;
  humidityPct: number;
  wrapped: boolean;
  serveTimeHHMM: string;
  modelStats: LearnedModelStats;
}) {
  const {
    cut,
    weightLb,
    pitTempF,
    ambientTempF,
    windMph,
    humidityPct,
    wrapped,
    serveTimeHHMM,
    modelStats,
  } = params;
  const profile = MEAT_PROFILES[cut];
  const coeff = modelStats.cutCoefficients[cut];

  const pitFactor = Math.pow(225 / Math.max(150, pitTempF), 1.28);
  const ambientMult = Math.max(0.92, 1 + (65 - ambientTempF) * 0.0028);
  const windMult = 1 + Math.max(0, windMph - 5) * 0.0085;
  const humidityMult = Math.max(0.96, 1 + (55 - humidityPct) * 0.0008);
  const wrapMult = wrapped ? 0.91 : 1.0;

  const totalMinutes = Math.round(
    weightLb * coeff.learnedHoursPerLb * 60 * pitFactor * ambientMult * windMult * humidityMult * wrapMult
  );
  const restMinutes = profile.restMinutes;
  const preheatMinutes = 25;

  const weatherDeltaPct = Math.round((ambientMult * windMult * humidityMult - 1) * 100);
  const fuelPerHour =
    profile.fuelLabel === 'kWh'
      ? 0.55 * (1 + Math.max(0, 65 - ambientTempF) * 0.009)
      : (pitTempF / 225) * 1.15 * (1 + Math.max(0, 65 - ambientTempF) * 0.007 + windMph * 0.012);
  const estimatedFuel = Number(((totalMinutes / 60) * fuelPerHour + 0.6).toFixed(1));

  // Parse serve time HH:MM into minutes since midnight
  const [hh, mm] = serveTimeHHMM.split(':').map((n) => parseInt(n, 10) || 0);
  const serveMinOfDay = hh * 60 + mm;
  const totalLeadMin = preheatMinutes + totalMinutes + restMinutes;
  const fireStartMinRaw = serveMinOfDay - totalLeadMin;
  const dayOffset = Math.floor(fireStartMinRaw / 1440);
  const fireStartMod = ((fireStartMinRaw % 1440) + 1440) % 1440;
  const meatOnMod = (fireStartMod + preheatMinutes) % 1440;
  const pullMod = (meatOnMod + totalMinutes) % 1440;

  const fmtMod = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

  return {
    totalMinutes,
    preheatMinutes,
    restMinutes,
    weatherDeltaPct,
    estimatedFuel,
    fuelLabel: profile.fuelLabel,
    stallWindowLabel:
      profile.stallStartF && profile.stallEndF
        ? `${profile.stallStartF}°F – ${profile.stallEndF}°F (~${Math.round(coeff.avgStallMin * wrapMult)} min)`
        : 'Minimal / no evaporative stall',
    fireStartTime: fmtMod(fireStartMod),
    fireStartDayNote: dayOffset === 0 ? 'Same day' : dayOffset === -1 ? 'Night before' : `${Math.abs(dayOffset)} days prior`,
    meatOnTime: fmtMod(meatOnMod),
    pullTime: fmtMod(pullMod),
    targetTempF: profile.defaultTargetF,
    uncertaintyMin: Math.max(15, Math.round(totalMinutes * (coeff.avgErrorPct / 100))),
  };
}
