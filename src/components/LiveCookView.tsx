import { useMemo, useState } from 'react';
import {
  BookOpen,
  Flame,
  Lightbulb,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldAlert,
  Timer,
  Wifi,
  Wind,
} from 'lucide-react';
import {
  MEAT_PROFILES,
  RECIPE_PRESETS,
  formatClockTimer,
  formatDuration,
  formatTemp,
  getModelById,
  toDisplayTemp,
} from '../data/models';
import { predictProbeEta } from '../lib/etaEngine';
import type {
  AddonOptions,
  CookEvent,
  LearnedModelStats,
  MeatCutId,
  RecipePreset,
  SmokerDevice,
  TelemetryPoint,
  WeatherSnapshot,
} from '../types/hearthbridge';
import { LiveTempChart } from './Charts';

interface LiveCookViewProps {
  devices: SmokerDevice[];
  activeDevice: SmokerDevice;
  onSelectDevice: (id: string) => void;
  onUpdateDevice: (updater: (d: SmokerDevice) => SmokerDevice) => void;
  telemetryPoints: TelemetryPoint[];
  events: CookEvent[];
  onLogEvent: (event: Omit<CookEvent, 'id'>) => void;
  weather: WeatherSnapshot;
  modelStats: LearnedModelStats;
  options: AddonOptions;
  simRunning: boolean;
  onToggleSim: () => void;
  onTriggerStaleTest: () => void;
  onEmitToast: (title: string, message: string, severity?: 'info' | 'warning' | 'danger' | 'nominal') => void;
}

