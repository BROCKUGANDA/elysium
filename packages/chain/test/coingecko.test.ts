import { describe, expect, it } from 'vitest';
import { ASSETS } from '@elysium/shared';
import { CoinGeckoProvider, annualizedVolatility } from '../src/server/coingecko.js';

const NOW = Date.parse('2026-12-17T09:00:00.000Z');

type RouteResult = { status?: number; body: unknown };

interface MockFetch {
  impl: typeof fetch;
  calls: Array<{ url: string; headers: Record<string, string> }>;
}

function mockFetch(handler: (url: string, init?: RequestInit) => RouteResult): MockFetch {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const result = handler(url, init);
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

function marketRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'bitcoin',
    symbol: 'btc',
    name: 'Bitcoin',
    image: 'https://example.test/btc.png',
    current_price: 45_000,
    market_cap: 900_000_000_000,
    market_cap_rank: 1,
    total_volume: 30_000_000_000,
    high_24h: 46_000,
    low_24h: 44_000,
    price_change_percentage_24h: 2.5,
    price_change_percentage_24h_in_currency: 2.5,
    price_change_percentage_7d_in_currency: -5.1,
    price_change_percentage_30d_in_currency: -30.2,
    price_change_percentage_1y_in_currency: -48.3,
    circulating_supply: 19_800_000,
    total_supply: 19_800_000,
    max_supply: 21_000_000,
    ath: 126_000,
    ath_change_percentage: -64.2,
    atl: 67.81,
    last_updated: new Date(NOW).toISOString(),
    ...overrides,
  };
}

function chartPayload(days = 30) {
  const prices: Array<[number, number]> = [];
  for (let i = 0; i < days; i += 1) {
    prices.push([NOW - (days - i) * 86_400_000, 45_000 * (1 + 0.02 * Math.sin(i / 2))]);
  }
  return {
    prices,
    market_caps: prices.map(([t, p]) => [t, p * 19_800_000]),
    total_volumes: prices.map(([t]) => [t, 30_000_000_000]),
  };
}

function makeProvider(handler: (url: string, init?: RequestInit) => RouteResult, opts: { apiKey?: string | null; now?: () => number } = {}) {
  const mock = mockFetch(handler);
  const provider = new CoinGeckoProvider({
    mode: 'demo',
    apiKey: opts.apiKey ?? 'demo-key',
    fetchImpl: mock.impl,
    now: opts.now ?? (() => NOW),
  });
  return { provider, calls: mock.calls };
}

