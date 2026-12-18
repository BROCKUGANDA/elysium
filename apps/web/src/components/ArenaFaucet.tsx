'use client';

import Link from 'next/link';
import { Badge, Panel } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { useStakeTokenFaucet } from '@/lib/faucet';
import { formatBaseUnits, shortAddress } from '@/lib/format';
import { useAssetUniverse } from '@/lib/useAssetUniverse';
import { useWallet } from '@/lib/wallet';

const FALLBACK_CRYPTO = [
  { symbol: 'BTC', name: 'Bitcoin' },
  { symbol: 'ETH', name: 'Ethereum' },
  { symbol: 'SOL', name: 'Solana' },
];

const HYPERCORE_FAUCET_URL = 'https://app.hyperliquid-testnet.xyz/drip';
const GAS_FAUCET_URL = 'https://elysium.kinetiq.xyz/testnet-faucet';

/**
 * Testnet funding panel for the arena: the on-chain tUSDC drip plus the
 * external faucets that fund the HyperCore trading account behind BTC/ETH/SOL.
 */
export function ArenaFaucet() {
  const { sessionUser, address, systemConfig } = useWallet();
  const { balance, busy, error, available, claim, refresh } = useStakeTokenFaucet();
  const { assets, error: universeError } = useAssetUniverse();
  const connected = Boolean(sessionUser && address);
  const cryptoMarkets = (assets ?? []).filter((asset) => asset.assetClass === 'CRYPTO');
  const stockMarkets = (assets ?? []).filter((asset) => asset.assetClass === 'STOCK');
  const cryptoChips = cryptoMarkets.length > 0 ? cryptoMarkets : FALLBACK_CRYPTO;

  return (
    <Panel gold className="mb-6 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="eyebrow mb-1.5">Testnet faucet</div>
          <h2 className="font-display text-2xl text-ink md:text-3xl">Fund your arena kit</h2>
          <p className="mt-1 max-w-xl text-sm text-muted">Claim stake tokens for duels and tournaments, then fund the HyperCore account you trade with.</p>
        </div>
        <Badge tone="gold">Testnet only · no real value</Badge>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="panel-flat p-4">
          <div className="flex items-center gap-2">
            <Glyph name="rewards" size={16} className="text-gold" />
            <span className="label !mb-0">Arena stake · tUSDC</span>
          </div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[11px] text-muted">Your balance</div>
              <div className="font-mono text-2xl tabular text-gold">{connected ? (balance === null ? '…' : `${formatBaseUnits(balance)} tUSDC`) : 'Connect wallet'}</div>
              {systemConfig?.token?.address ? <div className="mt-0.5 text-[10px] text-muted">Token {shortAddress(systemConfig.token.address, 8, 5)}</div> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-gold btn-sm" disabled={!connected || busy || !available} onClick={() => void claim()}>
                {busy ? 'Claiming…' : 'Claim tUSDC'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={!connected} onClick={() => void refresh()}>
                Refresh
              </button>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            tUSDC is the only on-chain arena asset: entry stakes, prize pools, sponsor funds and refunds all settle in it. The faucet drips per address with a 24-hour cooldown.
          </p>
          {!connected ? <p className="mt-2 text-[11px] text-gold">Connect a wallet from the header to claim.</p> : null}
          {!available ? <p className="mt-2 text-[11px] text-muted">Faucet is unavailable in this environment or disabled by feature flag.</p> : null}
          {error ? <p className="mt-2 rounded-md border border-vermilion/40 bg-vermilion/5 px-2.5 py-2 text-[11px] text-vermilion">{error}</p> : null}
        </div>

        <div className="panel-flat p-4">
          <div className="flex items-center gap-2">
            <Glyph name="intelligence" size={16} className="text-gold" />
            <span className="label !mb-0">Trading markets · HyperCore</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {cryptoChips.map((market) => (
              <span key={market.symbol} className="chip chip-gold">
                <span className="font-mono">{market.symbol}</span> · {market.name}
              </span>
            ))}
          </div>
          {stockMarkets.length > 0 ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-[11px] text-silver">Stocks &amp; markets · {stockMarkets.length}</summary>
              <div className="mt-2 flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
                {stockMarkets.map((market) => (
                  <span key={market.symbol} className="chip" title={market.hyperCoreCoin}>{market.symbol}</span>
                ))}
              </div>
            </details>
          ) : null}
          {universeError ? <p className="mt-2 text-[10px] text-muted">Market list unavailable.</p> : null}
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            BTC, ETH and SOL are perpetual markets on HyperCore; stock, index and commodity markets on the xyz dex trade the same way. Every market shares one HyperCore USDC margin account - there is no per-asset token to mint.
          </p>
          <div className="mt-3 grid gap-2">
            <a className="btn btn-ghost btn-sm justify-between" href={HYPERCORE_FAUCET_URL} target="_blank" rel="noreferrer">
              <span>HyperCore testnet USDC</span>
              <span aria-hidden="true" className="text-gold">↗</span>
            </a>
            <a className="btn btn-ghost btn-sm justify-between" href={GAS_FAUCET_URL} target="_blank" rel="noreferrer">
              <span>Elysium testnet gas · HYPE</span>
              <span aria-hidden="true" className="text-gold">↗</span>
            </a>
            <Link className="btn btn-ghost btn-sm justify-between" href="/funding">
              <span>Full funding guide</span>
              <span aria-hidden="true" className="text-gold">→</span>
            </Link>
          </div>
          <p className="mt-2 text-[10px] text-muted">HyperCore&apos;s testnet drip currently requires a prior mainnet deposit on the same address.</p>
        </div>
      </div>
    </Panel>
  );
}
