'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, SectionHeader, Skeleton } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';
import { formatDateTime, formatUsd } from '@/lib/format';

interface ProviderCard {
  id: string;
  name: string;
  description: string;
  status: string;
  network?: string;
  permissions?: string[];
  reason?: string;
}

interface LinkedAccount {
  id: string;
  provider: string;
  network: string;
  accountRef: string;
  status: string;
  permissions: string[];
  ownershipVerifiedAt: string | null;
  lastHealthAt: string | null;
  dataFreshnessAt: string | null;
  snapshot: { accountValueUsd?: string; withdrawableUsd?: string; positions?: unknown[]; sourceTimestamp?: string } | null;
}

export default function AccountsPage() {
  const { sessionUser, address, systemConfig, signMessage, notify, loadConfig } = useWallet();
  const [providers, setProviders] = useState<ProviderCard[]>([]);
  const [accounts, setAccounts] = useState<LinkedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, a] = await Promise.all([
        api<ProviderCard[]>('/api/v1/accounts/providers'),
        sessionUser ? api<LinkedAccount[]>('/api/v1/accounts') : Promise.resolve([]),
      ]);
      setProviders(p);
      setAccounts(a);
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [sessionUser]);

  useEffect(() => {
    void load();
    if (!systemConfig) void loadConfig();
  }, [load, loadConfig, systemConfig]);

  const linkHypercore = async () => {
    if (!sessionUser || !address || !systemConfig) { notify('Connect a wallet first', 'error'); return; }
    setBusy('link');
    setError(null);
    try {
      const nonce = await api<{ message: string }>(`/api/v1/auth/nonce?address=${address}&chainId=${systemConfig.chainId}&purpose=ACCOUNT_LINK`);
      const signature = await signMessage(nonce.message);
      await api('/api/v1/accounts/hypercore/verify', { method: 'POST', body: JSON.stringify({ address, message: nonce.message, signature }) });
      notify('HyperCore account verified read-only', 'success');
      await load();
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const act = async (id: string, action: 'refresh' | 'revoke') => {
    setBusy(`${action}:${id}`);
    setError(null);
    try {
      if (action === 'refresh') await api(`/api/v1/accounts/${id}/refresh`, { method: 'POST' });
      else await api(`/api/v1/accounts/${id}`, { method: 'DELETE' });
      notify(action === 'refresh' ? 'Account snapshot refreshed' : 'Account link revoked', 'success');
      await load();
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Trading accounts"
        title="Connect read-only performance evidence"
        sub="ELYSIUM reads HyperCore account equity, positions and fills to build Proof of Performance packages. No withdrawal, transfer or trading permissions are ever requested."
        actions={<Link href="/exchange" className="btn btn-ghost">Market intelligence</Link>}
      />
      {error ? <div className="mb-5"><ErrorBanner message={error} /></div> : null}

      {!sessionUser ? <EmptyState icon="escrow" title="Connect a wallet to link a trading account" body="Account ownership is proven by signing a challenge with the same wallet that owns your ELYSIUM identity." /> : (
        <>
          <div className="mb-8 grid gap-4 lg:grid-cols-3">
            {loading ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-44 w-full" />) : providers.map((p) => (
              <Panel key={p.id} className="flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold"><Glyph name="escrow" size={19} /></span>
                  <Badge tone={p.status === 'AVAILABLE' ? 'jade' : 'silver'}>{p.status.replace(/_/g, ' ')}</Badge>
                </div>
                <h3 className="mt-3 font-display text-xl text-ink">{p.name}</h3>
                <p className="mt-1.5 flex-1 text-xs leading-relaxed text-muted">{p.description}</p>
                {p.reason ? <p className="mt-2 rounded-md border border-[var(--border)] bg-obsidian/50 p-2 text-[11px] text-muted">{p.reason}</p> : null}
                {p.permissions && p.permissions.length > 0 ? <div className="mt-3 flex flex-wrap gap-1">{p.permissions.map((perm) => <span key={perm} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-silver">{perm.replace(/_/g, ' ')}</span>)}</div> : null}
                {p.id === 'HYPERCORE' && p.status === 'AVAILABLE' ? (
                  <button type="button" className="btn btn-gold mt-4" disabled={busy === 'link' || !systemConfig} onClick={() => void linkHypercore()}>{busy === 'link' ? 'Verifying ownership…' : 'Verify HyperCore account'}</button>
                ) : null}
              </Panel>
            ))}
          </div>

          <SectionHeader eyebrow="Linked accounts" title="Verification, health & permissions" />
          {loading ? <Skeleton className="h-32 w-full" /> : accounts.length === 0 ? (
            <Panel className="p-8 text-center text-sm text-muted">No trading account linked yet. Use <span className="text-gold">Verify HyperCore account</span> above to sign the ownership challenge.</Panel>
          ) : (
            <div className="space-y-3">
              {accounts.map((a) => (
                <Panel key={a.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{a.provider}</span>
                        <Badge tone={a.status === 'VERIFIED' ? 'jade' : a.status === 'VERIFIED_EMPTY' ? 'gold' : a.status === 'REVOKED' ? 'red' : 'silver'}>{a.status.replace(/_/g, ' ')}</Badge>
                        <span className="text-[11px] text-muted">{a.network}</span>
                      </div>
                      <div className="mt-1 break-all font-mono text-xs text-silver">{a.accountRef}</div>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-muted">
                        <span>Ownership verified {a.ownershipVerifiedAt ? formatDateTime(a.ownershipVerifiedAt) : '—'}</span>
                        <span>·</span>
                        <span>Last health check {a.lastHealthAt ? formatDateTime(a.lastHealthAt) : '—'}</span>
                        <span>·</span>
                        <span>Source data {a.dataFreshnessAt ? formatDateTime(a.dataFreshnessAt) : '—'}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1">{a.permissions.map((perm) => <span key={perm} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-silver">{perm.replace(/_/g, ' ')}</span>)}</div>
                    </div>
                    <div className="flex gap-2">
                      {a.status !== 'REVOKED' ? <button type="button" className="btn btn-ghost btn-sm" disabled={busy === `refresh:${a.id}`} onClick={() => void act(a.id, 'refresh')}>{busy === `refresh:${a.id}` ? 'Refreshing…' : 'Refresh'}</button> : null}
                      {a.status !== 'REVOKED' ? <button type="button" className="btn btn-ghost btn-sm !text-vermilion" disabled={busy === `revoke:${a.id}`} onClick={() => void act(a.id, 'revoke')}>{busy === `revoke:${a.id}` ? 'Revoking…' : 'Revoke'}</button> : null}
                    </div>
                  </div>
                  {a.snapshot ? (
                    <div className="mt-4 grid gap-2 sm:grid-cols-3">
                      <div className="panel-flat p-3"><div className="label !mb-0.5">Account value</div><div className="font-mono text-sm text-ink tabular">{a.snapshot.accountValueUsd ? formatUsd(Number(a.snapshot.accountValueUsd)) : '—'}</div></div>
                      <div className="panel-flat p-3"><div className="label !mb-0.5">Withdrawable</div><div className="font-mono text-sm text-ink tabular">{a.snapshot.withdrawableUsd ? formatUsd(Number(a.snapshot.withdrawableUsd)) : '—'}</div></div>
                      <div className="panel-flat p-3"><div className="label !mb-0.5">Open positions</div><div className="font-mono text-sm text-ink tabular">{a.snapshot.positions ? a.snapshot.positions.length : 0}</div></div>
                    </div>
                  ) : null}
                </Panel>
              ))}
            </div>
          )}
        </>
      )}
    </PageTransition>
  );
}