describe('CoinGeckoProvider', () => {
  it('sends the demo API key header and maps /global fields', async () => {
    const { provider, calls } = makeProvider(() => ({
      body: {
        data: {
          active_cryptocurrencies: 20_761,
          total_market_cap: { usd: 1_691_800_248_504.77 },
          total_volume: { usd: 71_052_680_319.6 },
          market_cap_percentage: { btc: 53.2, eth: 10.1 },
          market_cap_change_percentage_24h_usd: -1.68,
          updated_at: 1_797_499_630,
        },
      },
    }));

    const result = await provider.getGlobal();
    expect(result.status).toBe('ACTIVE');
    expect(result.data).toEqual({
      activeCryptocurrencies: 20_761,
      totalMarketCapUsd: '1691800248504.77',
      totalVolume24hUsd: '71052680319.6',
      marketCapChange24hPct: '-1.68',
      btcDominancePct: '53.2',
      ethDominancePct: '10.1',
    });
    expect(result.sourceTimestamp).toBe(new Date(1_797_499_630_000).toISOString());
    expect(calls[0]?.url).toBe('https://api.coingecko.com/api/v3/global');
    expect(calls[0]?.headers['x-cg-demo-api-key']).toBe('demo-key');
  });

  it('computes annualized volatility and enriched metrics from markets + chart', async () => {
    const chart = chartPayload();
    const { provider } = makeProvider((url) => {
      if (url.includes('/coins/markets')) return { body: [marketRow()] };
      if (url.includes('/market_chart')) return { body: chart };
      throw new Error(`unexpected URL ${url}`);
    });

    const metrics = await provider.getAssetMetrics(ASSETS.BTC);
    expect(metrics.status).toBe('ACTIVE');
    expect(metrics.priceUsd).toBe('45000');
    expect(metrics.priceChange24hPct).toBe('2.5');
    expect(metrics.priceChange7dPct).toBe('-5.1');
    expect(metrics.marketCapRank).toBe(1);
    expect(metrics.annualizedVolatilityPct).toBe(annualizedVolatility(chart.prices.map((p) => p[1]))?.toFixed(6));
    expect(Number(metrics.annualizedVolatilityPct)).toBeGreaterThan(0);
    expect(metrics.athUsd).toBe('126000');
  });

  it('reuses fresh cache entries and deduplicates concurrent requests', async () => {
    let fetches = 0;
    const { provider } = makeProvider(() => {
      fetches += 1;
      return { body: { data: { active_cryptocurrencies: 1, total_market_cap: { usd: 1 }, total_volume: { usd: 1 }, market_cap_percentage: { btc: 1, eth: 1 }, updated_at: 1_797_499_630 } } };
    });

    const [a, b] = await Promise.all([provider.getGlobal(), provider.getGlobal()]);
    await provider.getGlobal();
    expect(a.status).toBe('ACTIVE');
    expect(b.status).toBe('ACTIVE');
    expect(fetches).toBe(1);
  });

  it('serves stale cache as DEGRADED on refresh failure and fails closed after the stale window', async () => {
    let now = NOW;
    let fail = false;
    const { provider } = makeProvider(
      () => {
        if (fail) return { status: 503, body: { error: 'unavailable' } };
        return {
          body: {
            data: {
              active_cryptocurrencies: 3,
              total_market_cap: { usd: 100 },
              total_volume: { usd: 10 },
              market_cap_percentage: { btc: 50, eth: 10 },
              updated_at: NOW / 1000,
            },
          },
        };
      },
      { now: () => now },
    );

    const fresh = await provider.getGlobal();
    expect(fresh.status).toBe('ACTIVE');

    fail = true;
    now = NOW + 3 * 60_000; // past the 2-minute fresh window, inside the 15-minute stale window
    const stale = await provider.getGlobal();
    expect(stale.status).toBe('DEGRADED');
    expect(stale.stale).toBe(true);
    expect(stale.data?.activeCryptocurrencies).toBe(3);
    expect(stale.reason).toContain('HTTP 503');

    now = NOW + 20 * 60_000; // beyond the 15-minute stale window
    const expired = await provider.getGlobal();
    expect(expired.status).toBe('UNAVAILABLE');
    expect(expired.data).toBeNull();
    expect(expired.reason).toContain('HTTP 503');
  });

  it('maps /coins/{id} detail into an asset profile', async () => {
    const { provider, calls } = makeProvider(() => ({
      body: {
        id: 'bitcoin',
        symbol: 'btc',
        name: 'Bitcoin',
        description: { en: 'Bitcoin is the first decentralized cryptocurrency.' },
        categories: ['Layer 1 (L1)', 'Proof of Work (PoW)'],
        image: { small: 'https://example.test/btc-small.png' },
        genesis_date: '2009-01-03',
        hashing_algorithm: 'SHA-256',
        market_cap_rank: 1,
        links: { homepage: ['https://bitcoin.org'], blockchain_site: ['https://mempool.space/'] },
        sentiment_votes_up_percentage: 60.08,
        market_data: {
          price_change_percentage_24h: 2.8,
          price_change_percentage_7d: -5.6,
          price_change_percentage_30d: -30.1,
          price_change_percentage_60d: -35,
          price_change_percentage_1y: -48.3,
          ath: { usd: 126_080 },
          ath_change_percentage: { usd: -64.3 },
          atl: { usd: 67.81 },
          circulating_supply: 20_124_390,
          total_supply: 20_124_390,
          max_supply: 21_000_000,
          last_updated: new Date(NOW).toISOString(),
        },
      },
    }));

    const result = await provider.getCoinDetail('bitcoin');
    expect(result.status).toBe('ACTIVE');
    expect(calls[0]?.url).toContain('/coins/bitcoin?');
    expect(calls[0]?.url).toContain('tickers=false');
    expect(result.data).toMatchObject({
      id: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      description: 'Bitcoin is the first decentralized cryptocurrency.',
      categories: ['Layer 1 (L1)', 'Proof of Work (PoW)'],
      imageUrl: 'https://example.test/btc-small.png',
      genesisDate: '2009-01-03',
      hashingAlgorithm: 'SHA-256',
      homepage: ['https://bitcoin.org'],
      sentimentVotesUpPct: '60.08',
      athUsd: '126080',
      atlUsd: '67.81',
      maxSupply: '21000000',
      priceChange30dPct: '-30.1',
      priceChange1yPct: '-48.3',
    });
  });

  it('maps OHLC candles and trending coins with universe membership', async () => {
    const { provider, calls } = makeProvider((url) => {
      if (url.includes('/ohlc')) {
        return {
          body: [
            [NOW - 86_400_000, 64_000, 65_000, 63_500, 64_800],
            [NOW, 64_800, 66_000, 64_000, 65_500],
          ],
        };
      }
      if (url.includes('/search/trending')) {
        return {
          body: {
            coins: [
              {
                item: {
                  id: 'bitcoin',
                  name: 'Bitcoin',
                  symbol: 'btc',
                  market_cap_rank: 1,
                  thumb: 'https://example.test/thumb.png',
                  data: {
                    price: 44_900,
                    price_change_percentage_24h: { usd: 2.8 },
                    market_cap: '$900,000,000',
                    total_volume: '$32,000,000,000',
                  },
                },
              },
              {
                item: { id: 'notcoin', name: 'Notcoin', symbol: 'not', market_cap_rank: 467, data: { price: 0.0003, market_cap: '$34,000,000', total_volume: '$89,000,000' } },
              },
            ],
          },
        };
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const ohlc = await provider.getOhlc('bitcoin', 30);
    expect(ohlc.status).toBe('ACTIVE');
    expect(ohlc.data).toHaveLength(2);
    expect(calls[0]?.url).toContain('/coins/bitcoin/ohlc?vs_currency=usd&days=30');

    const trending = await provider.getTrending();
    expect(trending.status).toBe('ACTIVE');
    expect(trending.data?.[0]).toMatchObject({
      coinGeckoId: 'bitcoin',
      symbol: 'BTC',
      priceChange24hPct: '2.8',
      marketCapUsd: '900000000',
      supportedAsset: 'BTC',
    });
    expect(trending.data?.[1]).toMatchObject({ coinGeckoId: 'notcoin', symbol: 'NOT', supportedAsset: null });
  });

  it('reports an UNAVAILABLE ping when CoinGecko rate limits', async () => {
    const { provider } = makeProvider(() => ({ status: 429, body: { status: { error_code: 429 } } }));
    const ping = await provider.ping();
    expect(ping.status).toBe('UNAVAILABLE');
    expect(ping.reason).toBe('CoinGecko HTTP 429 (rate limited)');
  });
});
