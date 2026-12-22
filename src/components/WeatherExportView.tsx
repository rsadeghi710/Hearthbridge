import { useMemo, useState } from 'react';
import { Check, Copy, Download, Search } from 'lucide-react';
import { MEAT_PROFILES, formatDuration, formatTemp } from '../data/models';
import {
  exportSessionsCsv,
  exportSessionsJson,
  exportSessionsNdjson,
} from '../lib/exporters';
import type { AddonOptions, CookSessionRecord, MeatCutId } from '../types/hearthbridge';
import { WeatherCorrelationChart } from './Charts';

interface WeatherExportViewProps {
  sessions: CookSessionRecord[];
  options: AddonOptions;
  onEmitToast: (title: string, message: string, severity?: 'info' | 'warning' | 'danger' | 'nominal') => void;
}

const HA_SQL_SNIPPET = `-- Home Assistant SQLite Recorder / HearthBridge Weather Join Query
SELECT
  t.ts,
  t.device_id,
  t.pit_temp_f,
  t.fan_duty_pct,
  t.probe_1_f,
  t.ambient_temp_f,
  t.wind_mph,
  t.humidity_pct,
  t.pressure_inhg
FROM telemetry t
WHERE t.ts >= datetime('now', '-90 days')
ORDER BY t.ts ASC;`;

