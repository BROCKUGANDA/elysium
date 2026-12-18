import { afterEach, describe, expect, it, vi } from 'vitest';
import { HyperCoreInfoProvider } from '../src/server/hypercore.js';

function mockFetch(handler: (body: Record<string, unknown>) => unknown) {
  const calls: Array<Record<string, unknown>> = [];
  const impl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push(body);
    return new Response(JSON.stringify(handler(body)), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  vi.stubGlobal('fetch', impl);
  return { calls };
}

function provider() {
  return new HyperCoreInfoProvider({ baseUrl: 'https://example.test/info', network: 'hyperliquid-testnet' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HyperCoreInfoProvider', () => {
  it('reads HIP-3 contexts with the dex parameter', async () => {
    const { calls } = mockFetch(() => [
      { universe: [{ name: 'xyz:AAPL' }, { name: 'xyz:NVDA' }] },
      [
        { markPx: '101.5', midPx: '101.4', prevDayPx: '99.0', funding: '0.0000125', openInterest: '1200', dayNtlVlm: '2500000' },
        { markPx: '250.0', midPx: '249.8', prevDayPx: '245.0' },
      ],
    ]);
    const contexts = await provider().getAssetContexts('xyz');
    expect(calls[0]).toEqual({ type: 'metaAndAssetCtxs', dex: 'xyz' });
    expect(contexts.get('xyz:AAPL')?.markPx).toBe('101.5');
    expect(contexts.get('xyz:AAPL')?.prevDayPx).toBe('99.0');
    expect(contexts.get('xyz:NVDA')?.funding).toBeNull();
  });

  it('parses candle snapshots', async () => {
    mockFetch(() => [
      { t: 2, T: 3, s: 'xyz:AAPL', i: '1d', o: '100', c: '102', h: '103', l: '99', v: '10' },
      { t: 1, T: 2, s: 'xyz:AAPL', i: '1d', o: '99', c: '100', h: '101', l: '98', v: '8' },
    ]);
    const candles = await provider().getCandles('xyz:AAPL', '1d', 1, 3);
    expect(candles.map((candle) => candle.openTimeMs)).toEqual([1, 2]);
    expect(candles[0]).toMatchObject({ coin: 'xyz:AAPL', interval: '1d', close: '100', volume: '8' });
  });

  it('normalizes fill coins to ELYSIUM symbols and keeps unknown coins raw', async () => {
    mockFetch(() => [
      { coin: 'xyz:AAPL', px: '100', sz: '1', side: 'B', time: 1, closedPnl: '0', fee: '0.1', tid: 11 },
      { coin: 'BTC', px: '50000', sz: '0.1', side: 'A', time: 2, closedPnl: '5', fee: '0.2', tid: 12 },
      { coin: 'xyz:UNLISTED', px: '1', sz: '1', side: 'B', time: 3, closedPnl: '0', fee: '0', tid: 13 },
    ]);
    const fills = await provider().getUserFillsByTime('0xabc', 0);
    expect(fills.map((fill) => fill.asset)).toEqual(['AAPL', 'BTC', 'xyz:UNLISTED']);
  });

  it('reads xyz mids with the dex parameter', async () => {
    const { calls } = mockFetch(() => ({ 'xyz:AAPL': '101.4', 'xyz:NVDA': '249.8' }));
    const mids = await provider().getAllMids('xyz');
    expect(calls[0]).toEqual({ type: 'allMids', dex: 'xyz' });
    expect(mids['xyz:AAPL']).toBe('101.4');
  });
});
