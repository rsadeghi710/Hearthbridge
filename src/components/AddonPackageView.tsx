import { useMemo, useState } from 'react';
import JSZip from 'jszip';
import { Check, Copy, Download, FileCode2, FolderArchive, ShieldCheck } from 'lucide-react';
import { generateAddonBundle } from '../data/addonBundle';
import { SMOKER_MODELS } from '../data/models';
import type { AddonOptions, AlertRule } from '../types/hearthbridge';

interface AddonPackageViewProps {
  options: AddonOptions;
  onUpdateOptions: (patch: Partial<AddonOptions>) => void;
  rules: AlertRule[];
  onEmitToast: (title: string, message: string, severity?: 'info' | 'warning' | 'danger' | 'nominal') => void;
}

export function AddonPackageView({
  options,
  onUpdateOptions,
  rules,
  onEmitToast,
}: AddonPackageViewProps) {
  const files = useMemo(() => generateAddonBundle(options, rules), [options, rules]);
  const [selectedPath, setSelectedPath] = useState('masterbuilt_hearthbridge/config.yaml');
  const [copiedFile, setCopiedFile] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const selectedFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleDownloadZip = async () => {
    setDownloading(true);
    try {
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
      onEmitToast(
        'Native HA Add-on ZIP ready',
        `Packaged ${files.length} files including config.yaml, Dockerfile, Python bridge, and blueprints.`,
        'nominal'
      );
    } catch {
      onEmitToast('ZIP build failed', 'Unable to package add-on archive in browser.', 'danger');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyFile = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopiedFile(true);
      setTimeout(() => setCopiedFile(false), 1800);
      onEmitToast('File copied', selectedFile.path, 'info');
    } catch {
      onEmitToast('Copy failed', 'Clipboard permission blocked.', 'warning');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top export banner */}
      <section className="rounded-xl border border-line bg-surface p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-base font-semibold text-ink flex items-center gap-2">
            <FolderArchive className="w-4 h-4 text-accent" aria-hidden="true" />
            Native Home Assistant Add-on Package (v1.4.0)
          </h2>
          <p className="text-xs text-ink-muted leading-relaxed">
            Complete multi-arch Supervisor add-on (<span className="font-mono">aarch64 / amd64 / armv7 / armhf</span>) with Ingress UI, MQTT Auto-Discovery, Open-Meteo weather logger, empirical Bayes ETA engine, SQLite database, and away-from-home blueprints.
          </p>
        </div>
        <button
          type="button"
          disabled={downloading}
          onClick={handleDownloadZip}
          className="whitespace-nowrap shrink-0 inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          {downloading ? 'Packaging ZIP...' : 'Download Add-on ZIP'}
        </button>
      </section>

      {/* Install instructions strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 border-b border-line pb-6 text-xs">
        <div className="space-y-1">
          <p className="font-semibold text-ink">1. Upload or add repository</p>
          <p className="text-ink-muted leading-relaxed">
            Extract ZIP to <span className="font-mono text-ink">/addons/hearthbridge</span> via Samba/SSH, or push the root folder (with <span className="font-mono text-ink">repository.yaml</span>) to GitHub and add it in the HA Add-on Store.
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-semibold text-ink">2. Configure credentials</p>
          <p className="text-ink-muted leading-relaxed">
            Enter your Masterbuilt email, password, and location coordinates in the HA add-on Configuration tab. Secrets stay locally inside <span className="font-mono text-ink">/data/options.json</span>.
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-semibold text-ink">3. Start & open Ingress</p>
          <p className="text-ink-muted leading-relaxed">
            Start HearthBridge. Mosquitto MQTT Discovery auto-creates entities, SQLite logs weather-aligned telemetry, and the sidebar panel launches via Ingress.
          </p>
        </div>
      </section>

      {/* Live Add-on Options Editor */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-ink">Add-on Configuration Defaults</h3>
          <p className="text-xs text-ink-faint">
            Edits below live-update <span className="font-mono">config.yaml</span>, <span className="font-mono">ha_mqtt.py</span>, <span className="font-mono">alerts.py</span>, and the ZIP download.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <label className="space-y-1">
            <span className="text-ink-muted block">Temperature unit</span>
            <select
              value={options.tempUnit}
              onChange={(e) => onUpdateOptions({ tempUnit: e.target.value as 'F' | 'C' })}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-ink"
            >
              <option value="F">Fahrenheit (°F)</option>
              <option value="C">Celsius (°C)</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-ink-muted block">Poll interval (sec)</span>
            <input
              type="number"
              min={5}
              max={60}
              value={options.pollIntervalSec}
              onChange={(e) =>
                onUpdateOptions({ pollIntervalSec: Math.min(60, Math.max(5, Number(e.target.value) || 10)) })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1">
            <span className="text-ink-muted block">Latitude (weather)</span>
            <input
              type="number"
              step="0.0001"
              value={options.weatherLatitude}
              onChange={(e) => onUpdateOptions({ weatherLatitude: Number(e.target.value) || 0 })}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1">
            <span className="text-ink-muted block">Longitude (weather)</span>
            <input
              type="number"
              step="0.0001"
              value={options.weatherLongitude}
              onChange={(e) => onUpdateOptions({ weatherLongitude: Number(e.target.value) || 0 })}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1">
            <span className="text-ink-muted block">MQTT discovery prefix</span>
            <input
              type="text"
              value={options.mqttDiscoveryPrefix}
              onChange={(e) => onUpdateOptions({ mqttDiscoveryPrefix: e.target.value || 'homeassistant' })}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-ink"
            />
          </label>

          <label className="space-y-1">
            <span className="text-ink-muted block">Stale watchdog (sec)</span>
            <input
              type="number"
              min={60}
              max={900}
              value={options.staleThresholdSec}
              onChange={(e) =>
                onUpdateOptions({ staleThresholdSec: Math.min(900, Math.max(60, Number(e.target.value) || 180)) })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1">
            <span className="text-ink-muted block">History retention (days)</span>
            <input
              type="number"
              min={30}
              max={1825}
              value={options.historyRetentionDays}
              onChange={(e) =>
                onUpdateOptions({ historyRetentionDays: Math.min(1825, Math.max(30, Number(e.target.value) || 365)) })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-ink tabular-nums"
            />
          </label>

          <label className="space-y-1">
            <span className="text-ink-muted block">Log level</span>
            <select
              value={options.logLevel}
              onChange={(e) =>
                onUpdateOptions({ logLevel: e.target.value as 'info' | 'debug' | 'warning' })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-ink"
            >
              <option value="info">info</option>
              <option value="debug">debug</option>
              <option value="warning">warning</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-line text-xs">
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={options.safetyLockRemotePowerOn}
              onChange={(e) => onUpdateOptions({ safetyLockRemotePowerOn: e.target.checked })}
              className="accent-[var(--hb-accent)]"
            />
            <ShieldCheck className="w-3.5 h-3.5 text-nominal shrink-0" aria-hidden="true" />
            Lock remote power-ON
          </label>
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={options.enableClassicMesSupport}
              onChange={(e) => onUpdateOptions({ enableClassicMesSupport: e.target.checked })}
              className="accent-[var(--hb-accent)]"
            />
            Enable Classic MES WiFi
          </label>
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={options.enableBleFallback}
              onChange={(e) => onUpdateOptions({ enableBleFallback: e.target.checked })}
              className="accent-[var(--hb-accent)]"
            />
            Enable local BLE fallback
          </label>
          <label className="inline-flex items-center gap-2 text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={options.cloudHistoryBackfill}
              onChange={(e) => onUpdateOptions({ cloudHistoryBackfill: e.target.checked })}
              className="accent-[var(--hb-accent)]"
            />
            Backfill cloud cook history
          </label>
        </div>
      </section>

      {/* Repository file browser + code preview */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-line max-h-[540px] overflow-y-auto divide-y divide-line">
          <div className="px-4 py-3 text-xs font-medium text-ink-faint">
            Repository Files ({files.length})
          </div>
          {files.map((file) => {
            const active = file.path === selectedFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-4 py-2.5 flex items-start gap-2.5 transition-colors ${
                  active ? 'bg-accent-soft text-ink' : 'hover:bg-surface-subtle text-ink-muted'
                }`}
              >
                <FileCode2
                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${active ? 'text-accent' : 'text-ink-faint'}`}
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block font-mono text-xs truncate">{file.path}</span>
                  <span className="block text-[11px] text-ink-faint line-clamp-1">{file.description}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 flex flex-col min-w-0">
          <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-xs font-medium text-ink truncate">{selectedFile.path}</p>
              <p className="text-[11px] text-ink-faint truncate">{selectedFile.description}</p>
            </div>
            <button
              type="button"
              onClick={handleCopyFile}
              className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-1.5 text-xs font-medium text-ink"
            >
              {copiedFile ? <Check className="w-3.5 h-3.5 text-nominal" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedFile ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="p-4 text-xs font-mono text-ink-muted overflow-auto max-h-[490px] leading-relaxed bg-canvas flex-1">
            {selectedFile.content}
          </pre>
        </div>
      </section>

      {/* Supported Masterbuilt WiFi Smoker Compatibility Matrix */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-line">
          <h3 className="text-base font-semibold text-ink">Supported Masterbuilt WiFi Smokers</h3>
          <p className="text-xs text-ink-faint">
            Unified driver automatically detects firmware field variants across both Masterbuilt cloud platforms plus optional BLE proxy fallback.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-ink-faint">
                <th className="py-2.5 px-5 font-medium">Model</th>
                <th className="py-2.5 px-3 font-medium">Protocol</th>
                <th className="py-2.5 px-3 font-medium text-right">Range (°F)</th>
                <th className="py-2.5 px-3 font-medium text-right">Probes</th>
                <th className="py-2.5 px-3 font-medium">Capabilities</th>
                <th className="py-2.5 px-5 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {SMOKER_MODELS.map((m) => (
                <tr key={m.id} className="hover:bg-surface-subtle/50">
                  <td className="py-2.5 px-5 font-medium text-ink whitespace-nowrap">{m.name}</td>
                  <td className="py-2.5 px-3 text-ink-muted whitespace-nowrap">{m.protocolLabel}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap">
                    {m.minTempF}–{m.maxTempF}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                    {m.probeCount}
                  </td>
                  <td className="py-2.5 px-3 text-ink-muted whitespace-nowrap">
                    {[
                      m.hasFanDuty ? 'Duty %' : null,
                      m.hasHopperSwitch ? 'Hopper' : null,
                      m.hasAshDoorSwitch ? 'Ash' : null,
                      m.hasChamberLight ? 'Light' : null,
                      m.bleFallback ? 'BLE' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                  <td className="py-2.5 px-5 text-ink-faint">{m.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