export function WeatherExportView({ sessions, options, onEmitToast }: WeatherExportViewProps) {
  const unit = options.tempUnit;
  const [search, setSearch] = useState('');
  const [cutFilter, setCutFilter] = useState<MeatCutId | 'all'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'ambient' | 'wind' | 'duty'>('date');
  const [copiedSql, setCopiedSql] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = sessions.filter((s) => {
      if (cutFilter !== 'all' && s.cut !== cutFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.weatherCondition.toLowerCase().includes(q) ||
        MEAT_PROFILES[s.cut].label.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'ambient') return a.weatherAvgAmbientF - b.weatherAvgAmbientF;
      if (sortBy === 'wind') return b.weatherAvgWindMph - a.weatherAvgWindMph;
      if (sortBy === 'duty') return b.avgDutyPct - a.avgDutyPct;
      return b.date.localeCompare(a.date);
    });
  }, [sessions, search, cutFilter, sortBy]);

  const totalTelemetryRows = useMemo(
    () => sessions.reduce((acc, s) => acc + Math.max(1, s.points.length), 0),
    [sessions]
  );

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(HA_SQL_SNIPPET);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 1800);
      onEmitToast('SQL query copied', 'Ready to run against /data/hearthbridge.db.', 'info');
    } catch {
      onEmitToast('Copy failed', 'Clipboard permission blocked by browser.', 'warning');
    }
  };

  return (
    <div className="space-y-6">
      {/* Export action bar */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-ink">Export Historical Cooks + Weather Data</h2>
            <p className="text-xs text-ink-faint">
              {sessions.length} sessions · {totalTelemetryRows} weather-aligned telemetry samples ready for Excel, R, or Python/Pandas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                exportSessionsCsv(filtered, 'telemetry');
                onEmitToast('CSV exported', 'Downloaded telemetry + weather joined rows.', 'nominal');
              }}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3.5 py-2 text-xs font-medium text-white transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Telemetry + Weather CSV
            </button>
            <button
              type="button"
              onClick={() => {
                exportSessionsCsv(filtered, 'summary');
                onEmitToast('Summary CSV exported', 'Downloaded one row per cook session.', 'info');
              }}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-2 text-xs font-medium text-ink transition-colors"
            >
              Summary CSV
            </button>
            <button
              type="button"
              onClick={() => {
                exportSessionsJson(filtered);
                onEmitToast('JSON exported', 'Full session archive with curves saved.', 'info');
              }}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-2 text-xs font-medium text-ink transition-colors"
            >
              JSON Archive
            </button>
            <button
              type="button"
              onClick={() => {
                exportSessionsNdjson(filtered);
                onEmitToast('NDJSON exported', 'Streaming JSON-Lines file saved.', 'info');
              }}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-2 text-xs font-medium text-ink transition-colors"
            >
              NDJSON
            </button>
          </div>
        </div>

        <div className="border-t border-line pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <span>
            Weather source inside add-on: Open-Meteo (keyless) · Coordinates{' '}
            <span className="font-mono tabular-nums text-ink">
              {options.weatherLatitude.toFixed(4)}, {options.weatherLongitude.toFixed(4)}
            </span>{' '}
            · Sampled every {options.weatherPollMinutes} min
          </span>
          <span className="font-mono text-ink-faint">
            GET /api/export?format=csv
          </span>
        </div>
      </section>

      {/* Two correlation charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-xl border border-line bg-surface p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">Outdoor Temperature vs. Fan / Element Duty %</h3>
            <p className="text-xs text-ink-faint">
              Cold fronts force higher controller duty cycles and faster charcoal or kWh draw.
            </p>
          </div>
          <WeatherCorrelationChart sessions={filtered} xKey="ambient" yKey="duty" unit={unit} />
        </section>

        <section className="rounded-xl border border-line bg-surface p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-ink">Wind Speed vs. Cook Pace (hr/lb)</h3>
            <p className="text-xs text-ink-faint">
              Sustained gusts above 10 mph lengthen evaporative stalls unless shielded by a windbreak.
            </p>
          </div>
          <WeatherCorrelationChart sessions={filtered} xKey="wind" yKey="pace" unit={unit} />
        </section>
      </div>

      {/* Weather-joined session table */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-faint absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter cooks or weather..."
                className="rounded-lg border border-line bg-canvas pl-8 pr-3 py-1.5 text-xs text-ink placeholder:text-ink-faint w-52"
              />
            </div>
            <select
              aria-label="Filter by meat cut"
              value={cutFilter}
              onChange={(e) => setCutFilter(e.target.value as MeatCutId | 'all')}
              className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="all">All cuts</option>
              {Object.values(MEAT_PROFILES).map((mp) => (
                <option key={mp.id} value={mp.id}>
                  {mp.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1 text-xs">
            {(
              [
                ['date', 'Newest'],
                ['ambient', 'Coldest'],
                ['wind', 'Windiest'],
                ['duty', 'Highest Duty'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortBy(k)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                  sortBy === k ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-ink-faint">
                <th className="py-2.5 px-5 font-medium">Cook & Date</th>
                <th className="py-2.5 px-3 font-medium">Condition</th>
                <th className="py-2.5 px-3 font-medium text-right">Ambient</th>
                <th className="py-2.5 px-3 font-medium text-right">Wind</th>
                <th className="py-2.5 px-3 font-medium text-right">Humidity</th>
                <th className="py-2.5 px-3 font-medium text-right">Pressure</th>
                <th className="py-2.5 px-3 font-medium text-right">Duty</th>
                <th className="py-2.5 px-3 font-medium text-right">Pace</th>
                <th className="py-2.5 px-5 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-surface-subtle/50">
                  <td className="py-2.5 px-5">
                    <div className="font-medium text-ink">{s.title}</div>
                    <div className="font-mono text-ink-faint tabular-nums">{s.date}</div>
                  </td>
                  <td className="py-2.5 px-3 text-ink-muted whitespace-nowrap">{s.weatherCondition}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                    {formatTemp(s.weatherAvgAmbientF, unit)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-muted">
                    {s.weatherAvgWindMph.toFixed(1)} mph
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-muted">
                    {s.weatherAvgHumidityPct}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-muted">
                    {s.weatherAvgPressureInHg.toFixed(2)} inHg
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                    {s.avgDutyPct}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-muted">
                    {(s.durationMinutes / 60 / Math.max(0.5, s.weightLb)).toFixed(2)} hr/lb
                  </td>
                  <td className="py-2.5 px-5 text-right font-mono tabular-nums text-ink">
                    {formatDuration(s.durationMinutes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SQL Query snippet for advanced users */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">Direct SQLite Query (Add-on Database)</h3>
            <p className="text-xs text-ink-faint">
              Inspect <span className="font-mono">/data/hearthbridge.db</span> directly with the SQLite Web or JupyterLab add-ons.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopySql}
            className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-1.5 text-xs font-medium text-ink transition-colors"
          >
            {copiedSql ? <Check className="w-3.5 h-3.5 text-nominal" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSql ? 'Copied' : 'Copy SQL'}
          </button>
        </div>
        <pre className="rounded-lg bg-canvas border border-line p-3.5 text-xs font-mono text-ink-muted overflow-x-auto leading-relaxed">
          {HA_SQL_SNIPPET}
        </pre>
      </section>
    </div>
  );
}
