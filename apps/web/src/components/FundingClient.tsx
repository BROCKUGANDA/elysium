'use client';

import Link from 'next/link';
import { APP_ENV } from '@/lib/api';
import { useStakeTokenFaucet } from '@/lib/faucet';
import { formatBaseUnits, shortAddress } from '@/lib/format';
import { useWallet } from '@/lib/wallet';
import { Badge, Panel, SectionHeader } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';

const HYPERCORE_TESTNET_FAUCET = 'https://app.hyperliquid-testnet.xyz/drip';
const HYPERLIQUID_APP = 'https://app.hyperliquid.xyz';
const GAS_FAUCET = 'https://elysium.kinetiq.xyz/testnet-faucet';

function ExternalAction({ href, label }: { href: string; label: string }) {
  return (
    <a className="btn btn-ghost btn-sm justify-between" href={href} target="_blank" rel="noreferrer">
      <span>{label}</span>
      <span aria-hidden="true" className="text-gold">↗</span>
    </a>
  );
}

export function FundingClient() {
  const { sessionUser, address, systemConfig } = useWallet();
  const { balance, busy, error, available, claim, refresh } = useStakeTokenFaucet();
  const connected = Boolean(sessionUser && address);
  const isTestnet = APP_ENV !== 'production';

  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel gold className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="label !mb-0">Trading margin · USDC</span>
            <Badge tone="gold">HyperCore</Badge>
          </div>
          <div className="mt-3 flex items-center gap-2 text-ink">
            <Glyph name="escrow" size={16} className="text-gold" />
            <span className="font-display text-lg">Load USDC to trade BTC, ETH, SOL and every stock</span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            All HyperCore markets share one USDC margin account. You never buy the share or coin itself - you post margin and trade the perpetual, and PnL settles in USDC.
          </p>
          <div className="mt-3 grid gap-2">
            {isTestnet ? <ExternalAction href={HYPERCORE_TESTNET_FAUCET} label="HyperCore testnet USDC drip" /> : <ExternalAction href={HYPERLIQUID_APP} label="Deposit USDC on Hyperliquid" />}
            <ExternalAction href={HYPERLIQUID_APP} label="Hyperliquid account" />
            <ExternalAction href="https://elysium.kinetiq.xyz/docs/contract-addresses" label="Official Elysium contract addresses" />
            <Link className="btn btn-ghost btn-sm justify-between" href="/accounts">
              <span>Your linked trading account</span>
              <span aria-hidden="true" className="text-gold">→</span>
            </Link>
          </div>
          {isTestnet ? <p className="mt-2 text-[10px] text-muted">The testnet drip currently requires a prior mainnet deposit on the same address.</p> : null}
        </Panel>

        <Panel className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="label !mb-0">Arena stake · tUSDC</span>
            <Badge tone="silver">Elysium testnet</Badge>
          </div>
          <div className="mt-3 flex items-center gap-2 text-ink">
            <Glyph name="rewards" size={16} className="text-gold" />
            <span className="font-display text-lg">Claim stake for duels and tournaments</span>
          </div>
          <div className="mt-3 flex items-end justify-between gap-3">
            <div>
              <div className="text-[11px] text-muted">Your balance</div>
              <div className="font-mono text-2xl tabular text-gold">{connected ? (balance === null ? '…' : `${formatBaseUnits(balance)} tUSDC`) : 'Connect wallet'}</div>
              {systemConfig?.token?.address ? <div className="mt-0.5 text-[10px] text-muted">Token {shortAddress(systemConfig.token.address, 8, 5)}</div> : null}
            </div>
            <div className="flex gap-2">
              <button type="button" className="btn btn-gold btn-sm" disabled={!connected || busy || !available} onClick={() => void claim()}>{busy ? 'Claiming…' : 'Claim'}</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={!connected} onClick={() => void refresh()}>Refresh</button>
            </div>
          </div>
          {error ? <p className="mt-2 text-[11px] text-vermilion">{error}</p> : null}
          <p className="mt-2 text-[10px] text-muted">Per-address drip with a 24-hour cooldown. Entry stakes, prize pools and refunds settle in tUSDC.</p>
        </Panel>

        <Panel className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="label !mb-0">Gas · HYPE</span>
            <Badge tone="silver">Elysium</Badge>
          </div>
          <div className="mt-3 flex items-center gap-2 text-ink">
            <Glyph name="settlement" size={16} className="text-gold" />
            <span className="font-display text-lg">Keep HYPE for Elysium fees</span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">Signing in is free and off-chain. Claims, approvals and entries are on-chain Elysium transactions and need a little HYPE for gas.</p>
          <div className="mt-3 grid gap-2">
            {isTestnet ? <ExternalAction href={GAS_FAUCET} label="Elysium testnet HYPE faucet" /> : null}
            <ExternalAction href="https://elysium.kinetiq.xyz/docs/token-bridging-on-elysium" label="Bridge HYPE & tokens to Elysium" />
            <Link className="btn btn-ghost btn-sm justify-between" href="/wallet">
              <span>Wallet overview</span>
              <span aria-hidden="true" className="text-gold">→</span>
            </Link>
          </div>
        </Panel>
      </div>

      <Panel className="p-5">
        <SectionHeader eyebrow="How it works" title="Loading, buying and trading" sub="One margin account, many markets - and no custody of your funds." />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            { glyph: 'intelligence' as const, title: 'Pick a market', body: 'BTC, ETH and SOL on the primary HyperCore dex, or any stock, index or commodity on the xyz dex.' },
            { glyph: 'escrow' as const, title: 'Post USDC margin', body: 'Deposit USDC to your HyperCore account on Hyperliquid (or drip it on testnet). ELYSIUM only reads the account and never holds or moves funds.' },
            { glyph: 'performance' as const, title: 'Trade the perp', body: 'You long or short the perpetual - there are no shares or coins to buy, hold or withdraw. PnL settles in USDC.' },
            { glyph: 'rewards' as const, title: 'Stake to compete', body: 'Enter duels and tournaments with tUSDC from the arena faucet; prizes and refunds are claimed from the arena.' },
          ].map((card) => (
            <div key={card.title} className="rounded-xl border border-[var(--border)] bg-obsidian/30 p-4">
              <Glyph name={card.glyph} size={20} className="text-gold" />
              <div className="mt-3 font-display text-base text-ink">{card.title}</div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">{card.body}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
