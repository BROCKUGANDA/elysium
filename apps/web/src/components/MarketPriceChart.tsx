'use client';

import { useEffect, useRef } from 'react';
import {
  ColorType,
  createChart,
  type CandlestickData,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { CoinGeckoOhlcCandle, CoinGeckoPricePoint } from '@elysium/shared';

type Series = ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>;

/**
 * Renders CoinGecko's 30-day OHLC candles when available and falls back to the
 * daily close line from /market_chart when the OHLC endpoint is unavailable.
 */
export function MarketPriceChart({
  ohlc,
  prices,
  height = 260,
  label = '30-day price history',
}: {
  ohlc: CoinGeckoOhlcCandle[];
  prices: CoinGeckoPricePoint[];
  height?: number;
  label?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<Series | null>(null);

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
      crosshair: {
        vertLine: { color: 'rgba(215,173,97,0.35)', width: 1 },
        horzLine: { color: 'rgba(215,173,97,0.35)', width: 1 },
      },
      handleScale: false,
      handleScroll: false,
    });
    chartRef.current = chart;
    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (seriesRef.current) {
      chart.removeSeries(seriesRef.current);
      seriesRef.current = null;
    }

    const seenCandles = new Set<number>();
    const candles: CandlestickData[] = ohlc
      .map((candle) => ({
        time: Math.floor(Date.parse(candle.timestamp) / 1000),
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
      }))
      .filter((candle) => Number.isFinite(candle.time) && [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite))
      .sort((a, b) => a.time - b.time)
      .filter((candle) => {
        if (seenCandles.has(candle.time)) return false;
        seenCandles.add(candle.time);
        return true;
      })
      .map((candle) => ({ ...candle, time: candle.time as UTCTimestamp }));

    if (candles.length > 0) {
      const series = chart.addCandlestickSeries({
        upColor: '#45c69a',
        downColor: '#e56e65',
        borderVisible: false,
        wickUpColor: '#45c69a',
        wickDownColor: '#e56e65',
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      });
      series.setData(candles);
      seriesRef.current = series;
      chart.timeScale().fitContent();
      return;
    }

    const seenPoints = new Set<number>();
    const points: LineData[] = prices
      .map((point) => ({ time: Math.floor(Date.parse(point.timestamp) / 1000), value: Number(point.priceUsd) }))
      .filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value))
      .sort((a, b) => a.time - b.time)
      .filter((point) => {
        if (seenPoints.has(point.time)) return false;
        seenPoints.add(point.time);
        return true;
      })
      .map((point) => ({ time: point.time as UTCTimestamp, value: point.value }));

    if (points.length > 0) {
      const series = chart.addLineSeries({
        color: '#d7ad61',
        lineWidth: 2,
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
        crosshairMarkerVisible: true,
      });
      series.setData(points);
      seriesRef.current = series;
      chart.timeScale().fitContent();
    }
  }, [ohlc, prices]);

  if (ohlc.length === 0 && prices.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-dashed border-[var(--border)] px-4 text-center text-sm text-muted"
        style={{ height }}
      >
        CoinGecko price history is unavailable right now.
      </div>
    );
  }

  return <div ref={containerRef} style={{ height }} className="w-full" role="img" aria-label={label} />;
}
