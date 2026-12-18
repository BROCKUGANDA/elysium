'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Glyph, type GlyphName } from './glyphs/Glyph';
import { useWallet } from '@/lib/wallet';
import { api, APP_ENV } from '@/lib/api';
import { shortAddress } from '@/lib/format';

type NavItem = { href: string; label: string; glyph: GlyphName };

const NAV_PRIMARY: NavItem[] = [
  { href: '/arena', label: 'Arena', glyph: 'duel' },
  { href: '/tournaments', label: 'Tournaments', glyph: 'tournament' },
  { href: '/spectate', label: 'Spectate', glyph: 'spectator' },
  { href: '/rankings', label: 'Rankings', glyph: 'league' },
  { href: '/squads', label: 'Squads', glyph: 'squad' },
];

const NAV_MORE: NavItem[] = [
  { href: '/champions', label: 'Champions', glyph: 'champion' },
  { href: '/rewards', label: 'Rewards', glyph: 'rewards' },
  { href: '/funding', label: 'Funding', glyph: 'escrow' },
  { href: '/seasons', label: 'Seasons', glyph: 'league' },
  { href: '/intelligence', label: 'Intelligence', glyph: 'intelligence' },
  { href: '/history', label: 'My Elysium', glyph: 'performance' },
  { href: '/discover', label: 'Discover', glyph: 'intelligence' },
  { href: '/exchange', label: 'Exchange', glyph: 'settlement' },
];

const NAV: NavItem[] = [...NAV_PRIMARY, ...NAV_MORE];

const ENV_LABEL =
  APP_ENV === 'local'
    ? 'LOCAL DEVNET · FIXTURE EVIDENCE'
    : APP_ENV === 'testnet'
      ? 'ELYSIUM TESTNET · NO REAL-MONEY PRIZES'
      : 'ELYSIUM';

