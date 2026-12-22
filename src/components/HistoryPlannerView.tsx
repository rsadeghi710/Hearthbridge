import { useMemo, useState } from 'react';
import { CalendarClock, Plus, Trash2, Upload } from 'lucide-react';
import {
  MEAT_PROFILES,
  SMOKER_MODELS,
  formatDuration,
  formatTemp,
  getModelById,
} from '../data/models';
import { buildSessionPlan } from '../lib/etaEngine';
import type {
  AddonOptions,
  CookSessionRecord,
  LearnedModelStats,
  MeatCutId,
} from '../types/hearthbridge';

interface HistoryPlannerViewProps {
  sessions: CookSessionRecord[];
  modelStats: LearnedModelStats;
  options: AddonOptions;
  onAddSession: (session: CookSessionRecord) => void;
  onDeleteSession: (id: string) => void;
  onImportSessions: (imported: CookSessionRecord[]) => void;
  onEmitToast: (title: string, message: string, severity?: 'info' | 'warning' | 'danger' | 'nominal') => void;
}

export function HistoryPlannerView({
  sessions,
  modelStats,
  options,
  onAddSession,
  onDeleteSession,
  onImportSessions,
  onEmitToast,
}: HistoryPlannerViewProps) {
  const unit = options.tempUnit;

  // Planner state
  const [planCut, setPlanCut] = useState<MeatCutId>('brisket');
  const [planWeight, setPlanWeight] = useState(13);
  const [planPitF, setPlanPitF] = useState(225);
  const [planAmbientF, setPlanAmbientF] = useState(46);
  const [planWindMph, setPlanWindMph] = useState(10);
  const [planHumidity, setPlanHumidity] = useState(60);
  const [planWrapped, setPlanWrapped] = useState(true);
  const [planServeTime, setPlanServeTime] = useState('17:30');

  // New cook form
  const [showAddForm, setShowAddForm] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCut, setDraftCut] = useState<MeatCutId>('pork_butt');
  const [draftModel, setDraftModel] = useState('mb-gravity-800');
  const [draftWeight, setDraftWeight] = useState(8.5);
  const [draftPitF, setDraftPitF] = useState(250);
  const [draftDurationMin, setDraftDurationMin] = useState(520);
  const [draftStallMin, setDraftStallMin] = useState(90);
  const [draftAmbientF, setDraftAmbientF] = useState(62);
  const [draftWindMph, setDraftWindMph] = useState(6);
  const [draftHumidity, setDraftHumidity] = useState(55);
  const [draftWrapped, setDraftWrapped] = useState(true);
  const [draftNotes, setDraftNotes] = useState('');

  const plan = useMemo(
    () =>
      buildSessionPlan({
        cut: planCut,
        weightLb: planWeight,
        pitTempF: planPitF,
        ambientTempF: planAmbientF,
        windMph: planWindMph,
        humidityPct: planHumidity,
        wrapped: planWrapped,
        serveTimeHHMM: planServeTime,
        modelStats,
      }),
    [planCut, planWeight, planPitF, planAmbientF, planWindMph, planHumidity, planWrapped, planServeTime, modelStats]
  );

  const handleSaveCook = (e: React.FormEvent) => {
    e.preventDefault();
    const profile = MEAT_PROFILES[draftCut];
    const nowIso = new Date().toISOString();
    const newSession: CookSessionRecord = {
      id: `user-${Date.now()}`,
      title: draftTitle.trim() || `${profile.label} Smoke`,
      date: nowIso.slice(0, 10),
      modelId: draftModel,
      cut: draftCut,
      weightLb: draftWeight,
      avgPitTempF: draftPitF,
      targetPitTempF: draftPitF,
      startInternalF: 42,
      finalInternalF: profile.defaultTargetF,
      wrapped: draftWrapped,
      wrapTempF: draftWrapped ? 165 : null,
      durationMinutes: draftDurationMin,
      stallDurationMinutes: draftStallMin,
      fuelUsedLb: Number(((draftDurationMin / 60) * 1.15).toFixed(1)),
      fuelUnit: profile.fuelLabel,
      avgDutyPct: Math.min(75, Math.max(15, Math.round(25 + (65 - draftAmbientF) * 0.4 + draftWindMph * 0.7))),
      weatherStart: {
        timestamp: nowIso,
        ambientTempF: draftAmbientF,
        feelsLikeF: draftAmbientF,
        humidityPct: draftHumidity,
        windMph: draftWindMph,
        windGustMph: draftWindMph + 4,
        pressureInHg: 30.02,
        precipIn: 0,
        condition: draftWindMph > 12 ? 'Breezy' : 'Clear',
      },
      weatherAvgAmbientF: draftAmbientF,
      weatherAvgWindMph: draftWindMph,
      weatherAvgHumidityPct: draftHumidity,
      weatherAvgPressureInHg: 30.02,
      weatherCondition: draftWindMph > 12 ? 'Breezy' : 'Clear',
      rating: 5,
      notes: draftNotes.trim(),
      isSample: false,
      events: [],
      points: [],
    };
    onAddSession(newSession);
    setShowAddForm(false);
    setDraftTitle('');
    setDraftNotes('');
    onEmitToast('Cook logged & model updated', `${newSession.title} added to ETA training history.`, 'nominal');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list: CookSessionRecord[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.sessions)
        ? parsed.sessions
        : [];
      if (list.length === 0) {
        onEmitToast('Import skipped', 'No cook session array found in JSON file.', 'warning');
        return;
      }
      onImportSessions(list);
      onEmitToast('Imported cook history', `Merged ${list.length} session(s) and refit ETA model.`, 'nominal');
    } catch {
      onEmitToast('Import failed', 'Could not parse JSON file. Expected HearthBridge export schema.', 'danger');
    } finally {
      e.target.value = '';
    }
  };

  const learnedRows = (Object.keys(MEAT_PROFILES) as MeatCutId[]).filter(
    (id) => id !== 'custom'
  );

  return (
    <div className="space-y-6">
      {/* Interactive Future Session Planner */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-accent" aria-hidden="true" />
              Weather-Adjusted Session Planner
            </h2>
            <p className="text-xs text-ink-faint">
              Works backward from serving time using your learned rates, rest window, and forecast outdoor weather.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">Meat cut</span>
            <select
              value={planCut}
              onChange={(e) => {
                const c = e.target.value as MeatCutId;
                setPlanCut(c);
                setPlanPitF(MEAT_PROFILES[c].recommendedPitF);
              }}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
            >
              {Object.values(MEAT_PROFILES).map((mp) => (
                <option key={mp.id} value={mp.id}>
                  {mp.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">Weight (lb)</span>
            <input
              type="number"
              min={1}
              max={25}
              step={0.5}
              value={planWeight}
              onChange={(e) => setPlanWeight(Math.max(1, Number(e.target.value) || 1))}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">Target pit temp (°F)</span>
            <input
              type="number"
              min={150}
              max={375}
              step={5}
              value={planPitF}
              onChange={(e) => setPlanPitF(Math.max(150, Number(e.target.value) || 225))}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">Target serve time</span>
            <input
              type="time"
              value={planServeTime}
              onChange={(e) => setPlanServeTime(e.target.value)}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">Forecast ambient (°F)</span>
            <input
              type="number"
              min={0}
              max={115}
              value={planAmbientF}
              onChange={(e) => setPlanAmbientF(Number(e.target.value) || 60)}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">Forecast wind (mph)</span>
            <input
              type="number"
              min={0}
              max={45}
              value={planWindMph}
              onChange={(e) => setPlanWindMph(Math.max(0, Number(e.target.value) || 0))}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-ink-muted block">Forecast humidity (%)</span>
            <input
              type="number"
              min={10}
              max={100}
              value={planHumidity}
              onChange={(e) => setPlanHumidity(Math.min(100, Math.max(10, Number(e.target.value) || 50)))}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink tabular-nums"
            />
          </label>

          <div className="flex items-end">
            <label className="w-full inline-flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={planWrapped}
                onChange={(e) => setPlanWrapped(e.target.checked)}
                className="accent-[var(--hb-accent)]"
              />
              Wrap through stall (~9% faster)
            </label>
          </div>
        </div>

        {/* Computed plan timeline */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-t border-line pt-4">
          <div>
            <p className="text-xs text-ink-faint">Light smoker at</p>
            <p className="font-mono text-2xl font-semibold text-accent tabular-nums mt-0.5">
              {plan.fireStartTime}
            </p>
            <p className="text-xs text-ink-muted">{plan.fireStartDayNote} · {plan.preheatMinutes}m preheat</p>
          </div>
          <div>
            <p className="text-xs text-ink-faint">Meat on / Pull target</p>
            <p className="font-mono text-2xl font-semibold text-ink tabular-nums mt-0.5">
              {plan.meatOnTime} → {plan.pullTime}
            </p>
            <p className="text-xs text-ink-muted">
              Pull {formatTemp(plan.targetTempF, unit)} · Rest {formatDuration(plan.restMinutes)}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-faint">Estimated duration</p>
            <p className="font-mono text-2xl font-semibold text-ink tabular-nums mt-0.5">
              {formatDuration(plan.totalMinutes)}
            </p>
            <p className="text-xs text-ink-muted">
              ±{formatDuration(plan.uncertaintyMin)} · {plan.weatherDeltaPct >= 0 ? '+' : ''}
              {plan.weatherDeltaPct}% weather shift
            </p>
          </div>
          <div>
            <p className="text-xs text-ink-faint">Estimated fuel & stall</p>
            <p className="font-mono text-2xl font-semibold text-ink tabular-nums mt-0.5">
              {plan.estimatedFuel} <span className="text-sm font-normal text-ink-muted">{plan.fuelLabel}</span>
            </p>
            <p className="text-xs text-ink-muted">{plan.stallWindowLabel}</p>
          </div>
        </div>
      </section>

      {/* Learned Thermal Model Table */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">Learned Thermal Coefficients</h2>
            <p className="text-xs text-ink-faint">
              Empirical Bayes shrinkage blends your recorded cooks with physics priors (normalized to 225°F pit, 65°F ambient, 5 mph wind).
            </p>
          </div>
          <div className="text-xs font-mono text-ink-muted tabular-nums">
            +{modelStats.avgPitDutyPer10FDrop}% duty per 10°F drop · +{modelStats.windSensitivityPctPer10Mph}% per 10 mph wind
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-ink-faint">
                <th className="py-2.5 px-5 font-medium">Cut</th>
                <th className="py-2.5 px-3 font-medium text-right">Cooks Logged</th>
                <th className="py-2.5 px-3 font-medium text-right">Physics Prior</th>
                <th className="py-2.5 px-3 font-medium text-right">Learned Rate</th>
                <th className="py-2.5 px-3 font-medium text-right">Avg Stall</th>
                <th className="py-2.5 px-5 font-medium text-right">Uncertainty Band</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {learnedRows.map((cutId) => {
                const c = modelStats.cutCoefficients[cutId];
                return (
                  <tr key={cutId} className="hover:bg-surface-subtle/50">
                    <td className="py-2.5 px-5 font-medium text-ink">{MEAT_PROFILES[cutId].label}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-muted">
                      {c.sampleCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-faint">
                      {c.baseHoursPerLb.toFixed(2)} hr/lb
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-medium tabular-nums text-ink">
                      {c.learnedHoursPerLb.toFixed(2)} hr/lb
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-muted">
                      {c.avgStallMin > 0 ? `${c.avgStallMin}m` : '—'}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-ink-muted">
                      ±{c.avgErrorPct}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cook Session History Archive */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Historical Cook Archive</h2>
            <p className="text-xs text-ink-faint">
              Preloaded sessions are labeled Sample baseline data so you can explore ETA learning immediately.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-1.5 text-xs font-medium text-ink transition-colors">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import JSON
              <input type="file" accept=".json,application/json" onChange={handleImportFile} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3 py-1.5 text-xs font-medium text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Log Cook
            </button>
          </div>
        </div>

        {showAddForm && (
          <form onSubmit={handleSaveCook} className="p-5 border-b border-line bg-surface-subtle/40 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-ink-muted block">Session title</span>
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Saturday Pulled Pork"
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Cut</span>
                <select
                  value={draftCut}
                  onChange={(e) => setDraftCut(e.target.value as MeatCutId)}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-ink"
                >
                  {Object.values(MEAT_PROFILES).map((mp) => (
                    <option key={mp.id} value={mp.id}>
                      {mp.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Smoker model</span>
                <select
                  value={draftModel}
                  onChange={(e) => setDraftModel(e.target.value)}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-ink"
                >
                  {SMOKER_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Weight (lb)</span>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={draftWeight}
                  onChange={(e) => setDraftWeight(Number(e.target.value) || 1)}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Avg pit (°F)</span>
                <input
                  type="number"
                  value={draftPitF}
                  onChange={(e) => setDraftPitF(Number(e.target.value) || 225)}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Total duration (min)</span>
                <input
                  type="number"
                  value={draftDurationMin}
                  onChange={(e) => setDraftDurationMin(Math.max(30, Number(e.target.value) || 180))}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Ambient temp (°F)</span>
                <input
                  type="number"
                  value={draftAmbientF}
                  onChange={(e) => setDraftAmbientF(Number(e.target.value) || 65)}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Wind (mph)</span>
                <input
                  type="number"
                  value={draftWindMph}
                  onChange={(e) => setDraftWindMph(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-ink tabular-nums"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs items-end">
              <label className="space-y-1">
                <span className="text-ink-muted block">Stall duration (min)</span>
                <input
                  type="number"
                  value={draftStallMin}
                  onChange={(e) => setDraftStallMin(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-ink tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-ink-muted block">Humidity (%)</span>
                <input
                  type="number"
                  value={draftHumidity}
                  onChange={(e) => setDraftHumidity(Math.min(100, Math.max(10, Number(e.target.value) || 50)))}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-ink tabular-nums"
                />
              </label>
              <label className="inline-flex items-center gap-2 py-2 text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftWrapped}
                  onChange={(e) => setDraftWrapped(e.target.checked)}
                  className="accent-[var(--hb-accent)]"
                />
                Wrapped during stall
              </label>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <input
                type="text"
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="Notes on wood blend, bark, windbreak..."
                className="flex-1 min-w-[200px] rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs text-ink"
              />
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-accent hover:bg-accent-hover px-4 py-1.5 text-xs font-medium text-white"
              >
                Save & Refit Model
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-ink-faint">
                <th className="py-2.5 px-5 font-medium">Session</th>
                <th className="py-2.5 px-3 font-medium">Model</th>
                <th className="py-2.5 px-3 font-medium text-right">Weight</th>
                <th className="py-2.5 px-3 font-medium text-right">Pit</th>
                <th className="py-2.5 px-3 font-medium text-right">Duration</th>
                <th className="py-2.5 px-3 font-medium text-right">Weather</th>
                <th className="py-2.5 px-3 font-medium text-right">Fuel</th>
                <th className="py-2.5 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-5 text-center text-ink-faint">
                    No cook sessions stored yet. Click Log Cook or Import JSON to train your ETA engine.
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-surface-subtle/50">
                    <td className="py-3 px-5">
                      <div className="font-medium text-ink">{s.title}</div>
                      <div className="text-ink-faint flex items-center gap-1.5">
                        <span className="font-mono tabular-nums">{s.date}</span>
                        <span aria-hidden="true">·</span>
                        <span>{MEAT_PROFILES[s.cut].label}</span>
                        {s.isSample && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Sample</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-ink-muted whitespace-nowrap">
                      {getModelById(s.modelId).name}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-ink">
                      {s.weightLb.toFixed(1)} lb
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-ink-muted">
                      {formatTemp(s.avgPitTempF, unit)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-ink">
                      {formatDuration(s.durationMinutes)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                      {formatTemp(s.weatherAvgAmbientF, unit)} · {s.weatherAvgWindMph} mph
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                      {s.fuelUsedLb} {s.fuelUnit.replace('lb ', '')}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        aria-label={`Delete ${s.title}`}
                        onClick={() => onDeleteSession(s.id)}
                        className="p-1.5 rounded-md text-ink-faint hover:text-danger hover:bg-danger/10 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
