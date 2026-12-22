import { useMemo, useState } from 'react';
import { toDisplayTemp } from '../data/models';
import type { CookSessionRecord, ProbeState, TelemetryPoint, TempUnit } from '../types/hearthbridge';

interface LiveTempChartProps {
  points: TelemetryPoint[];
  targetPitTempF: number;
  probes: ProbeState[];
  unit: TempUnit;
  showWeatherOverlay?: boolean;
  stallBandF?: [number, number] | null;
}

export function LiveTempChart({
  points,
  targetPitTempF,
  probes,
  unit,
  showWeatherOverlay = true,
  stallBandF = [158, 174],
}: LiveTempChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 280;
  const pad = { top: 20, right: 54, bottom: 32, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { minY, maxY, minX, maxX } = useMemo(() => {
    const ys: number[] = [targetPitTempF, 40];
    for (const p of points) {
      ys.push(p.pitTempF);
      for (const pv of p.probesF) {
        if (pv !== null) ys.push(pv);
      }
      if (showWeatherOverlay) ys.push(p.ambientTempF);
    }
    const rawMin = Math.min(...ys);
    const rawMax = Math.max(...ys);
    const min = Math.floor(Math.max(0, rawMin - 15) / 25) * 25;
    const max = Math.ceil((rawMax + 25) / 25) * 25;
    const minM = points.length > 0 ? points[0].minuteOffset : 0;
    const maxM = points.length > 1 ? points[points.length - 1].minuteOffset : minM + 60;
    return { minY: min, maxY: Math.max(min + 50, max), minX: minM, maxX: Math.max(minM + 30, maxM) };
  }, [points, targetPitTempF, showWeatherOverlay]);

  const xScale = (m: number) => pad.left + ((m - minX) / (maxX - minX)) * plotW;
  const yScale = (tempF: number) => pad.top + (1 - (tempF - minY) / (maxY - minY)) * plotH;

  const yTicks = useMemo(() => {
    const ticks: number[] = [];
    const step = (maxY - minY) > 250 ? 50 : 25;
    for (let v = minY; v <= maxY; v += step) ticks.push(v);
    return ticks;
  }, [minY, maxY]);

  const xTicks = useMemo(() => {
    const count = 6;
    const arr: number[] = [];
    for (let i = 0; i <= count; i++) {
      arr.push(Math.round(minX + ((maxX - minX) * i) / count));
    }
    return arr;
  }, [minX, maxX]);

  const linePath = (getter: (p: TelemetryPoint) => number | null) => {
    let d = '';
    points.forEach((pt) => {
      const val = getter(pt);
      if (val === null || val === undefined) return;
      const x = xScale(pt.minuteOffset).toFixed(1);
      const y = yScale(val).toFixed(1);
      d += d === '' ? `M${x},${y}` : ` L${x},${y}`;
    });
    return d;
  };

  const pitPath = useMemo(() => linePath((p) => p.pitTempF), [points, minX, maxX, minY, maxY]);
  const ambientPath = useMemo(() => linePath((p) => p.ambientTempF), [points, minX, maxX, minY, maxY]);
  const probePaths = useMemo(
    () =>
      probes
        .filter((pr) => pr.connected)
        .map((pr, idx) => ({
          probe: pr,
          d: linePath((p) => p.probesF[idx] ?? null),
        })),
    [points, probes, minX, maxX, minY, maxY]
  );

  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const activeX = activePoint ? xScale(activePoint.minuteOffset) : 0;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none overflow-visible"
        role="img"
        aria-label="Live pit, meat probe, and outdoor ambient temperature chart"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          if (points.length === 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const clamped = Math.max(pad.left, Math.min(width - pad.right, relX));
          const targetMin = minX + ((clamped - pad.left) / plotW) * (maxX - minX);
          let best = 0;
          let bestDist = Infinity;
          points.forEach((p, i) => {
            const dist = Math.abs(p.minuteOffset - targetMin);
            if (dist < bestDist) {
              bestDist = dist;
              best = i;
            }
          });
          setHoverIdx(best);
        }}
      >
        {/* Grid lines */}
        {yTicks.map((t) => (
          <g key={t}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yScale(t)}
              y2={yScale(t)}
              stroke="var(--hb-line)"
              strokeWidth="1"
            />
            <text
              x={pad.left - 8}
              y={yScale(t) + 4}
              textAnchor="end"
              fill="var(--hb-ink-faint)"
              fontSize="11"
              fontFamily="var(--font-mono)"
            >
              {Math.round(toDisplayTemp(t, unit))}°
            </text>
          </g>
        ))}

        {/* Stall zone shading */}
        {stallBandF && stallBandF[1] > minY && stallBandF[0] < maxY && (
          <g>
            <rect
              x={pad.left}
              y={yScale(Math.min(maxY, stallBandF[1]))}
              width={plotW}
              height={Math.max(
                0,
                yScale(Math.max(minY, stallBandF[0])) - yScale(Math.min(maxY, stallBandF[1]))
              )}
              fill="var(--hb-warning)"
              opacity="0.09"
            />
            <text
              x={width - pad.right - 6}
              y={yScale(Math.min(maxY, stallBandF[1])) + 12}
              textAnchor="end"
              fill="var(--hb-warning)"
              fontSize="10"
              fontFamily="var(--font-sans)"
              opacity="0.85"
            >
              Stall zone
            </text>
          </g>
        )}

        {/* Target pit line */}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={yScale(targetPitTempF)}
          y2={yScale(targetPitTempF)}
          stroke="var(--hb-accent)"
          strokeWidth="1.25"
          strokeDasharray="5 5"
          opacity="0.7"
        />
        <text
          x={width - pad.right + 6}
          y={yScale(targetPitTempF) + 4}
          fill="var(--hb-accent)"
          fontSize="11"
          fontFamily="var(--font-mono)"
        >
          {Math.round(toDisplayTemp(targetPitTempF, unit))}° tgt
        </text>

        {/* Ambient weather curve */}
        {showWeatherOverlay && ambientPath && (
          <path
            d={ambientPath}
            fill="none"
            stroke="var(--hb-ink-faint)"
            strokeWidth="1.5"
            strokeDasharray="3 4"
            opacity="0.75"
          />
        )}

        {/* Pit temperature curve */}
        {pitPath && (
          <path
            d={pitPath}
            fill="none"
            stroke="var(--hb-ink)"
            strokeWidth="2.25"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Probe curves */}
        {probePaths.map(({ probe, d }) =>
          d ? (
            <path
              key={probe.id}
              d={d}
              fill="none"
              stroke={probe.color}
              strokeWidth="2.25"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null
        )}

        {/* X axis ticks */}
        {xTicks.map((m, idx) => (
          <text
            key={`${m}-${idx}`}
            x={xScale(m)}
            y={height - 10}
            textAnchor="middle"
            fill="var(--hb-ink-faint)"
            fontSize="11"
            fontFamily="var(--font-mono)"
          >
            {Math.floor(m / 60)}h{String(m % 60).padStart(2, '0')}
          </text>
        ))}

        {/* Hover crosshair */}
        {activePoint && (
          <g>
            <line
              x1={activeX}
              x2={activeX}
              y1={pad.top}
              y2={height - pad.bottom}
              stroke="var(--hb-line-strong)"
              strokeWidth="1"
            />
            <circle cx={activeX} cy={yScale(activePoint.pitTempF)} r="4" fill="var(--hb-ink)" />
            {probePaths.map(({ probe }, idx) => {
              const val = activePoint.probesF[idx];
              if (val === null || val === undefined) return null;
              return (
                <circle
                  key={probe.id}
                  cx={activeX}
                  cy={yScale(val)}
                  r="4"
                  fill={probe.color}
                />
              );
            })}
          </g>
        )}
      </svg>

      {activePoint && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-sm"
          style={{
            left: activeX > width * 0.65 ? undefined : `${Math.min(72, (activeX / width) * 100 + 2)}%`,
            right: activeX > width * 0.65 ? `${Math.min(70, ((width - activeX) / width) * 100 + 2)}%` : undefined,
          }}
        >
          <div className="font-mono text-ink-muted mb-1 tabular-nums">
            +{Math.floor(activePoint.minuteOffset / 60)}h {activePoint.minuteOffset % 60}m · {activePoint.windMph} mph wind
          </div>
          <div className="flex flex-col gap-0.5 tabular-nums font-mono">
            <div className="text-ink">Pit: {toDisplayTemp(activePoint.pitTempF, unit).toFixed(1)}°{unit} · Fan {activePoint.fanDutyPct}%</div>
            {probePaths.map(({ probe }, idx) => {
              const val = activePoint.probesF[idx];
              if (val === null || val === undefined) return null;
              return (
                <div key={probe.id} style={{ color: probe.color }}>
                  {probe.label}: {toDisplayTemp(val, unit).toFixed(1)}°{unit}
                </div>
              );
            })}
            <div className="text-ink-faint">Ambient: {toDisplayTemp(activePoint.ambientTempF, unit).toFixed(0)}°{unit} · {activePoint.humidityPct}% RH</div>
          </div>
        </div>
      )}
    </div>
  );
}

