import type { CookSessionRecord } from '../types/hearthbridge';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generates an analysis-ready CSV joining every cook telemetry row with its
 * contemporaneous weather reading (suitable for Excel, R, or Pandas).
 */
export function buildTelemetryCsv(sessions: CookSessionRecord[]): string {
  const headers = [
    'session_id',
    'session_title',
    'date',
    'model_id',
    'cut',
    'weight_lb',
    'wrapped',
    'minute_offset',
    'timestamp',
    'pit_temp_f',
    'target_pit_temp_f',
    'fan_duty_pct',
    'probe_1_f',
    'probe_2_f',
    'ambient_temp_f',
    'wind_mph',
    'humidity_pct',
    'pressure_inhg',
    'weather_condition',
    'session_duration_min',
    'stall_duration_min',
    'fuel_used',
    'fuel_unit',
  ];

  const rows: string[] = [headers.join(',')];
  for (const s of sessions) {
    if (s.points.length === 0) {
      rows.push(
        [
          s.id,
          s.title,
          s.date,
          s.modelId,
          s.cut,
          s.weightLb,
          s.wrapped,
          0,
          s.date,
          s.avgPitTempF,
          s.targetPitTempF,
          s.avgDutyPct,
          s.startInternalF,
          '',
          s.weatherAvgAmbientF,
          s.weatherAvgWindMph,
          s.weatherAvgHumidityPct,
          s.weatherAvgPressureInHg,
          s.weatherCondition,
          s.durationMinutes,
          s.stallDurationMinutes,
          s.fuelUsedLb,
          s.fuelUnit,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      continue;
    }

    for (const p of s.points) {
      rows.push(
        [
          s.id,
          s.title,
          s.date,
          s.modelId,
          s.cut,
          s.weightLb,
          s.wrapped,
          p.minuteOffset,
          p.timestamp,
          p.pitTempF,
          p.targetPitTempF,
          p.fanDutyPct,
          p.probesF[0] ?? '',
          p.probesF[1] ?? '',
          p.ambientTempF,
          p.windMph,
          p.humidityPct,
          p.pressureInHg,
          s.weatherCondition,
          s.durationMinutes,
          s.stallDurationMinutes,
          s.fuelUsedLb,
          s.fuelUnit,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }
  return rows.join('\n');
}

export function buildSummaryCsv(sessions: CookSessionRecord[]): string {
  const headers = [
    'session_id',
    'date',
    'title',
    'model_id',
    'cut',
    'weight_lb',
    'avg_pit_temp_f',
    'duration_min',
    'stall_min',
    'wrapped',
    'wrap_temp_f',
    'fuel_used',
    'fuel_unit',
    'avg_duty_pct',
    'ambient_temp_f',
    'wind_mph',
    'humidity_pct',
    'pressure_inhg',
    'weather_condition',
    'rating',
    'notes',
  ];
  const rows = [headers.join(',')];
  for (const s of sessions) {
    rows.push(
      [
        s.id,
        s.date,
        s.title,
        s.modelId,
        s.cut,
        s.weightLb,
        s.avgPitTempF,
        s.durationMinutes,
        s.stallDurationMinutes,
        s.wrapped,
        s.wrapTempF ?? '',
        s.fuelUsedLb,
        s.fuelUnit,
        s.avgDutyPct,
        s.weatherAvgAmbientF,
        s.weatherAvgWindMph,
        s.weatherAvgHumidityPct,
        s.weatherAvgPressureInHg,
        s.weatherCondition,
        s.rating,
        s.notes,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return rows.join('\n');
}

export function exportSessionsCsv(sessions: CookSessionRecord[], mode: 'telemetry' | 'summary') {
  const content = mode === 'telemetry' ? buildTelemetryCsv(sessions) : buildSummaryCsv(sessions);
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(`hearthbridge_${mode}_${stamp}.csv`, content, 'text/csv;charset=utf-8');
}

export function exportSessionsJson(sessions: CookSessionRecord[]) {
  const payload = {
    schema: 'hearthbridge.cook_export.v1',
    exportedAt: new Date().toISOString(),
    sessionCount: sessions.length,
    sessions,
  };
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(
    `hearthbridge_cooks_${stamp}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8'
  );
}

export function exportSessionsNdjson(sessions: CookSessionRecord[]) {
  const lines = sessions.map((s) => JSON.stringify(s)).join('\n');
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(
    `hearthbridge_cooks_${stamp}.ndjson`,
    lines,
    'application/x-ndjson;charset=utf-8'
  );
}
