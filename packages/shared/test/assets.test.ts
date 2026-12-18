import { describe, expect, it } from 'vitest';
import { ASSETS, SUPPORTED_ASSETS, assetSymbolForHyperCoreCoin } from '../src/assets.js';

describe('asset universe', () => {
  it('is keyed by symbol with unique HyperCore coins', () => {
    const entries = Object.entries(ASSETS);
    expect(entries.length).toBe(160);
    expect(new Set(SUPPORTED_ASSETS).size).toBe(entries.length);
    for (const [key, asset] of entries) expect(asset.symbol).toBe(key);
    expect(new Set(entries.map(([, asset]) => asset.hyperCoreCoin)).size).toBe(entries.length);
  });

  it('keeps CoinGecko coverage crypto-only and maps stocks to the xyz dex', () => {
    for (const asset of Object.values(ASSETS)) {
      if (asset.assetClass === 'STOCK') {
        expect(asset.coinGeckoId).toBeNull();
        expect(asset.dex).toBe('xyz');
        expect(asset.hyperCoreCoin).toBe(`xyz:${asset.symbol}`);
      } else {
        expect(asset.coinGeckoId).not.toBeNull();
        expect(asset.dex).toBeNull();
      }
    }
  });

  it('maps HyperCore coin strings back to ELYSIUM symbols', () => {
    expect(assetSymbolForHyperCoreCoin('BTC')).toBe('BTC');
    expect(assetSymbolForHyperCoreCoin('xyz:AAPL')).toBe('AAPL');
    expect(assetSymbolForHyperCoreCoin('XYZ:AAPL')).toBe('AAPL');
    expect(assetSymbolForHyperCoreCoin('xyz:NOT_LISTED')).toBeNull();
  });
});