interface CorrelationScatterProps {
  sessions: CookSessionRecord[];
  xKey: 'ambient' | 'wind';
  yKey: 'duty' | 'pace';
  unit: TempUnit;
}

export function WeatherCorrelationChart({ sessions, xKey, yKey, unit }: CorrelationScatterProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const width = 520;
  const height = 240;
  const pad = { top: 20, right: 20, bottom: 38, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const points = useMemo(() => {
    return sessions.map((s) => {
      const x = xKey === 'ambient' ? s.weatherAvgAmbientF : s.weatherAvgWindMph;
      const y = yKey === 'duty' ? s.avgDutyPct : s.durationMinutes / 60 / Math.max(0.5, s.weightLb);
      return { session: s, x, y };
    });
  }, [sessions, xKey, yKey]);

  const xMin = xKey === 'ambient' ? 25 : 0;
  const xMax = xKey === 'ambient' ? 95 : 22;
  const yMin = yKey === 'duty' ? 10 : 0.3;
  const yMax = yKey === 'duty' ? 60 : Math.max(1.8, ...points.map((p) => p.y * 1.12));

  const xScale = (v: number) => pad.left + ((v - xMin) / (xMax - xMin)) * plotW;
  const yScale = (v: number) => pad.top + (1 - (v - yMin) / (yMax - yMin)) * plotH;

  // Simple linear trendline
  const trend = useMemo(() => {
    if (points.length < 2) return null;
    const meanX = points.reduce((a, p) => a + p.x, 0) / points.length;
    const meanY = points.reduce((a, p) => a + p.y, 0) / points.length;
    let num = 0;
    let den = 0;
    for (const p of points) {
      num += (p.x - meanX) * (p.y - meanY);
      den += (p.x - meanX) * (p.x - meanX);
    }
    if (den === 0) return null;
    const slope = num / den;
    const intercept = meanY - slope * meanX;
    return {
      x1: xMin,
      y1: slope * xMin + intercept,
      x2: xMax,
      y2: slope * xMax + intercept,
    };
  }, [points, xMin, xMax]);

  const hovered = points.find((p) => p.session.id === hoveredId) ?? null;

  return (
    <div className="relative w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const yVal = yMin + (yMax - yMin) * t;
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={yScale(yVal)}
                y2={yScale(yVal)}
                stroke="var(--hb-line)"
                strokeWidth="1"
              />
              <text
                x={pad.left - 8}
                y={yScale(yVal) + 4}
                textAnchor="end"
                fill="var(--hb-ink-faint)"
                fontSize="11"
                fontFamily="var(--font-mono)"
              >
                {yKey === 'duty' ? `${Math.round(yVal)}%` : yVal.toFixed(1)}
              </text>
            </g>
          );
        })}

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const xVal = xMin + (xMax - xMin) * t;
          return (
            <text
              key={t}
              x={xScale(xVal)}
              y={height - 14}
              textAnchor="middle"
              fill="var(--hb-ink-faint)"
              fontSize="11"
              fontFamily="var(--font-mono)"
            >
              {xKey === 'ambient' ? `${Math.round(toDisplayTemp(xVal, unit))}°` : `${Math.round(xVal)}`}
            </text>
          );
        })}

        <text
          x={pad.left + plotW / 2}
          y={height - 1}
          textAnchor="middle"
          fill="var(--hb-ink-muted)"
          fontSize="11"
        >
          {xKey === 'ambient' ? `Average Outdoor Temp (°${unit})` : 'Average Wind Speed (mph)'}
        </text>

        {trend && (
          <line
            x1={xScale(trend.x1)}
            y1={Math.max(pad.top, Math.min(height - pad.bottom, yScale(trend.y1)))}
            x2={xScale(trend.x2)}
            y2={Math.max(pad.top, Math.min(height - pad.bottom, yScale(trend.y2)))}
            stroke="var(--hb-accent)"
            strokeWidth="1.5"
            strokeDasharray="5 5"
            opacity="0.7"
          />
        )}

        {points.map((pt) => (
          <circle
            key={pt.session.id}
            cx={xScale(pt.x)}
            cy={yScale(pt.y)}
            r={hoveredId === pt.session.id ? 7 : 5}
            fill="var(--hb-accent)"
            stroke="var(--hb-surface)"
            strokeWidth="2"
            className="cursor-pointer transition-transform"
            onMouseEnter={() => setHoveredId(pt.session.id)}
            onMouseLeave={() => setHoveredId(null)}
          />
        ))}
      </svg>

      {hovered && (
        <div className="pointer-events-none mt-1 text-xs text-ink-muted flex flex-wrap items-center gap-x-2 tabular-nums">
          <span className="font-medium text-ink">{hovered.session.title}</span>
          <span aria-hidden="true">·</span>
          <span>{hovered.session.date}</span>
          <span aria-hidden="true">·</span>
          <span>
            {xKey === 'ambient'
              ? `${toDisplayTemp(hovered.x, unit).toFixed(0)}°${unit} ambient`
              : `${hovered.x.toFixed(1)} mph wind`}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {yKey === 'duty'
              ? `${hovered.y}% avg duty`
              : `${hovered.y.toFixed(2)} hr/lb`}
          </span>
        </div>
      )}
    </div>
  );
}
