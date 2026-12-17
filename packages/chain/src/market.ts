import type { Hex } from 'viem';

export interface L2Level {
  px: string;
  sz: string;
  n?: number;
}

export interface L2Book {
  coin: string;
  time: number;
  levels: [L2Level[], L2Level[]];
}

export interface BookMetrics {
  coin: string;
  sourceTimestamp: string;
  sourceTimestampMs: number | null;
  bestBid: string | null;
  bestAsk: string | null;
  midPrice: string | null;
  depthWithin50bpsUsd: string;
  slippageBpsFor10k: string | null;
  buySlippageBps: string | null;
  sellSlippageBps: string | null;
}

const BPS_50 = 0.005;

function toNumber(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function computeBookMetrics(book: L2Book, notionalUsd = 10_000): BookMetrics {
  const bids = [...book.levels[0]].map((l) => ({ px: toNumber(l.px), sz: toNumber(l.sz) })).filter((l) => l.px > 0 && l.sz > 0).sort((a, b) => b.px - a.px);
  const asks = [...book.levels[1]].map((l) => ({ px: toNumber(l.px), sz: toNumber(l.sz) })).filter((l) => l.px > 0 && l.sz > 0).sort((a, b) => a.px - b.px);
  const bestBid = bids[0]?.px ?? null;
  const bestAsk = asks[0]?.px ?? null;
  const mid = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;
  const timeMs = Number.isFinite(book.time) ? book.time : null;

  if (mid === null) {
    return {
      coin: book.coin,
      sourceTimestamp: timeMs ? new Date(timeMs).toISOString() : '',
      sourceTimestampMs: timeMs,
      bestBid: null,
      bestAsk: null,
      midPrice: null,
      depthWithin50bpsUsd: '0',
      slippageBpsFor10k: null,
      buySlippageBps: null,
      sellSlippageBps: null,
    };
  }

  const midPrice = mid;
  const lower = midPrice * (1 - BPS_50);
  const upper = midPrice * (1 + BPS_50);
  const bidDepth = bids.filter((l) => l.px >= lower).reduce((sum, l) => sum + l.px * l.sz, 0);
  const askDepth = asks.filter((l) => l.px <= upper).reduce((sum, l) => sum + l.px * l.sz, 0);

  function slippageForSide(levels: Array<{ px: number; sz: number }>, side: 'BUY' | 'SELL'): number | null {
    let remaining = notionalUsd;
    let cost = 0;
    let qty = 0;
    for (const level of levels) {
      if (remaining <= 0) break;
      const levelNotional = level.px * level.sz;
      const takeNotional = Math.min(remaining, levelNotional);
      const takeQty = takeNotional / level.px;
      cost += takeNotional;
      qty += takeQty;
      remaining -= takeNotional;
    }
    if (remaining > 0.01 || qty <= 0) return null;
    const avgPrice = cost / qty;
    const slip = side === 'BUY' ? ((avgPrice - midPrice) / midPrice) * 10000 : ((midPrice - avgPrice) / midPrice) * 10000;
    return Math.max(0, slip);
  }

  const buy = slippageForSide(asks, 'BUY');
  const sell = slippageForSide(bids, 'SELL');
  const worst = buy === null || sell === null ? null : Math.max(buy, sell);

  return {
    coin: book.coin,
    sourceTimestamp: timeMs ? new Date(timeMs).toISOString() : '',
    sourceTimestampMs: timeMs,
    bestBid: bestBid?.toString() ?? null,
    bestAsk: bestAsk?.toString() ?? null,
    midPrice: midPrice.toFixed(8),
    depthWithin50bpsUsd: Math.min(bidDepth, askDepth).toFixed(2),
    slippageBpsFor10k: worst === null ? null : worst.toFixed(4),
    buySlippageBps: buy === null ? null : buy.toFixed(4),
    sellSlippageBps: sell === null ? null : sell.toFixed(4),
  };
}

export function hexToBigIntSafe(hex: Hex): bigint {
  return BigInt(hex);
}
