'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { EmptyState, ErrorBanner, PageHeader, Panel, SectionHeader, Stat } from '@/components/ui';
import { PageTransition } from '@/components/motion';

type SectionId = 'overview' | 'users' | 'accounts' | 'competitions' | 'integrity' | 'disputes' | 'settlements' | 'treasury' | 'sponsors' | 'market-health' | 'contracts' | 'audit' | 'flags';

const SECTIONS: Array<{ id: SectionId; label: string; endpoint: string; title: string; note: string }> = [
  { id: 'overview', label: 'Operations overview', endpoint: '/api/v1/admin/overview', title: 'Operations overview', note: 'Live counts and settlement queue state across the platform.' },
  { id: 'users', label: 'Users', endpoint: '/api/v1/admin/users', title: 'User management', note: 'Seek users, inspect roles, suspend or restore accounts with an audit reason.' },
  { id: 'accounts', label: 'Account verification', endpoint: '/api/v1/admin/account-verifications', title: 'Account verification', note: 'Linked trading accounts across all participants and their verification states.' },
  { id: 'competitions', label: 'Competitions', endpoint: '/api/v1/admin/competitions', title: 'Competition management', note: 'All duels with lifecycle, settlement and on-chain state.' },
  { id: 'integrity', label: 'Fraud & integrity', endpoint: '/api/v1/admin/alerts', title: 'Fraud and integrity alerts', note: 'Explainable integrity alerts; decisions are recorded with rationale and audit trail.' },
  { id: 'disputes', label: 'Disputes', endpoint: '/api/v1/admin/disputes', title: 'Dispute adjudication', note: 'Open and resolved disputes with on-chain resolution records.' },
  { id: 'settlements', label: 'Settlements', endpoint: '/api/v1/admin/settlements', title: 'Settlement monitor', note: 'Propose, finalize and retry settlement transactions. Idempotent chain client state.' },
  { id: 'treasury', label: 'Treasury', endpoint: '/api/v1/admin/treasury', title: 'Treasury & fee accounting', note: 'Protocol fees are separated from participant reward liabilities.' },
  { id: 'sponsors', label: 'Sponsors', endpoint: '/api/v1/admin/sponsors', title: 'Sponsor management', note: 'Sponsor vault contributions and records.' },
  { id: 'market-health', label: 'Market & integration health', endpoint: '/api/v1/admin/market-health', title: 'Market data & integration health', note: 'Live probes for RPC, HyperCore, CoinGecko, EL1Read, Postgres, Redis and event stream.' },
  { id: 'contracts', label: 'Contract monitoring', endpoint: '/api/v1/admin/contracts', title: 'Contract monitoring', note: 'Deployed addresses, pause state and accounting balances.' },
  { id: 'audit', label: 'Audit logs', endpoint: '/api/v1/admin/audit-logs', title: 'Audit ledger', note: 'Immutable operator action history.' },
  { id: 'flags', label: 'Feature configuration', endpoint: '/api/v1/admin/feature-flags', title: 'Feature flags', note: 'Runtime feature gates for the platform.' },
];