export function Header() {
  const pathname = usePathname();
  const { sessionUser, address, localAccounts, connecting, connectLocal, connectInjected, disconnect, walletKind, wallets, walletConnectAvailable, connectWallet, connectWalletConnect } = useWallet();
  const otherLocalAccount = localAccounts.find((a) => a.address.toLowerCase() !== (address ?? '').toLowerCase());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    setMobileOpen(false);
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!sessionUser) {
      setUnread(0);
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const res = await api<{ unread: number }>('/api/v1/notifications/unread-count');
        if (active) setUnread(res.unread);
      } catch {
        /* unread badge is non-critical */
      }
    };
    void load();
    const id = window.setInterval(load, 20_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [sessionUser]);

  useEffect(() => {
    if (!walletOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWalletOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [walletOpen]);

  const isAdmin = sessionUser?.roles.some((r) => ['ADMIN', 'MODERATOR', 'TREASURER'].includes(r));
  const isActive = (href: string) => pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));

  return (
    <>
      <div className="border-b border-gold/20 bg-gradient-to-r from-[#14110b] via-[#1c1810] to-[#14110b] px-4 py-1.5 text-center text-[10px] font-semibold uppercase tracking-[0.24em] text-gold/90">
        {ENV_LABEL}
      </div>
      <header className="sticky top-0 z-50 border-b border-[var(--border)] bg-obsidian/85 backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] w-full max-w-[1440px] items-center gap-5 px-4 md:px-8">
          <Link href="/" className="group flex shrink-0 items-center gap-3" aria-label="ELYSIUM home">
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/45 bg-gold/5 transition group-hover:border-gold group-hover:bg-gold/10">
              <Glyph name="crest" size={24} className="text-gold" />
            </span>
            <span className="hidden sm:block">
              <span className="block font-display text-xl font-semibold leading-none tracking-[0.2em] text-ink">ELYSIUM</span>
              <span className="mt-0.5 block text-[8px] font-semibold uppercase tracking-[0.28em] text-muted">Enter the arena</span>
            </span>
          </Link>

          <nav className="hidden min-w-0 flex-1 items-center gap-1 lg:flex" aria-label="Primary">
            {NAV_PRIMARY.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  isActive(item.href) ? 'bg-gold/10 text-gold' : 'text-silver hover:bg-elevated/70 hover:text-ink'
                }`}
              >
                <Glyph name={item.glyph} size={15} />
                {item.label}
              </Link>
            ))}
            <div className="relative">
              <button
                type="button"
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  moreOpen || NAV_MORE.some((item) => isActive(item.href)) ? 'bg-gold/10 text-gold' : 'text-silver hover:bg-elevated/70 hover:text-ink'
                }`}
                onClick={() => setMoreOpen((v) => !v)}
                aria-expanded={moreOpen}
                aria-haspopup="menu"
              >
                More
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`transition ${moreOpen ? 'rotate-180' : ''}`} aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {moreOpen ? (
                <div className="panel absolute left-0 top-full z-50 mt-2 grid w-64 grid-cols-2 gap-1 p-2" role="menu">
                  {NAV_MORE.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      role="menuitem"
                      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] transition ${isActive(item.href) ? 'bg-gold/10 text-gold' : 'text-silver hover:bg-elevated/70 hover:text-ink'}`}
                    >
                      <Glyph name={item.glyph} size={15} />
                      {item.label}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
            {isAdmin ? (
              <Link href="/admin" className={`whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-semibold transition ${isActive('/admin') ? 'bg-gold/10 text-gold' : 'text-gold/80 hover:text-gold'}`}>
                Admin
              </Link>
            ) : null}
          </nav>

          <div className="ml-auto flex items-center gap-1.5">
            <Link href="/discover" className="hidden rounded-lg p-2 text-silver transition hover:bg-elevated/70 hover:text-gold md:flex" aria-label="Discover">
              <Glyph name="intelligence" size={18} />
            </Link>
            <span className="mx-1 hidden h-5 w-px bg-[var(--border)] md:block" aria-hidden="true" />
            <Link href="/notifications" className="relative hidden rounded-lg p-2 text-silver transition hover:bg-elevated/70 hover:text-gold md:flex" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
              <Glyph name="spectator" size={18} />
              {unread > 0 ? <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 font-mono text-[9px] font-bold text-obsidian">{unread > 9 ? '9+' : unread}</span> : null}
            </Link>
            <button
              type="button"
              onClick={() => setWalletOpen(true)}
              className={`btn btn-sm ${sessionUser ? 'btn-ghost' : 'btn-gold'} !py-2`}
              aria-haspopup="dialog"
            >
              {sessionUser ? (
                <>
                  <span className="h-1.5 w-1.5 rounded-full bg-jade" />
                  <span className="max-w-[110px] truncate">@{sessionUser.handle}</span>
                </>
              ) : (
                <>
                  <Glyph name="escrow" size={15} />
                  Connect wallet
                </>
              )}
            </button>
            <button type="button" className="rounded-lg border border-[var(--border)] p-2 text-silver lg:hidden" onClick={() => setMobileOpen((v) => !v)} aria-label="Toggle navigation" aria-expanded={mobileOpen}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
          </div>
        </div>

        {mobileOpen ? (
          <nav className="border-t border-[var(--border)] bg-basalt/95 px-4 py-3 lg:hidden" aria-label="Mobile">
            <div className="grid grid-cols-2 gap-1.5">
              {NAV.map((item) => (
                <Link key={item.href} href={item.href} className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm ${isActive(item.href) ? 'bg-gold/10 text-gold' : 'text-silver'}`}>
                  <Glyph name={item.glyph} size={16} />
                  {item.label}
                </Link>
              ))}
              <Link href="/discover" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-silver">
                <Glyph name="intelligence" size={16} /> Discover
              </Link>
              <Link href="/exchange" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-silver">
                <Glyph name="performance" size={16} /> Exchange
              </Link>
              {isAdmin ? <Link href="/admin" className="col-span-2 rounded-lg bg-gold/10 px-3 py-2.5 text-sm font-semibold text-gold">Admin console</Link> : null}
            </div>
          </nav>
        ) : null}
      </header>

      {walletOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Wallet connection" onMouseDown={(e) => { if (e.target === e.currentTarget) setWalletOpen(false); }}>
          <div className="panel panel-gold w-full max-w-md p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="eyebrow mb-1">Trader identity</div>
                <h2 className="font-display text-2xl text-ink">{sessionUser ? 'Your Elysium account' : 'Enter with a wallet'}</h2>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWalletOpen(false)} aria-label="Close wallet dialog">Close</button>
            </div>

            {sessionUser ? (
              <div className="mt-5 space-y-4">
                <div className="panel-flat p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-ink">@{sessionUser.handle}</div>
                      <div className="mt-0.5 font-mono text-xs text-muted">{shortAddress(address ?? sessionUser.walletAddress, 8, 6)}</div>
                    </div>
                    <span className="chip chip-gold">{walletKind === 'local' ? 'Local signer' : 'Injected wallet'}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted">
                    <div>Rating <span className="font-mono text-ink">{sessionUser.rating}</span></div>
                    <div>Division <span className="text-gold">{sessionUser.division}</span></div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Link href="/wallet" onClick={() => setWalletOpen(false)} className="btn btn-ghost btn-sm">Wallet</Link>
                  <Link href="/funding" onClick={() => setWalletOpen(false)} className="btn btn-ghost btn-sm">Funding</Link>
                  <Link href="/accounts" onClick={() => setWalletOpen(false)} className="btn btn-ghost btn-sm">Trading accounts</Link>
                  <Link href="/settings" onClick={() => setWalletOpen(false)} className="btn btn-ghost btn-sm">Settings</Link>
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => { void disconnect(); setWalletOpen(false); }}>Sign out</button>
                </div>
                {walletKind === 'local' && localAccounts.length > 1 ? (
                  <div className="rounded-lg border border-[var(--border)] bg-obsidian/50 p-3 text-xs text-muted">
                    Testing a duel? Sign out and connect as <span className="text-gold">{otherLocalAccount?.label ?? 'a second eligible account'}</span> in another browser profile to accept your challenge.
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-5 space-y-3">
                {localAccounts.length > 0 ? (
                  <>
                    <p className="text-sm text-muted">Local devnet mode uses real Anvil test accounts to sign SIWE messages and submit transactions on chain 31337. Keys are public test keys and never valid on any live network.</p>
                    {localAccounts.map((account, index) => (
                      <button
                        key={account.address}
                        type="button"
                        disabled={connecting}
                        onClick={() => {
                          void connectLocal(index).then(() => setWalletOpen(false)).catch(() => undefined);
                        }}
                        className="panel-flat flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:border-gold/45 hover:bg-gold/5 disabled:opacity-50"
                      >
                        <span>
                          <span className="block font-semibold text-ink">{account.label}</span>
                          <span className="mt-0.5 block text-xs text-muted">{account.hint}</span>
                          <span className="mt-1 block font-mono text-[10px] text-silver/70">{shortAddress(account.address, 10, 6)}</span>
                        </span>
                        <span className="chip chip-gold">Connect</span>
                      </button>
                    ))}
                  </>
                ) : null}
                {wallets.length > 0 ? (
                  <div className="space-y-2">
                    {wallets.map((wallet) => (
                      <button
                        key={wallet.id}
                        type="button"
                        disabled={connecting}
                        onClick={() => {
                          void connectWallet(wallet.id).then(() => setWalletOpen(false));
                        }}
                        className="panel-flat flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:border-gold/45 hover:bg-gold/5 disabled:opacity-50"
                      >
                        <span className="font-semibold text-ink">{wallet.name}</span>
                        <span className="chip chip-gold">Detected</span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => {
                    void connectInjected().then(() => setWalletOpen(false));
                  }}
                  className={wallets.length === 0 && APP_ENV !== 'local' ? 'btn btn-gold w-full' : 'btn btn-ghost w-full text-xs'}
                >
                  {connecting ? 'Waiting for wallet…' : wallets.length > 0 ? 'Use another injected wallet' : APP_ENV !== 'local' ? `Connect wallet on chain ${APP_ENV === 'testnet' ? '99801' : ''}` : 'Use injected browser wallet instead'}
                </button>
                <button
                  type="button"
                  disabled={connecting || !walletConnectAvailable}
                  title={walletConnectAvailable ? 'Scan with a mobile wallet' : 'Set NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID to enable WalletConnect'}
                  onClick={() => {
                    void connectWalletConnect().then(() => setWalletOpen(false));
                  }}
                  className="btn btn-ghost w-full text-xs"
                >
                  WalletConnect{walletConnectAvailable ? '' : ' · not configured'}
                </button>
                <p className="text-[11px] leading-relaxed text-muted">
                  Signing is free and off-chain. ELYSIUM never asks for seed phrases or withdrawal permissions. HyperCore account linking is read-only.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 border-t border-[var(--border)] bg-obsidian/70">
      <div className="mx-auto grid w-full max-w-[1320px] gap-8 px-4 py-10 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-8">
        <div>
          <div className="flex items-center gap-2">
            <Glyph name="crest" size={22} className="text-gold" />
            <span className="font-display text-lg tracking-[0.2em] text-ink">ELYSIUM</span>
          </div>
          <p className="mt-3 max-w-sm text-xs leading-relaxed text-muted">
            The global arena for competitive trading. Every trader has a record. Every match has evidence. Every champion has a history.
          </p>
          <p className="mt-4 rounded-lg border border-gold/20 bg-gold/5 px-3 py-2 text-[11px] leading-relaxed text-gold/90">
            Testnet / local demonstrator only. No real-money prizes. Prize pools are funded with testnet tUSDC. Real-money operation requires legal, custody, compliance and independent security audit sign-off.
          </p>
        </div>
        <FooterCol title="Compete" links={[['Arena', '/arena'], ['Create Duel', '/arena/create'], ['Tournaments', '/tournaments'], ['Spectate', '/spectate']]} />
        <FooterCol title="Identity" links={[['Rankings', '/rankings'], ['Champions', '/champions'], ['Trading Accounts', '/accounts'], ['Evidence', '/evidence']]} />
        <FooterCol title="Protocol" links={[['Exchange', '/exchange'], ['Docs & Support', '/help'], ['Settings', '/settings'], ['Admin', '/admin']]} />
      </div>
      <div className="border-t border-[var(--border)] px-4 py-4 text-center text-[10px] uppercase tracking-[0.2em] text-muted/70">
        Enter the Arena. Trade for Glory.
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: Array<[string, string]> }) {
  return (
    <div>
      <div className="eyebrow mb-3">{title}</div>
      <ul className="space-y-2 text-sm text-silver">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="transition hover:text-gold">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
