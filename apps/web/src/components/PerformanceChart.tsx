'use client';

import { useEffect, useRef } from 'react';
import { ColorType, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';

export interface ChartSeries {
  name: string;
  color: string;
  points: Array<{ time: number; value: number }>;
}

export function PerformanceChart({ series, height = 280 }: { series: ChartSeries[]; height?: number }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRefs = useRef<Array<ISeriesApi<'Line'>>>([]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#929aa3',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(183,193,203,0.06)' },
        horzLines: { color: 'rgba(183,193,203,0.07)' },
      },
      rightPriceScale: { borderColor: 'rgba(183,193,203,0.12)' },
      timeScale: { borderColor: 'rgba(183,193,203,0.12)', timeVisible: true, secondsVisible: false },
      crosshair: { vertLine: { color: 'rgba(215,173,97,0.35)', width: 1 }, horzLine: { color: 'rgba(215,173,97,0.35)', width: 1 } },
      handleScale: false,
      handleScroll: false,
    });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRefs.current = [];
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const s of seriesRefs.current) chart.removeSeries(s);
    seriesRefs.current = [];
    for (const item of series) {
      const line = chart.addLineSeries({
        color: item.color,
        lineWidth: 2,
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
        crosshairMarkerVisible: true,
        lastValueVisible: true,
      });
      const seen = new Set<number>();
      const data = item.points
        .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.value))
        .sort((a, b) => a.time - b.time)
        .filter((p) => {
          if (seen.has(p.time)) return false;
          seen.add(p.time);
          return true;
        })
        .map((p) => ({ time: p.time as UTCTimestamp, value: p.value }));
      line.setData(data);
      seriesRefs.current.push(line);
    }
    if (series.length > 0) chart.timeScale().fitContent();
  }, [series]);

  if (series.length === 0) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-dashed border-[var(--border)] text-sm text-muted" style={{ height }}>
        Performance snapshots appear once the duel starts.
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="mb-2 flex flex-wrap gap-3">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5 text-xs text-silver">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <div ref={containerRef} style={{ height }} className="w-full" role="img" aria-label="Equity return chart for competitors" />
    </div>
  );
}