export default function AdminPage() {
  const { sessionUser } = useWallet();
  const [section, setSection] = useState<SectionId>('overview');
  const [data, setData] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];

  const load = useCallback(async (id: SectionId) => {
    const def = SECTIONS.find((s) => s.id === id) ?? SECTIONS[0];
    setLoading(true);
    setError(null);
    try {
      setData(await api<unknown>(def.endpoint));
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(section);
  }, [section, load]);

  const post = async (path: string, body: unknown, method = 'POST') => {
    try {
      await api(path, { method, body: JSON.stringify(body) });
      await load(section);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  };

  if (!sessionUser) {
    return (
      <PageTransition>
        <PageHeader eyebrow="Administration" title="Operations console" sub="Authenticated staff environment for platform operations." />
        <EmptyState icon="integrity" title="Staff session required" body="Sign in with a wallet granted an ADMIN, MODERATOR or TREASURER role to access the operations console." />
      </PageTransition>
    );
  }

  const overview = data as { counts?: Record<string, number> } | null;

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Administration"
        title="Operations console"
        sub="Staff-only operational environment. Every action is audited and permission checked server-side."
        actions={<button type="button" className="btn btn-ghost" onClick={() => void load(section)}>Refresh</button>}
      />
      <div className="grid gap-5 lg:grid-cols-[250px_1fr]">
        <Panel className="h-fit p-3 lg:sticky lg:top-24">
          <nav className="space-y-0.5">
            {SECTIONS.map((s) => (
              <button key={s.id} type="button" onClick={() => setSection(s.id)} className={`block w-full rounded-md px-3 py-2 text-left text-xs transition ${section === s.id ? 'bg-gold/10 text-gold' : 'text-muted hover:bg-white/[0.03] hover:text-silver'}`}>
                {s.label}
              </button>
            ))}
            <Link href="/tournaments" className="block rounded-md px-3 py-2 text-xs text-muted hover:text-silver">Tournament management (public console)</Link>
          </nav>
        </Panel>
        <div className="min-w-0 space-y-4">
          <div>
            <SectionHeader eyebrow="Section" title={current.title} />
            <p className="-mt-2 text-xs text-muted">{current.note}</p>
          </div>
          {error ? <ErrorBanner message={error} onRetry={() => void load(section)} /> : null}
          {section === 'overview' && overview?.counts ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(overview.counts).map(([k, v]) => <Stat key={k} label={k.replace(/([A-Z])/g, ' $1')} value={String(v)} icon="league" />)}
            </div>
          ) : null}
          {section === 'users' && Array.isArray(data) ? (
            <Panel className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead><tr><th>Handle</th><th>Region</th><th>Rating</th><th>Record</th><th>Status</th><th>Roles</th><th></th></tr></thead>
                  <tbody>
                    {(data as Array<{ id: string; handle: string; region: string | null; rating: string | null; wins: number | null; losses: number | null; suspendedAt: string | null; roles: string[] }>).map((u) => (
                      <tr key={u.id}>
                        <td><Link href={`/traders/${u.handle}`} className="font-semibold text-ink hover:text-gold">@{u.handle}</Link></td>
                        <td className="text-muted">{u.region ?? '—'}</td>
                        <td className="font-mono text-silver">{u.rating ? Number(u.rating).toFixed(0) : '—'}</td>
                        <td className="font-mono text-silver">{u.wins ?? 0}-{u.losses ?? 0}</td>
                        <td className="text-xs">{u.suspendedAt ? <span className="text-vermilion">Suspended</span> : <span className="text-jade">Active</span>}</td>
                        <td className="text-[10px] text-muted">{u.roles.join(', ') || 'USER'}</td>
                        <td className="text-right">
                          {u.suspendedAt ? (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void post(`/api/v1/admin/users/${u.id}/unsuspend`, {})}>Restore</button>
                          ) : (
                            <button type="button" className="btn btn-ghost btn-sm !text-vermilion" onClick={() => { const reason = window.prompt('Reason for suspension (audited):'); if (reason) void post(`/api/v1/admin/users/${u.id}/suspend`, { reason }); }}>Suspend</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
          {section === 'integrity' && Array.isArray(data) ? (
            <div className="space-y-2">
              {(data as Array<{ id: string; competitionTitle: string | null; competitionId: string; rule: string; severity: string; blocking: boolean; disqualifying: boolean; state: string; details: unknown; rationale: string | null; createdAt: string }>).map((a) => (
                <Panel key={a.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ink">{a.rule}</span>
                        <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-muted">{a.severity}{a.blocking ? ' · blocking' : ''}{a.disqualifying ? ' · disqualifying' : ''}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] ${a.state === 'OPEN' ? 'bg-gold/15 text-gold' : 'bg-white/5 text-muted'}`}>{a.state}</span>
                      </div>
                      <div className="mt-1 text-xs text-muted">{a.competitionTitle ?? a.competitionId} · {a.createdAt.slice(0, 16).replace('T', ' ')}</div>
                      <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md bg-obsidian/50 p-2 font-mono text-[10px] text-silver">{JSON.stringify(a.details, null, 2)}</pre>
                    </div>
                    {a.state === 'OPEN' ? (
                      <div className="flex shrink-0 gap-2">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { const rationale = window.prompt('Rationale for confirming this alert (audited):'); if (rationale) void post(`/api/v1/admin/alerts/${a.id}/decision`, { state: 'CONFIRMED', rationale }); }}>Confirm</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { const rationale = window.prompt('Rationale for dismissing this alert (audited):'); if (rationale) void post(`/api/v1/admin/alerts/${a.id}/decision`, { state: 'DISMISSED', rationale }); }}>Dismiss</button>
                      </div>
                    ) : null}
                  </div>
                </Panel>
              ))}
            </div>
          ) : null}
          {section === 'disputes' && Array.isArray(data) ? (
            <div className="space-y-2">
              {(data as Array<{ id: string; competitionTitle: string | null; handle: string | null; status: string; bondAmountBaseUnits: string; reasonHash: string; evidenceHash: string; ruling: string | null; createdAt: string }>).map((d) => (
                <Panel key={d.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <div className="font-semibold text-ink">{d.competitionTitle ?? 'Dispute'} <span className="ml-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] text-muted">{d.status}</span></div>
                    <div className="mt-1 text-xs text-muted">Opened by @{d.handle ?? 'unknown'} · bond {d.bondAmountBaseUnits} base units · ruling {d.ruling ?? 'pending'}</div>
                    <div className="mt-1 break-all font-mono text-[10px] text-muted">{d.evidenceHash}</div>
                  </div>
                  {d.status === 'OPEN' ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
                      const ruling = window.prompt('Ruling: UPHOLD, OVERTURN or INVALIDATE');
                      if (!ruling) return;
                      const resolutionHash = window.prompt('Resolution hash (0x + 64 hex)');
                      const rationale = window.prompt('Rationale (audited)');
                      if (resolutionHash && rationale) void post(`/api/v1/admin/disputes/${d.id}/resolve`, { ruling, resolutionHash, rationale });
                    }}>Resolve</button>
                  ) : null}
                </Panel>
              ))}
            </div>
          ) : null}
          {section === 'settlements' && Array.isArray(data) ? (
            <Panel className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead><tr><th>Competition</th><th>Status</th><th>Blockers</th><th>Last error</th><th></th></tr></thead>
                  <tbody>
                    {(data as Array<{ competitionId: string; status: string; blockers: unknown; lastError: string | null }>).map((s) => (
                      <tr key={s.competitionId}>
                        <td><Link href={`/arena/${s.competitionId}`} className="font-mono text-xs text-gold hover:underline">{s.competitionId.slice(0, 8)}…</Link></td>
                        <td className="text-silver">{s.status}</td>
                        <td className="max-w-[220px] truncate text-xs text-muted">{Array.isArray(s.blockers) ? s.blockers.join(', ') || '—' : '—'}</td>
                        <td className="max-w-[240px] truncate text-xs text-vermilion">{s.lastError ?? '—'}</td>
                        <td className="text-right"><button type="button" className="btn btn-ghost btn-sm" onClick={() => void post(`/api/v1/admin/settlements/${s.competitionId}/retry`, {})}>Retry</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}
          {section === 'flags' && Array.isArray(data) ? (
            <div className="space-y-2">
              {(data as Array<{ key: string; enabled: boolean; updatedAt: string }>).map((f) => (
                <Panel key={f.key} className="flex items-center justify-between gap-4 p-4">
                  <div><div className="font-mono text-sm text-ink">{f.key}</div><div className="text-[11px] text-muted">Updated {f.updatedAt.slice(0, 16).replace('T', ' ')}</div></div>
                  <button type="button" className={f.enabled ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm'} onClick={() => void post('/api/v1/admin/feature-flags', { key: f.key, enabled: !f.enabled }, 'PATCH')}>{f.enabled ? 'Enabled' : 'Disabled'}</button>
                </Panel>
              ))}
            </div>
          ) : null}
          {data !== null && !['overview', 'users', 'integrity', 'disputes', 'settlements', 'flags'].includes(section) ? (
            <Panel className="p-4">
              <pre className="max-h-[620px] overflow-auto whitespace-pre-wrap break-word font-mono text-[11px] leading-relaxed text-silver">{JSON.stringify(data, null, 2)}</pre>
            </Panel>
          ) : null}
          {loading ? <div className="text-center text-xs text-muted">Loading live operator data…</div> : null}
          {!loading && !error && data === null ? <Panel className="p-8 text-center text-sm text-muted">No records returned for this section.</Panel> : null}
        </div>
      </div>
    </PageTransition>
  );
}
