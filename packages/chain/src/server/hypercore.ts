import { z } from 'zod';
import { assetSymbolForHyperCoreCoin } from '@elysium/shared';
import type { L2Book } from '../market.js';

export interface HyperCorePosition {
  asset: string;
  size: string;
  entryPx: string | null;
  notionalUsd: string;
  unrealizedPnlUsd: string;
  leverage: string | null;
  liquidationPx: string | null;
}

export interface HyperCoreAccountState {
  accountValueUsd: string;
  withdrawableUsd: string;
  positions: HyperCorePosition[];
  sourceTimestamp: string;
  sourceTimestampMs: number | null;
  raw: Record<string, unknown>;
}

export interface HyperCoreFill {
  providerEventId: string;
  time: string;
  timeMs: number;
  asset: string;
  side: 'BUY' | 'SELL';
  px: string;
  sz: string;
  fee: string;
  closedPnl: string;
  dir: string | null;
  startPosition: string;
  hash: string | null;
  oid: string | null;
  raw: Record<string, unknown>;
}

export interface HyperCoreFunding {
  providerEventId: string;
  time: string;
  timeMs: number;
  asset: string;
  amountUsd: string;
  raw: Record<string, unknown>;
}

export interface HyperCoreAssetContext {
  coin: string;
  markPx: string | null;
  oraclePx: string | null;
  midPx: string | null;
  funding: string | null;
  openInterest: string | null;
  dayNtlVlm: string | null;
  prevDayPx: string | null;
}

