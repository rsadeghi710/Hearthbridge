import { useMemo, useState } from 'react';
import { BellRing, Check, Copy, Download } from 'lucide-react';
import { buildAwayAutomationYaml, buildLovelaceDashboardYaml } from '../data/addonBundle';
import type { AddonOptions, AlertRule } from '../types/hearthbridge';

interface AlertsAutomationsViewProps {
  rules: AlertRule[];
  onUpdateRule: (id: string, patch: Partial<AlertRule>) => void;
  options: AddonOptions;
  onUpdateOptions: (patch: Partial<AddonOptions>) => void;
  onEmitToast: (title: string, message: string, severity?: 'info' | 'warning' | 'danger' | 'nominal') => void;
}

export function AlertsAutomationsView({
  rules,
  onUpdateRule,
  options,
  onUpdateOptions,
  onEmitToast,
}: AlertsAutomationsViewProps) {
  const [yamlTab, setYamlTab] = useState<'automation' | 'lovelace'>('automation');
  const [copied, setCopied] = useState(false);

  const automationYaml = useMemo(
    () => buildAwayAutomationYaml(options, rules),
    [options, rules]
  );
  const lovelaceYaml = useMemo(
    () => buildLovelaceDashboardYaml(options),
    [options]
  );
  const activeYaml = yamlTab === 'automation' ? automationYaml : lovelaceYaml;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeYaml);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onEmitToast('YAML copied', 'Paste into Home Assistant Configuration.', 'nominal');
    } catch {
      onEmitToast('Copy failed', 'Clipboard access was denied.', 'warning');
    }
  };

  const handleDownloadYaml = () => {
    const filename =
      yamlTab === 'automation' ? 'masterbuilt_away_alerts.yaml' : 'lovelace_dashboard.yaml';
    const blob = new Blob([activeYaml], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onEmitToast('Downloaded YAML', filename, 'info');
  };

  return (
    <div className="space-y-6">
      {/* Default notify service */}
      <section className="rounded-xl border border-line bg-surface p-5 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-ink">Away-From-Home Alert Routing</h2>
          <p className="text-xs text-ink-faint">
            Configure your primary Home Assistant notify action so temperature drops, doneness alerts, and WiFi crashes reach your phone immediately.
          </p>
        </div>
        <label className="space-y-1 text-xs min-w-[260px]">
          <span className="text-ink-muted block">Primary notify service</span>
          <input
            type="text"
            value={options.notifyTarget}
            onChange={(e) => onUpdateOptions({ notifyTarget: e.target.value })}
            placeholder="notify.mobile_app_phone"
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink"
          />
        </label>
      </section>

      {/* Alert rules table */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-line">
          <h2 className="text-base font-semibold text-ink">Alert Rules</h2>
          <p className="text-xs text-ink-faint">
            Threshold and cooldown settings sync directly into the generated Home Assistant add-on blueprint.
          </p>
        </div>
        <div className="divide-y divide-line">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1 max-w-xl">
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) => onUpdateRule(rule.id, { enabled: e.target.checked })}
                      className="w-4 h-4 accent-[var(--hb-accent)]"
                    />
                    <span className={`text-sm font-medium ${rule.enabled ? 'text-ink' : 'text-ink-faint'}`}>
                      {rule.name}
                    </span>
                  </label>
                  {rule.critical && (
                    <span className="text-xs text-danger font-medium">Critical push</span>
                  )}
                </div>
                <p className="text-xs text-ink-muted pl-6">{rule.description}</p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pl-6 lg:pl-0">
                <label className="inline-flex items-center gap-2 text-xs text-ink-muted">
                  <input
                    type="number"
                    min={0}
                    max={900}
                    value={rule.threshold}
                    onChange={(e) => onUpdateRule(rule.id, { threshold: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-20 rounded-md border border-line bg-canvas px-2 py-1 text-right font-mono text-xs text-ink tabular-nums"
                  />
                  <span className="whitespace-nowrap">{rule.unitLabel}</span>
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs text-ink-faint">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={rule.cooldownMinutes}
                    onChange={(e) =>
                      onUpdateRule(rule.id, { cooldownMinutes: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="w-16 rounded-md border border-line bg-canvas px-2 py-1 text-right font-mono text-xs text-ink tabular-nums"
                  />
                  <span className="whitespace-nowrap">min cd</span>
                </label>

                <button
                  type="button"
                  onClick={() =>
                    onEmitToast(
                      `Test: ${rule.name}`,
                      `Would notify ${options.notifyTarget} (${rule.threshold} ${rule.unitLabel}).`,
                      rule.critical ? 'danger' : 'warning'
                    )
                  }
                  className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-1.5 text-xs font-medium text-ink transition-colors"
                >
                  <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                  Test Alert
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Generated Home Assistant YAML Blueprints */}
      <section className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => setYamlTab('automation')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                yamlTab === 'automation' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Away Automation Blueprint
            </button>
            <button
              type="button"
              onClick={() => setYamlTab('lovelace')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                yamlTab === 'lovelace' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Lovelace Dashboard YAML
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:bg-line/60 px-3 py-1.5 text-xs font-medium text-ink"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-nominal" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy YAML'}
            </button>
            <button
              type="button"
              onClick={handleDownloadYaml}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3 py-1.5 text-xs font-medium text-white"
            >
              <Download className="w-3.5 h-3.5" />
              Download .yaml
            </button>
          </div>
        </div>
        <pre className="p-5 text-xs font-mono text-ink-muted overflow-x-auto max-h-[460px] leading-relaxed bg-canvas">
          {activeYaml}
        </pre>
      </section>
    </div>
  );
}