export function LiveCookView({
  devices,
  activeDevice,
  onSelectDevice,
  onUpdateDevice,
  telemetryPoints,
  events,
  onLogEvent,
  weather,
  modelStats,
  options,
  simRunning,
  onToggleSim,
  onTriggerStaleTest,
  onEmitToast,
}: LiveCookViewProps) {
  const [showRecipes, setShowRecipes] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [showWeatherOverlay, setShowWeatherOverlay] = useState(true);
  const [timerMinutesDraft, setTimerMinutesDraft] = useState(60);

  const model = getModelById(activeDevice.modelId);
  const unit = options.tempUnit;

  const probeEtas = useMemo(() => {
    const elapsed = telemetryPoints.length > 0 ? telemetryPoints[telemetryPoints.length - 1].minuteOffset : 0;
    return activeDevice.probes.map((probe) =>
      probe.connected
        ? predictProbeEta({
            probe,
            pitTempF: activeDevice.currentPitTempF,
            weather,
            modelStats,
            elapsedMinutes: elapsed,
          })
        : null
    );
  }, [activeDevice.probes, activeDevice.currentPitTempF, weather, modelStats, telemetryPoints]);

  const primaryEtaIdx = useMemo(() => {
    let best = -1;
    let maxRem = -1;
    probeEtas.forEach((eta, idx) => {
      if (eta && eta.remainingMinutesP50 > maxRem) {
        maxRem = eta.remainingMinutesP50;
        best = idx;
      }
    });
    return best;
  }, [probeEtas]);

  const primaryEta = primaryEtaIdx >= 0 ? probeEtas[primaryEtaIdx] : null;
  const pitDeltaF = activeDevice.currentPitTempF - activeDevice.targetPitTempF;
  const isStale = activeDevice.lastHeartbeatSecAgo >= options.staleThresholdSec;
  const firmwareUpdateAvailable = activeDevice.firmware !== activeDevice.latestFirmware;

  const adjustPitTarget = (deltaF: number) => {
    onUpdateDevice((d) => ({
      ...d,
      targetPitTempF: Math.min(model.maxTempF, Math.max(model.minTempF, d.targetPitTempF + deltaF)),
    }));
  };

  const handleApplyRecipe = (recipe: RecipePreset) => {
    onUpdateDevice((d) => ({
      ...d,
      targetPitTempF: Math.min(model.maxTempF, Math.max(model.minTempF, recipe.pitTempF)),
      timerDurationSec: recipe.timerMinutes * 60,
      timerRemainingSec: recipe.timerMinutes * 60,
      timerRunning: true,
      probes: d.probes.map((p, idx) =>
        idx === 0
          ? {
              ...p,
              connected: true,
              cut: recipe.cut,
              label: recipe.name.split(' ').slice(-1)[0],
              targetTempF: recipe.targetInternalF,
            }
          : p
      ),
    }));
    onLogEvent({
      minuteOffset: telemetryPoints[telemetryPoints.length - 1]?.minuteOffset ?? 0,
      type: 'temp_change',
      label: `Applied recipe: ${recipe.name}`,
      detail: `Pit ${formatTemp(recipe.pitTempF, unit)} · Pull ${formatTemp(recipe.targetInternalF, unit)}`,
    });
    onEmitToast('Recipe preset applied', `${recipe.name} synced to ${activeDevice.alias}.`, 'nominal');
    setShowRecipes(false);
  };

  const handleSafePowerToggle = () => {
    if (!activeDevice.powerOn && options.safetyLockRemotePowerOn) {
      onEmitToast(
        'Remote power-on locked',
        'Disabled by safety_lock_remote_power_on to prevent unattended ignition. Disable in Add-on Package settings only if safe.',
        'warning'
      );
      return;
    }
    onUpdateDevice((d) => ({
      ...d,
      powerOn: !d.powerOn,
      fanDutyPct: !d.powerOn ? 25 : 0,
    }));
    onEmitToast(
      activeDevice.powerOn ? 'Shutdown requested' : 'Power enabled',
      `${activeDevice.alias} command queued via Home Assistant bridge.`,
      activeDevice.powerOn ? 'info' : 'nominal'
    );
  };

  const activeElapsed = telemetryPoints[telemetryPoints.length - 1]?.minuteOffset ?? 0;

  return (
    <div className="space-y-6">
      {/* Device selector & control strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
            {devices.map((dev) => (
              <button
                key={dev.id}
                type="button"
                onClick={() => onSelectDevice(dev.id)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  dev.id === activeDevice.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {dev.alias}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
            <span>{model.name}</span>
            <span aria-hidden="true">·</span>
            <span>{model.protocolLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums flex items-center gap-1">
              <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
              {activeDevice.wifiRssiDbm} dBm
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRecipes((v) => !v)}
            className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-subtle transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            Recipe Presets
          </button>
          <button
            type="button"
            onClick={onToggleSim}
            className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              simRunning
                ? 'bg-surface-subtle text-ink border border-line hover:bg-line/50'
                : 'bg-accent text-white hover:bg-accent-hover'
            }`}
          >
            {simRunning ? <Pause className="w-3.5 h-3.5" aria-hidden="true" /> : <Play className="w-3.5 h-3.5" aria-hidden="true" />}
            {simRunning ? 'Pause Demo Feed' : 'Resume Demo Feed'}
          </button>
        </div>
      </div>

      {/* Stale data safety warning (only when active) */}
      {isStale && (
        <div
          role="alert"
          className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-ink">
                Stale WiFi heartbeat ({activeDevice.lastHeartbeatSecAgo}s since last AWS IoT timestamp)
              </p>
              <p className="text-xs text-ink-muted">
                Masterbuilt controllers can freeze WiFi telemetry while continuing to burn charcoal. Physically inspect the pit before assuming shutdown.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onUpdateDevice((d) => ({ ...d, lastHeartbeatSecAgo: 3 }))}
            className="whitespace-nowrap shrink-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-subtle"
          >
            Simulate Recovery
          </button>
        </div>
      )}

      {/* Recipe Presets inline panel */}
      {showRecipes && (
        <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">Built-in Cook Presets</h2>
              <p className="text-xs text-ink-muted">
                Matches Masterbuilt app presets — sets target pit temp, primary probe pull temp, and timer.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRecipes(false)}
              className="text-xs text-ink-muted hover:text-ink px-2 py-1"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {RECIPE_PRESETS.map((recipe) => (
              <div
                key={recipe.id}
                className="flex flex-col justify-between gap-3 border-t border-line pt-3"
              >
                <div className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-ink">{recipe.name}</h3>
                    <span className="font-mono text-xs text-ink-faint tabular-nums shrink-0">
                      {recipe.estDurationRange}
                    </span>
                  </div>
                  <p className="text-xs text-ink-faint">
                    Pit {formatTemp(recipe.pitTempF, unit)} · Pull {formatTemp(recipe.targetInternalF, unit)} · {recipe.woodPairing}
                  </p>
                  <p className="text-xs text-ink-muted leading-relaxed">{recipe.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleApplyRecipe(recipe)}
                  className="self-start whitespace-nowrap rounded-lg bg-surface-subtle hover:bg-accent hover:text-white px-3 py-1.5 text-xs font-medium text-ink transition-colors"
                >
                  Apply to Smoker
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Dominant 4-metric instrument summary row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-line bg-surface p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Chamber Temperature</span>
            <span className={activeDevice.powerOn ? 'text-nominal font-medium' : 'text-ink-faint'}>
              {activeDevice.powerOn ? 'Heating Active' : 'Standby'}
            </span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono text-4xl font-semibold tracking-tight text-ink tabular-nums">
              {toDisplayTemp(activeDevice.currentPitTempF, unit).toFixed(0)}°{unit}
            </span>
            <span
              className={`font-mono text-xs tabular-nums ${
                Math.abs(pitDeltaF) > 15 ? 'text-danger' : 'text-ink-muted'
              }`}
            >
              {pitDeltaF >= 0 ? '+' : ''}
              {(unit === 'C' ? (pitDeltaF * 5) / 9 : pitDeltaF).toFixed(0)}°{unit} vs tgt
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-line">
            <span className="text-xs text-ink-faint font-mono tabular-nums">
              Target {formatTemp(activeDevice.targetPitTempF, unit)}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Decrease target temperature 5 degrees"
                onClick={() => adjustPitTarget(-5)}
                className="w-8 h-8 rounded-md border border-line bg-surface-subtle hover:bg-line/70 flex items-center justify-center text-ink"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Increase target temperature 5 degrees"
                onClick={() => adjustPitTarget(5)}
                className="w-8 h-8 rounded-md border border-line bg-surface-subtle hover:bg-line/70 flex items-center justify-center text-ink"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Estimated Remaining</span>
            <span className="text-ink-faint">
              {primaryEta ? `${primaryEta.confidenceLabel} confidence` : 'No active probe'}
            </span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="font-mono text-4xl font-semibold tracking-tight text-ink tabular-nums">
              {primaryEta ? formatDuration(primaryEta.remainingMinutesP50) : '—'}
            </span>
            {primaryEta && primaryEta.stallActive && (
              <span className="text-xs font-medium text-warning">In stall</span>
            )}
          </div>
          <div className="pt-1 border-t border-line text-xs text-ink-faint tabular-nums">
            {primaryEta ? (
              <span>
                Finish ~
                {new Date(primaryEta.estimatedFinishIso).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}{' '}
                · Range {formatDuration(primaryEta.remainingMinutesP10)}–{formatDuration(primaryEta.remainingMinutesP90)}
              </span>
            ) : (
              <span>Connect a probe with a target to compute ETA.</span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Cook Timer</span>
            <span className="text-ink-faint">{activeDevice.timerRunning ? 'Counting down' : 'Paused'}</span>
          </div>
          <div className="font-mono text-3xl xl:text-4xl font-semibold tracking-tight text-ink tabular-nums">
            {formatClockTimer(activeDevice.timerRemainingSec)}
          </div>
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-line">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onUpdateDevice((d) => ({ ...d, timerRunning: !d.timerRunning }))}
                className="whitespace-nowrap rounded-md border border-line bg-surface-subtle hover:bg-line/70 px-2.5 py-1 text-xs font-medium text-ink"
              >
                {activeDevice.timerRunning ? 'Pause' : 'Start'}
              </button>
              <button
                type="button"
                aria-label="Reset cook timer"
                onClick={() =>
                  onUpdateDevice((d) => ({
                    ...d,
                    timerRemainingSec: d.timerDurationSec,
                    timerRunning: false,
                  }))
                }
                className="w-7 h-7 rounded-md border border-line bg-surface-subtle hover:bg-line/70 flex items-center justify-center text-ink-muted hover:text-ink"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateDevice((d) => ({
                  ...d,
                  timerDurationSec: timerMinutesDraft * 60,
                  timerRemainingSec: timerMinutesDraft * 60,
                  timerRunning: true,
                }))
              }
              className="inline-flex items-center gap-1 text-xs text-accent hover:underline whitespace-nowrap"
            >
              <Timer className="w-3.5 h-3.5" aria-hidden="true" />
              Set {timerMinutesDraft}m
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Outdoor Weather</span>
            <span className="text-ink-faint">{weather.condition}</span>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="font-mono text-4xl font-semibold tracking-tight text-ink tabular-nums">
              {formatTemp(weather.ambientTempF, unit)}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-xs text-ink-muted tabular-nums">
              <Wind className="w-3.5 h-3.5" aria-hidden="true" />
              {weather.windMph} mph
            </span>
          </div>
          <div className="pt-1 border-t border-line text-xs text-ink-faint font-mono tabular-nums">
            {weather.humidityPct}% RH · {weather.pressureInHg.toFixed(2)} inHg · Fan {activeDevice.fanDutyPct}%
          </div>
        </div>
      </div>

      {/* Main chart + hardware interlocks column split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
        <section className="xl:col-span-2 rounded-xl border border-line bg-surface p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-ink">Temperature & Weather Telemetry</h2>
              <p className="text-xs text-ink-faint">
                10-second cloud sampling synced with Open-Meteo ambient conditions · Demo cook stream
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showWeatherOverlay}
                onChange={(e) => setShowWeatherOverlay(e.target.checked)}
                className="accent-[var(--hb-accent)]"
              />
              Show ambient curve
            </label>
          </div>

          <LiveTempChart
            points={telemetryPoints}
            targetPitTempF={activeDevice.targetPitTempF}
            probes={activeDevice.probes}
            unit={unit}
            showWeatherOverlay={showWeatherOverlay}
          />

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted pt-2 border-t border-line">
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-0.5 bg-ink inline-block" aria-hidden="true" />
              Chamber Pit
            </span>
            {activeDevice.probes
              .filter((p) => p.connected)
              .map((p) => (
                <span key={p.id} className="inline-flex items-center gap-2">
                  <span
                    className="w-3 h-0.5 inline-block"
                    style={{ backgroundColor: p.color }}
                    aria-hidden="true"
                  />
                  {p.label}
                </span>
              ))}
            {showWeatherOverlay && (
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-0.5 border-t border-dashed border-ink-faint inline-block" aria-hidden="true" />
                Outdoor Ambient
              </span>
            )}
          </div>
        </section>

        {/* Controls, Interlocks, and Safety */}
        <section className="rounded-xl border border-line bg-surface p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">Hardware Controls</h2>
              <span className="text-xs font-mono text-ink-faint tabular-nums">
                FW {activeDevice.firmware}
                {firmwareUpdateAvailable ? ` → ${activeDevice.latestFirmware}` : ''}
              </span>
            </div>

            {/* Target slider */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="pit-target-range" className="text-ink-muted">
                  Chamber setpoint
                </label>
                <span className="font-mono font-medium text-ink tabular-nums">
                  {formatTemp(activeDevice.targetPitTempF, unit)}
                </span>
              </div>
              <input
                id="pit-target-range"
                type="range"
                min={model.minTempF}
                max={model.maxTempF}
                step={5}
                value={activeDevice.targetPitTempF}
                onChange={(e) =>
                  onUpdateDevice((d) => ({ ...d, targetPitTempF: Number(e.target.value) }))
                }
                className="w-full accent-[var(--hb-accent)]"
              />
              <div className="flex justify-between text-[11px] font-mono text-ink-faint tabular-nums">
                <span>{formatTemp(model.minTempF, unit)}</span>
                <span>{formatTemp(Math.round((model.minTempF + model.maxTempF) / 2), unit)}</span>
                <span>{formatTemp(model.maxTempF, unit)}</span>
              </div>
            </div>

            {/* Timer preset input */}
            <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
              <label htmlFor="timer-draft" className="text-xs text-ink-muted">
                Quick timer duration (min)
              </label>
              <input
                id="timer-draft"
                type="number"
                min={5}
                max={1440}
                step={5}
                value={timerMinutesDraft}
                onChange={(e) => setTimerMinutesDraft(Math.max(5, Number(e.target.value) || 5))}
                className="w-24 rounded-md border border-line bg-canvas px-2.5 py-1.5 text-right font-mono text-xs text-ink tabular-nums"
              />
            </div>

            {/* Hardware state rows (unboxed, clean dividers) */}
            <div className="divide-y divide-line border-t border-b border-line text-xs">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Fan / element duty</span>
                <span className="font-mono text-ink tabular-nums">{activeDevice.fanDutyPct}%</span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Chamber lid switch</span>
                <span className={activeDevice.lidOpen ? 'text-warning font-medium' : 'text-nominal'}>
                  {activeDevice.lidOpen ? 'Open' : 'Closed'}
                </span>
              </div>
              {model.hasHopperSwitch && (
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-muted">Charcoal hopper lid</span>
                  <span className={activeDevice.hopperOpen ? 'text-warning font-medium' : 'text-nominal'}>
                    {activeDevice.hopperOpen ? 'Open' : 'Latched'}
                  </span>
                </div>
              )}
              {model.hasAshDoorSwitch && (
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-ink-muted">Ash tray door</span>
                  <span className={activeDevice.ashDoorOpen ? 'text-warning font-medium' : 'text-nominal'}>
                    {activeDevice.ashDoorOpen ? 'Open' : 'Latched'}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Cloud heartbeat age</span>
                <span className={`font-mono tabular-nums ${isStale ? 'text-danger font-medium' : 'text-ink'}`}>
                  {activeDevice.lastHeartbeatSecAgo}s ago
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSafePowerToggle}
                className={`flex-1 whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  activeDevice.powerOn
                    ? 'border border-danger/40 bg-danger/10 text-danger hover:bg-danger/20'
                    : 'bg-accent text-white hover:bg-accent-hover'
                }`}
              >
                <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                {activeDevice.powerOn ? 'Power Off Smoker' : 'Power On (Locked)'}
              </button>
              {model.hasChamberLight && (
                <button
                  type="button"
                  onClick={() => onUpdateDevice((d) => ({ ...d, lightOn: !d.lightOn }))}
                  className={`whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    activeDevice.lightOn
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface-subtle text-ink hover:bg-line/60'
                  }`}
                >
                  <Lightbulb className="w-3.5 h-3.5" aria-hidden="true" />
                  Light {activeDevice.lightOn ? 'On' : 'Off'}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onTriggerStaleTest}
              className="whitespace-nowrap rounded-lg border border-line bg-surface-subtle px-3 py-1.5 text-xs text-ink-muted hover:text-ink transition-colors"
            >
              Simulate WiFi Stale-Data Crash
            </button>
          </div>
        </section>
      </div>

      {/* Meat Probes Table & Target Controls */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-line">
          <div>
            <h2 className="text-base font-semibold text-ink">Meat Probes & Learned ETAs</h2>
            <p className="text-xs text-ink-faint">
              Calibrated against {modelStats.totalCooks} logged cook sessions with ambient temp & wind compensation
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-ink-faint font-normal">
                <th className="py-2.5 px-5 font-medium">Probe</th>
                <th className="py-2.5 px-3 font-medium">Cut Profile</th>
                <th className="py-2.5 px-3 font-medium text-right">Weight</th>
                <th className="py-2.5 px-3 font-medium text-right">Current</th>
                <th className="py-2.5 px-3 font-medium text-right">Target</th>
                <th className="py-2.5 px-3 font-medium">Wrapped</th>
                <th className="py-2.5 px-5 font-medium text-right">Learned ETA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {activeDevice.probes.map((probe, idx) => {
                const eta = probeEtas[idx];
                const isDone = probe.connected && probe.currentTempF >= probe.targetTempF;
                return (
                  <tr key={probe.id} className="hover:bg-surface-subtle/50 transition-colors">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: probe.connected ? probe.color : 'var(--hb-line-strong)' }}
                          aria-hidden="true"
                        />
                        <span className="font-medium text-ink whitespace-nowrap">{probe.label}</span>
                        {!probe.connected && (
                          <span className="text-xs text-ink-faint">Unplugged</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        aria-label={`Select cut for ${probe.label}`}
                        value={probe.cut}
                        disabled={!probe.connected}
                        onChange={(e) => {
                          const newCut = e.target.value as MeatCutId;
                          onUpdateDevice((d) => ({
                            ...d,
                            probes: d.probes.map((p) =>
                              p.id === probe.id
                                ? { ...p, cut: newCut, targetTempF: MEAT_PROFILES[newCut].defaultTargetF }
                                : p
                            ),
                          }));
                        }}
                        className="rounded-md border border-line bg-canvas px-2 py-1 text-xs text-ink disabled:opacity-50"
                      >
                        {Object.values(MEAT_PROFILES).map((mp) => (
                          <option key={mp.id} value={mp.id}>
                            {mp.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs text-ink-muted tabular-nums">
                      {probe.connected ? (
                        <input
                          type="number"
                          step="0.5"
                          min="0.5"
                          max="30"
                          aria-label={`Weight in lb for ${probe.label}`}
                          value={probe.weightLb}
                          onChange={(e) => {
                            const w = Math.max(0.5, Number(e.target.value) || 1);
                            onUpdateDevice((d) => ({
                              ...d,
                              probes: d.probes.map((p) =>
                                p.id === probe.id ? { ...p, weightLb: w } : p
                              ),
                            }));
                          }}
                          className="w-16 rounded-md border border-line bg-canvas px-1.5 py-1 text-right font-mono text-xs text-ink tabular-nums"
                        />
                      ) : (
                        '—'
                      )}
                      {probe.connected ? ' lb' : ''}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-sm font-semibold tabular-nums text-ink">
                      {probe.connected ? formatTemp(probe.currentTempF, unit, 1) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                      {probe.connected ? (
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Decrease target for ${probe.label}`}
                            onClick={() =>
                              onUpdateDevice((d) => ({
                                ...d,
                                probes: d.probes.map((p) =>
                                  p.id === probe.id ? { ...p, targetTempF: Math.max(100, p.targetTempF - 1) } : p
                                ),
                              }))
                            }
                            className="w-6 h-6 rounded border border-line bg-surface-subtle flex items-center justify-center text-ink-muted hover:text-ink"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-11 text-center text-ink">
                            {formatTemp(probe.targetTempF, unit)}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase target for ${probe.label}`}
                            onClick={() =>
                              onUpdateDevice((d) => ({
                                ...d,
                                probes: d.probes.map((p) =>
                                  p.id === probe.id ? { ...p, targetTempF: Math.min(250, p.targetTempF + 1) } : p
                                ),
                              }))
                            }
                            className="w-6 h-6 rounded border border-line bg-surface-subtle flex items-center justify-center text-ink-muted hover:text-ink"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {probe.connected ? (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateDevice((d) => ({
                              ...d,
                              probes: d.probes.map((p) =>
                                p.id === probe.id ? { ...p, wrapped: !p.wrapped } : p
                              ),
                            }));
                            onLogEvent({
                              minuteOffset: activeElapsed,
                              type: 'wrap',
                              label: `${!probe.wrapped ? 'Wrapped' : 'Unwrapped'} ${probe.label}`,
                              detail: `At ${formatTemp(probe.currentTempF, unit, 1)}`,
                            });
                          }}
                          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium border transition-colors ${
                            probe.wrapped
                              ? 'border-accent bg-accent-soft text-accent'
                              : 'border-line bg-surface-subtle text-ink-muted hover:text-ink'
                          }`}
                        >
                          {probe.wrapped ? 'Wrapped' : 'Unwrapped'}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 px-5 text-right tabular-nums">
                      {isDone ? (
                        <span className="text-xs font-semibold text-nominal">Done — Pull & Rest</span>
                      ) : eta ? (
                        <div className="flex flex-col items-end">
                          <span className="font-mono text-xs font-medium text-ink">
                            {formatDuration(eta.remainingMinutesP50)}
                            {eta.stallActive ? ' (stall)' : ''}
                          </span>
                          <span className="text-[11px] text-ink-faint">
                            P10–P90: {formatDuration(eta.remainingMinutesP10)}–{formatDuration(eta.remainingMinutesP90)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-ink-faint">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cook Session Event Journal */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Session Journal</h2>
            <p className="text-xs text-ink-faint">
              Tag wraps, spritzes, and hopper refills so the ETA learner separates human events from weather drift.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['wrap', 'Log Wrap'],
                ['spritz', 'Log Spritz'],
                ['fuel', 'Refilled Hopper'],
                ['lid_open', 'Opened Lid'],
              ] as const
            ).map(([type, label]) => (
              <button
                key={type}
                type="button"
                onClick={() => {
                  onLogEvent({
                    minuteOffset: activeElapsed,
                    type,
                    label,
                    detail: `Pit ${formatTemp(activeDevice.currentPitTempF, unit)} · ${weather.windMph} mph wind`,
                  });
                  onEmitToast('Journal event recorded', label, 'info');
                }}
                className="whitespace-nowrap rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-1.5 text-xs font-medium text-ink transition-colors"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!noteInput.trim()) return;
            onLogEvent({
              minuteOffset: activeElapsed,
              type: 'note',
              label: noteInput.trim(),
            });
            setNoteInput('');
          }}
        >
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Add cook note (e.g., positioned windbreak on west side)..."
            className="flex-1 min-w-[220px] rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink placeholder:text-ink-faint"
          />
          <button
            type="submit"
            className="whitespace-nowrap rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-medium text-white transition-colors"
          >
            Save Note
          </button>
        </form>

        <div className="divide-y divide-line border-t border-line max-h-48 overflow-y-auto">
          {events.length === 0 ? (
            <p className="py-4 text-xs text-ink-faint">No events logged in this session yet.</p>
          ) : (
            [...events].reverse().map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-xs">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-ink-faint tabular-nums">
                    +{Math.floor(ev.minuteOffset / 60)}h{String(ev.minuteOffset % 60).padStart(2, '0')}m
                  </span>
                  <span className="font-medium text-ink">{ev.label}</span>
                  {ev.detail && <span className="text-ink-faint">{ev.detail}</span>}
                </div>
                <span className="text-ink-faint capitalize">{ev.type.replace('_', ' ')}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