export interface HyperCoreCandle {
  coin: string;
  interval: string;
  openTimeMs: number;
  closeTimeMs: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

const LevelSchema = z.object({ px: z.string(), sz: z.string(), n: z.number().optional() }).passthrough();
const L2BookSchema = z.object({
  coin: z.string(),
  time: z.number(),
  levels: z.tuple([z.array(LevelSchema), z.array(LevelSchema)]),
});

const PositionSchema = z
  .object({
    coin: z.string(),
    szi: z.string(),
    entryPx: z.string().nullable().optional(),
    positionValue: z.string().default('0'),
    unrealizedPnl: z.string().default('0'),
    leverage: z.object({ type: z.string().optional(), value: z.union([z.number(), z.string()]).optional() }).passthrough().optional(),
    liquidationPx: z.string().nullable().optional(),
  })
  .passthrough();

const ClearinghouseSchema = z
  .object({
    marginSummary: z.object({ accountValue: z.string(), totalNtlPos: z.string().optional() }).passthrough(),
    withdrawable: z.string().optional().default('0'),
    assetPositions: z.array(z.object({ position: PositionSchema }).passthrough()).default([]),
    time: z.number().optional(),
  })
  .passthrough();

const FillSchema = z
  .object({
    coin: z.string(),
    px: z.string(),
    sz: z.string(),
    side: z.string(),
    time: z.number(),
    closedPnl: z.string().optional().default('0'),
    fee: z.string().optional().default('0'),
    tid: z.union([z.number(), z.string()]).optional(),
    oid: z.union([z.number(), z.string()]).optional(),
    hash: z.string().optional(),
    dir: z.string().optional(),
    startPosition: z.string().optional().default('0'),
  })
  .passthrough();

const UserFundingSchema = z.array(
  z
    .object({
      time: z.number(),
      hash: z.string().optional(),
      delta: z
        .object({
          type: z.string().optional(),
          coin: z.string(),
          usdc: z.string(),
          szi: z.string().optional(),
          fundingRate: z.string().optional(),
        })
        .passthrough(),
    })
    .passthrough(),
);

const MetaAndCtxSchema = z.tuple([
  z.object({ universe: z.array(z.object({ name: z.string(), szDecimals: z.number().optional(), maxLeverage: z.number().optional() }).passthrough()) }).passthrough(),
  z.array(z.record(z.string(), z.unknown())),
]);

const CandleSchema = z.object({ t: z.number(), T: z.number(), s: z.string(), i: z.string(), o: z.string(), c: z.string(), h: z.string(), l: z.string(), v: z.string(), n: z.number().optional() });

type JsonObject = Record<string, unknown>;
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class HyperCoreInfoProvider {
  readonly baseUrl: string;
  readonly network: string;
  private readonly timeoutMs: number;

  constructor(options: { baseUrl: string; network: string; timeoutMs?: number }) {
    this.baseUrl = options.baseUrl;
    this.network = options.network;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  private async post(body: Record<string, unknown>): Promise<unknown> {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await fetch(this.baseUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!res.ok) throw new Error(`HyperCore HTTP ${res.status}`);
        return (await res.json()) as unknown;
      } catch (error: unknown) {
        lastError = error;
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1) + Math.random() * 150));
      }
    }
    throw new Error(`HyperCore request failed: ${errorMessage(lastError)}`);
  }

  /** Contexts for every market on a dex (all markets when `dex` is omitted). */
  async getAssetContexts(dex?: string | null): Promise<Map<string, HyperCoreAssetContext>> {
    const raw = await this.post(dex ? { type: 'metaAndAssetCtxs', dex } : { type: 'metaAndAssetCtxs' });
    const parsed = MetaAndCtxSchema.safeParse(raw);
    if (!parsed.success) throw new Error('Unexpected metaAndAssetCtxs payload');
    const [meta, ctxs] = parsed.data;
    const str = (ctx: Record<string, unknown>, key: string): string | null => {
      const value = ctx[key];
      return typeof value === 'string' ? value : null;
    };
    const out = new Map<string, HyperCoreAssetContext>();
    meta.universe.forEach((market, index) => {
      const ctx = ctxs[index] ?? {};
      out.set(market.name, {
        coin: market.name,
        markPx: str(ctx, 'markPx'),
        oraclePx: str(ctx, 'oraclePx'),
        midPx: str(ctx, 'midPx'),
        funding: str(ctx, 'funding'),
        openInterest: str(ctx, 'openInterest'),
        dayNtlVlm: str(ctx, 'dayNtlVlm'),
        prevDayPx: str(ctx, 'prevDayPx'),
      });
    });
    return out;
  }

  async getAssetContext(coin: string, dex?: string | null): Promise<HyperCoreAssetContext | null> {
    return (await this.getAssetContexts(dex)).get(coin) ?? null;
  }

  /** Daily/hourly candles for a market (HIP-3 coins use the full `xyz:AAPL` name). */
  async getCandles(coin: string, interval: '1h' | '1d', startTime: number, endTime: number): Promise<HyperCoreCandle[]> {
    const raw = await this.post({ type: 'candleSnapshot', req: { coin, interval, startTime, endTime } });
    if (!Array.isArray(raw)) throw new Error(`Unexpected candleSnapshot payload for ${coin}`);
    const candles: HyperCoreCandle[] = [];
    for (const item of raw) {
      const parsed = CandleSchema.safeParse(item);
      if (!parsed.success) continue;
      const c = parsed.data;
      candles.push({ coin: c.s, interval: c.i, openTimeMs: c.t, closeTimeMs: c.T, open: c.o, high: c.h, low: c.l, close: c.c, volume: c.v });
    }
    return candles.sort((a, b) => a.openTimeMs - b.openTimeMs);
  }

  async getL2Book(coin: string): Promise<L2Book> {
    const raw = await this.post({ type: 'l2Book', coin });
    const parsed = L2BookSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`Unexpected l2Book payload for ${coin}`);
    return {
      coin: parsed.data.coin,
      time: parsed.data.time,
      levels: [parsed.data.levels[0].map((l) => ({ px: l.px, sz: l.sz, n: l.n })), parsed.data.levels[1].map((l) => ({ px: l.px, sz: l.sz, n: l.n }))],
    };
  }

  async getAllMids(dex?: string | null): Promise<Record<string, string>> {
    const raw = await this.post(dex ? { type: 'allMids', dex } : { type: 'allMids' });
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Unexpected allMids payload');
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'string') out[key] = value;
    }
    return out;
  }

  async getClearinghouseState(user: string): Promise<HyperCoreAccountState> {
    const raw = await this.post({ type: 'clearinghouseState', user });
    const parsed = ClearinghouseSchema.safeParse(raw);
    if (!parsed.success) throw new Error('Unexpected clearinghouseState payload');
    const data = parsed.data;
    const timeMs = data.time ?? null;
    const positions: HyperCorePosition[] = data.assetPositions.map(({ position }) => ({
      asset: assetSymbolForHyperCoreCoin(position.coin) ?? position.coin,
      size: position.szi,
      entryPx: position.entryPx ?? null,
      notionalUsd: position.positionValue,
      unrealizedPnlUsd: position.unrealizedPnl,
      leverage: position.leverage?.value !== undefined ? String(position.leverage.value) : null,
      liquidationPx: position.liquidationPx ?? null,
    }));
    return {
      accountValueUsd: data.marginSummary.accountValue,
      withdrawableUsd: data.withdrawable,
      positions,
      sourceTimestamp: timeMs ? new Date(timeMs).toISOString() : new Date().toISOString(),
      sourceTimestampMs: timeMs,
      raw: data as unknown as JsonObject,
    };
  }

  async getUserFillsByTime(user: string, startTime: number, endTime?: number): Promise<HyperCoreFill[]> {
    const body: Record<string, unknown> = { type: 'userFillsByTime', user, startTime, aggregateByTime: false };
    if (endTime !== undefined) body.endTime = endTime;
    const raw = await this.post(body);
    if (!Array.isArray(raw)) throw new Error('Unexpected userFillsByTime payload');
    const fills: HyperCoreFill[] = [];
    for (const item of raw) {
      const parsed = FillSchema.safeParse(item);
      if (!parsed.success) continue;
      const f = parsed.data;
      const side: 'BUY' | 'SELL' = f.side === 'A' || f.side.toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
      const eventId = f.tid !== undefined ? String(f.tid) : `${f.hash ?? 'fill'}-${f.oid ?? '0'}-${f.time}`;
      fills.push({
        providerEventId: eventId,
        time: new Date(f.time).toISOString(),
        timeMs: f.time,
        asset: assetSymbolForHyperCoreCoin(f.coin) ?? f.coin,
        side,
        px: f.px,
        sz: f.sz,
        fee: f.fee,
        closedPnl: f.closedPnl,
        dir: f.dir ?? null,
        startPosition: f.startPosition,
        hash: f.hash ?? null,
        oid: f.oid !== undefined ? String(f.oid) : null,
        raw: f as unknown as JsonObject,
      });
    }
    return fills.sort((a, b) => a.timeMs - b.timeMs);
  }

  async getUserFunding(user: string, startTime: number, endTime?: number): Promise<HyperCoreFunding[]> {
    const body: Record<string, unknown> = { type: 'userFunding', user, startTime };
    if (endTime !== undefined) body.endTime = endTime;
    const raw = await this.post(body);
    const parsed = UserFundingSchema.safeParse(raw);
    if (!parsed.success) throw new Error('Unexpected userFunding payload');
    return parsed.data.map((item) => {
      const eventId = `${item.hash ?? 'funding'}-${item.delta.coin}-${item.time}`;
      return {
        providerEventId: eventId,
        time: new Date(item.time).toISOString(),
        timeMs: item.time,
        asset: assetSymbolForHyperCoreCoin(item.delta.coin) ?? item.delta.coin,
        amountUsd: item.delta.usdc,
        raw: item as unknown as JsonObject,
      };
    });
  }
}
