import { useCallback, useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  BellRing,
  CloudSun,
  Download,
  Flame,
  History,
  Menu,
  Moon,
  Package,
  Sun,
  X,
} from 'lucide-react';
import { AddonPackageView } from './components/AddonPackageView';
import { AlertsAutomationsView } from './components/AlertsAutomationsView';
import { HistoryPlannerView } from './components/HistoryPlannerView';
import { LiveCookView } from './components/LiveCookView';
import { WeatherExportView } from './components/WeatherExportView';
import { generateAddonBundle } from './data/addonBundle';
import {
  DEFAULT_ADDON_OPTIONS,
  DEFAULT_ALERT_RULES,
  getModelById,
} from './data/models';
import { INITIAL_SMOKER_DEVICES, SAMPLE_COOK_SESSIONS } from './data/sampleCooks';
import { fitLearnedModel } from './lib/etaEngine';
import type {
  AddonOptions,
  AlertRule,
  AppView,
  CookEvent,
  CookSessionRecord,
  SmokerDevice,
  TelemetryPoint,
  ToastNotice,
  WeatherSnapshot,
} from './types/hearthbridge';

const STORAGE_KEYS = {
  sessions: 'hearthbridge.sessions.v1',
  options: 'hearthbridge.options.v1',
  rules: 'hearthbridge.rules.v1',
  theme: 'hearthbridge.theme.v1',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function buildInitialLivePoints(): TelemetryPoint[] {
  const pts: TelemetryPoint[] = [];
  const startMs = Date.now() - 270 * 60_000;
  for (let m = 0; m <= 270; m += 10) {
    const progress = m / 270;
    const p1 = m < 190 ? 41 + (161 - 41) * Math.pow(m / 190, 0.78) : 161 + ((m - 190) / 80) * 5.2;
    const p2 = Math.max(41, p1 - 3.4);
    const p3 = Math.max(42, p1 - 7.8);
    const pitWave = Math.sin(m * 0.08) * 2.8 + (m === 130 ? -9 : 0);
    const ambient = 47 + progress * 9.5;
    pts.push({
      minuteOffset: m,
      timestamp: new Date(startMs + m * 60_000).toISOString(),
      pitTempF: Number((225 + pitWave).toFixed(1)),
      targetPitTempF: 225,
      fanDutyPct: Math.round(30 + Math.sin(m * 0.09) * 5 + (m === 130 ? 14 : 0)),
      probesF: [Number(p1.toFixed(1)), Number(p2.toFixed(1)), Number(p3.toFixed(1)), null],
      ambientTempF: Number(ambient.toFixed(1)),
      windMph: Number((8.5 + Math.sin(m * 0.05) * 2.1).toFixed(1)),
      humidityPct: Math.round(62 - progress * 8),
      pressureInHg: Number((30.04 + progress * 0.03).toFixed(2)),
    });
  }
  return pts;
}

const NAV_ITEMS: { id: AppView; label: string; subtitle: string; icon: typeof Flame }[] = [
  { id: 'live', label: 'Live Cook', subtitle: 'Telemetry & controls', icon: Flame },
  { id: 'history', label: 'History & Planner', subtitle: 'ETA learning & plan', icon: History },
  { id: 'weather', label: 'Weather & Export', subtitle: 'Correlate & download', icon: CloudSun },
  { id: 'alerts', label: 'Alerts & Automations', subtitle: 'Away-from-home rules', icon: BellRing },
  { id: 'package', label: 'Add-on Package', subtitle: 'Install native HA add-on', icon: Package },
];

export default function App() {
  const [view, setView] = useState<AppView>('live');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.theme);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [options, setOptions] = useState<AddonOptions>(() =>
    readJson(STORAGE_KEYS.options, DEFAULT_ADDON_OPTIONS)
  );
  const [rules, setRules] = useState<AlertRule[]>(() =>
    readJson(STORAGE_KEYS.rules, DEFAULT_ALERT_RULES)
  );
  const [sessions, setSessions] = useState<CookSessionRecord[]>(() =>
    readJson(STORAGE_KEYS.sessions, SAMPLE_COOK_SESSIONS)
  );

  const [devices, setDevices] = useState<SmokerDevice[]>(INITIAL_SMOKER_DEVICES);
  const [activeDeviceId, setActiveDeviceId] = useState<string>(INITIAL_SMOKER_DEVICES[0].id);
  const [telemetryPoints, setTelemetryPoints] = useState<TelemetryPoint[]>(buildInitialLivePoints);
  const [events, setEvents] = useState<CookEvent[]>([
    { id: 'init-1', minuteOffset: 0, type: 'temp_change', label: 'Preheated chamber to 225°F', detail: 'Post oak chunks loaded' },
    { id: 'init-2', minuteOffset: 190, type: 'stall', label: 'Evaporative stall detected', detail: 'Brisket Point plateaued near 161°F' },
    { id: 'init-3', minuteOffset: 245, type: 'wrap', label: 'Wrapped brisket in butcher paper', detail: 'Logged at 164.8°F internal' },
  ]);
  const [simRunning, setSimRunning] = useState(true);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const [weather, setWeather] = useState<WeatherSnapshot>({
    timestamp: new Date().toISOString(),
    ambientTempF: 56.4,
    feelsLikeF: 53.8,
    humidityPct: 54,
    windMph: 9.2,
    windGustMph: 14.5,
    pressureInHg: 30.07,
    precipIn: 0,
    condition: 'Breezy & Cool',
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      // ignore storage quota errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.sessions, JSON.stringify(sessions));
    } catch {
      // ignore
    }
  }, [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.options, JSON.stringify(options));
    } catch {
      // ignore
    }
  }, [options]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.rules, JSON.stringify(rules));
    } catch {
      // ignore
    }
  }, [rules]);

  const emitToast = useCallback(
    (title: string, message: string, severity: ToastNotice['severity'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, title, message, severity, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) },
      ]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4800);
    },
    []
  );

  const activeDevice = useMemo(
    () => devices.find((d) => d.id === activeDeviceId) ?? devices[0],
    [devices, activeDeviceId]
  );

  const modelStats = useMemo(() => fitLearnedModel(sessions), [sessions]);

  // Live demo telemetry tick
  useEffect(() => {
    if (!simRunning) return;
    const id = window.setInterval(() => {
      setDevices((prev) =>
        prev.map((dev) => {
          if (!dev.powerOn) return dev;
          const pitErr = dev.targetPitTempF - dev.currentPitTempF;
          const noise = (Math.random() - 0.5) * 1.1;
          const nextPit = Number((dev.currentPitTempF + pitErr * 0.14 + noise).toFixed(1));
          const nextDuty = Math.round(
            Math.min(95, Math.max(8, 28 + pitErr * 1.4 + (Math.random() - 0.5) * 3))
          );
          const nextProbes = dev.probes.map((p) => {
            if (!p.connected || p.currentTempF >= p.targetTempF + 2) return p;
            const inStall = p.currentTempF >= 158 && p.currentTempF <= 174;
            const step = inStall ? (p.wrapped ? 0.08 : 0.03) : 0.15;
            return { ...p, currentTempF: Number((p.currentTempF + step).toFixed(1)) };
          });
          return {
            ...dev,
            currentPitTempF: nextPit,
            fanDutyPct: nextDuty,
            timerRemainingSec: dev.timerRunning ? Math.max(0, dev.timerRemainingSec - 3) : dev.timerRemainingSec,
            probes: nextProbes,
            lastHeartbeatSecAgo: dev.lastHeartbeatSecAgo > 60 ? dev.lastHeartbeatSecAgo + 3 : Math.floor(3 + Math.random() * 5),
          };
        })
      );

      setWeather((w) => ({
        ...w,
        windMph: Number(Math.max(2, w.windMph + (Math.random() - 0.5) * 0.4).toFixed(1)),
      }));

      setTelemetryPoints((prev) => {
        if (prev.length === 0) return prev;
        const last = prev[prev.length - 1];
        const nextMin = last.minuteOffset + 1;
        const curPit = devices.find((d) => d.id === activeDeviceId);
        if (!curPit || !curPit.powerOn) return prev;
        const pt: TelemetryPoint = {
          minuteOffset: nextMin,
          timestamp: new Date().toISOString(),
          pitTempF: curPit.currentPitTempF,
          targetPitTempF: curPit.targetPitTempF,
          fanDutyPct: curPit.fanDutyPct,
          probesF: curPit.probes.map((p) => (p.connected ? p.currentTempF : null)),
          ambientTempF: weather.ambientTempF,
          windMph: weather.windMph,
          humidityPct: weather.humidityPct,
          pressureInHg: weather.pressureInHg,
        };
        return [...prev.slice(-160), pt];
      });
    }, 3000);
    return () => window.clearInterval(id);
  }, [simRunning, activeDeviceId, devices, weather]);

  const handleUpdateActiveDevice = (updater: (d: SmokerDevice) => SmokerDevice) => {
    setDevices((prev) => prev.map((d) => (d.id === activeDeviceId ? updater(d) : d)));
  };

  const handleTriggerStaleTest = () => {
    handleUpdateActiveDevice((d) => ({ ...d, lastHeartbeatSecAgo: options.staleThresholdSec + 42 }));
    emitToast(
      'Stale-data watchdog triggered',
      `${activeDevice.alias} heartbeat froze while active — critical notification would fire to ${options.notifyTarget}.`,
      'danger'
    );
  };

  const handleQuickDownloadZip = async () => {
    try {
      const files = generateAddonBundle(options, rules);
      const zip = new JSZip();
      for (const f of files) {
        zip.file(f.path, f.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'hearthbridge-home-assistant-addon.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      emitToast('Native HA Add-on ZIP downloaded', `Packaged ${files.length} files for Home Assistant.`, 'nominal');
    } catch {
      emitToast('Download failed', 'Could not create add-on archive.', 'danger');
    }
  };

  const activeMeta = NAV_ITEMS.find((n) => n.id === view) ?? NAV_ITEMS[0];
  const activeModel = getModelById(activeDevice.modelId);

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-line bg-surface sticky top-0 h-screen">
        <div className="px-5 py-5 border-b border-line">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setView('live');
            }}
            className="text-lg font-bold tracking-tight text-ink whitespace-nowrap block"
          >
            HearthBridge
          </a>
          <p className="text-xs text-ink-faint mt-0.5">Home Assistant Add-on</p>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === view;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${
                  active
                    ? 'bg-accent-soft text-ink font-medium'
                    : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-accent' : 'text-ink-faint'}`}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block text-sm whitespace-nowrap truncate">{item.label}</span>
                  <span className="block text-[11px] text-ink-faint truncate">{item.subtitle}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-line space-y-3 text-xs">
          <div className="flex items-center justify-between text-ink-faint">
            <span>Unit scale</span>
            <div className="flex items-center gap-1 rounded-md bg-surface-subtle p-0.5">
              {(['F', 'C'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setOptions((prev) => ({ ...prev, tempUnit: u }))}
                  className={`px-2 py-0.5 rounded font-mono text-[11px] font-medium transition-colors ${
                    options.tempUnit === u ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  °{u}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-ink-faint">
            <span>Appearance</span>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-subtle px-2.5 py-1 text-ink hover:bg-line/60 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-surface border-r border-line flex flex-col h-full">
            <div className="px-4 py-4 border-b border-line flex items-center justify-between">
              <span className="text-base font-bold text-ink">HearthBridge</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 rounded-md text-ink-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.id === view;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setView(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                      active ? 'bg-accent-soft text-ink font-medium' : 'text-ink-muted hover:bg-surface-subtle'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-accent' : 'text-ink-faint'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-line flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setOptions((prev) => ({ ...prev, tempUnit: prev.tempUnit === 'F' ? 'C' : 'F' }))}
                className="rounded-md border border-line bg-surface-subtle px-2.5 py-1.5 font-mono text-ink"
              >
                Scale: °{options.tempUnit}
              </button>
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="rounded-md border border-line bg-surface-subtle px-2.5 py-1.5 text-ink inline-flex items-center gap-1.5"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar — compact 3-zone contextual header */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-line bg-surface/95 backdrop-blur-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-md border border-line text-ink-muted hover:text-ink"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-ink-faint hidden sm:inline whitespace-nowrap">
                {activeModel.name}
              </span>
              <span className="text-ink-faint hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-semibold text-ink whitespace-nowrap truncate">
                {activeMeta.label}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={handleQuickDownloadZip}
            className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Download Add-on</span>
            <span className="sm:hidden">ZIP</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
          {view === 'live' && (
            <LiveCookView
              devices={devices}
              activeDevice={activeDevice}
              onSelectDevice={setActiveDeviceId}
              onUpdateDevice={handleUpdateActiveDevice}
              telemetryPoints={telemetryPoints}
              events={events}
              onLogEvent={(ev) =>
                setEvents((prev) => [...prev, { ...ev, id: `ev-${Date.now()}` }])
              }
              weather={weather}
              modelStats={modelStats}
              options={options}
              simRunning={simRunning}
              onToggleSim={() => setSimRunning((v) => !v)}
              onTriggerStaleTest={handleTriggerStaleTest}
              onEmitToast={emitToast}
            />
          )}

          {view === 'history' && (
            <HistoryPlannerView
              sessions={sessions}
              modelStats={modelStats}
              options={options}
              onAddSession={(s) => setSessions((prev) => [s, ...prev])}
              onDeleteSession={(id) => {
                setSessions((prev) => prev.filter((s) => s.id !== id));
                emitToast('Session removed', 'Updated ETA thermal coefficients.', 'info');
              }}
              onImportSessions={(incoming) => {
                setSessions((prev) => {
                  const existing = new Set(prev.map((p) => p.id));
                  const merged = [...incoming.filter((s) => s.id && !existing.has(s.id)), ...prev];
                  return merged;
                });
              }}
              onEmitToast={emitToast}
            />
          )}

          {view === 'weather' && (
            <WeatherExportView
              sessions={sessions}
              options={options}
              onEmitToast={emitToast}
            />
          )}

          {view === 'alerts' && (
            <AlertsAutomationsView
              rules={rules}
              onUpdateRule={(id, patch) =>
                setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
              }
              options={options}
              onUpdateOptions={(patch) => setOptions((prev) => ({ ...prev, ...patch }))}
              onEmitToast={emitToast}
            />
          )}

          {view === 'package' && (
            <AddonPackageView
              options={options}
              onUpdateOptions={(patch) => setOptions((prev) => ({ ...prev, ...patch }))}
              rules={rules}
              onEmitToast={emitToast}
            />
          )}
        </main>
      </div>

      {/* Non-blocking Toast Alerts */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto rounded-lg border border-line bg-surface px-4 py-3 shadow-lg flex items-start justify-between gap-3"
          >
            <div className="min-w-0">
              <p
                className={`text-xs font-semibold ${
                  t.severity === 'danger'
                    ? 'text-danger'
                    : t.severity === 'warning'
                    ? 'text-warning'
                    : t.severity === 'nominal'
                    ? 'text-nominal'
                    : 'text-ink'
                }`}
              >
                {t.title}
              </p>
              <p className="text-xs text-ink-muted mt-0.5 leading-snug">{t.message}</p>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-ink-faint hover:text-ink shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
