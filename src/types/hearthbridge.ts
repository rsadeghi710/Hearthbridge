export type TempUnit = 'F' | 'C';

export type ProtocolFamily = 'aws_iot_v2' | 'classic_mes_v1';

export type SmokerCategory =
  | 'Gravity Charcoal'
  | 'AutoIgnite Charcoal'
  | 'Digital Electric';

export interface SmokerModelSpec {
  id: string;
  name: string;
  series: string;
  category: SmokerCategory;
  protocol: ProtocolFamily;
  protocolLabel: string;
  maxTempF: number;
  minTempF: number;
  probeCount: number;
  hasFanDuty: boolean;
  hasHopperSwitch: boolean;
  hasAshDoorSwitch: boolean;
  hasChamberLight: boolean;
  hasRemotePowerOff: boolean;
  bleFallback: boolean;
  notes: string;
}

export type MeatCutId =
  | 'brisket'
  | 'pork_butt'
  | 'pork_ribs'
  | 'beef_ribs'
  | 'chicken_whole'
  | 'turkey_breast'
  | 'tri_tip'
  | 'salmon'
  | 'custom';

export interface MeatCutProfile {
  id: MeatCutId;
  label: string;
  defaultTargetF: number;
  carryoverF: number;
  stallStartF: number | null;
  stallEndF: number | null;
  baseHoursPerLbAt225: number;
  recommendedPitF: number;
  restMinutes: number;
  fuelLabel: 'lb charcoal' | 'lb pellets' | 'kWh';
}

export interface WeatherSnapshot {
  timestamp: string;
  ambientTempF: number;
  feelsLikeF: number;
  humidityPct: number;
  windMph: number;
  windGustMph: number;
  pressureInHg: number;
  precipIn: number;
  condition: string;
}

export interface TelemetryPoint {
  minuteOffset: number;
  timestamp: string;
  pitTempF: number;
  targetPitTempF: number;
  fanDutyPct: number;
  probesF: (number | null)[];
  ambientTempF: number;
  windMph: number;
  humidityPct: number;
  pressureInHg: number;
}

export interface CookEvent {
  id: string;
  minuteOffset: number;
  type: 'wrap' | 'spritz' | 'fuel' | 'temp_change' | 'lid_open' | 'stall' | 'note';
  label: string;
  detail?: string;
}

export interface ProbeState {
  id: number;
  label: string;
  connected: boolean;
  cut: MeatCutId;
  weightLb: number;
  currentTempF: number;
  targetTempF: number;
  carryoverAlertOffsetF: number;
  color: string;
  startTempF: number;
  wrapped: boolean;
}

export interface SmokerDevice {
  id: string;
  alias: string;
  modelId: string;
  serial: string;
  firmware: string;
  latestFirmware: string;
  wifiRssiDbm: number;
  lastHeartbeatSecAgo: number;
  powerOn: boolean;
  lightOn: boolean;
  lidOpen: boolean;
  hopperOpen: boolean;
  ashDoorOpen: boolean;
  errorCode: string | null;
  targetPitTempF: number;
  currentPitTempF: number;
  fanDutyPct: number;
  timerDurationSec: number;
  timerRemainingSec: number;
  timerRunning: boolean;
  probes: ProbeState[];
}

export interface CookSessionRecord {
  id: string;
  title: string;
  date: string;
  modelId: string;
  cut: MeatCutId;
  weightLb: number;
  avgPitTempF: number;
  targetPitTempF: number;
  startInternalF: number;
  finalInternalF: number;
  wrapped: boolean;
  wrapTempF: number | null;
  durationMinutes: number;
  stallDurationMinutes: number;
  fuelUsedLb: number;
  fuelUnit: 'lb charcoal' | 'lb pellets' | 'kWh';
  avgDutyPct: number;
  weatherStart: WeatherSnapshot;
  weatherAvgAmbientF: number;
  weatherAvgWindMph: number;
  weatherAvgHumidityPct: number;
  weatherAvgPressureInHg: number;
  weatherCondition: string;
  rating: number;
  notes: string;
  isSample?: boolean;
  events: CookEvent[];
  points: TelemetryPoint[];
}

export interface RecipePreset {
  id: string;
  name: string;
  cut: MeatCutId;
  pitTempF: number;
  targetInternalF: number;
  estDurationRange: string;
  woodPairing: string;
  wrapAtF: number | null;
  timerMinutes: number;
  summary: string;
  steps: string[];
}

export interface EtaPrediction {
  remainingMinutesP50: number;
  remainingMinutesP10: number;
  remainingMinutesP90: number;
  estimatedFinishIso: string;
  stallActive: boolean;
  stallRemainingMin: number;
  weatherPenaltyPct: number;
  confidenceLabel: 'Low' | 'Moderate' | 'High';
  basedOnCookCount: number;
  explanation: string;
}

export interface LearnedModelStats {
  totalCooks: number;
  cutCoefficients: Record<
    MeatCutId,
    {
      sampleCount: number;
      learnedHoursPerLb: number;
      baseHoursPerLb: number;
      avgStallMin: number;
      avgErrorPct: number;
    }
  >;
  ambientSensitivityPctPer10F: number;
  windSensitivityPctPer10Mph: number;
  wrapSpeedupPct: number;
  avgPitDutyAt65F: number;
  avgPitDutyPer10FDrop: number;
}

export interface AlertRule {
  id: string;
  name: string;
  kind:
    | 'pit_drop'
    | 'pit_spike'
    | 'probe_doneness'
    | 'probe_early'
    | 'stall_detected'
    | 'fuel_check'
    | 'stale_watchdog'
    | 'door_open';
  enabled: boolean;
  threshold: number;
  unitLabel: string;
  cooldownMinutes: number;
  notifyServices: string[];
  critical: boolean;
  description: string;
}

export interface AddonOptions {
  tempUnit: TempUnit;
  pollIntervalSec: number;
  weatherEnabled: boolean;
  weatherLatitude: number;
  weatherLongitude: number;
  weatherPollMinutes: number;
  mqttDiscoveryPrefix: string;
  mqttTopicPrefix: string;
  staleThresholdSec: number;
  enableClassicMesSupport: boolean;
  enableBleFallback: boolean;
  safetyLockRemotePowerOn: boolean;
  historyRetentionDays: number;
  cloudHistoryBackfill: boolean;
  ingressPort: number;
  notifyTarget: string;
  enableAutoEtaLearning: boolean;
  logLevel: 'info' | 'debug' | 'warning';
}

export interface ToastNotice {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'danger' | 'nominal';
  timestamp: string;
}

export type AppView =
  | 'live'
  | 'history'
  | 'weather'
  | 'alerts'
  | 'package';
