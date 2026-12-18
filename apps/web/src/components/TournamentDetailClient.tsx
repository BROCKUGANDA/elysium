'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import type { TournamentDetail, TransactionPlan } from '@/lib/types';
import { formatBaseUnits, formatDateTime, formatDuration, statusLabel } from '@/lib/format';
import { Badge, EmptyState, ErrorBanner, Panel, SectionHeader, Skeleton, StatusBadge } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';

interface BracketShape {
  rounds?: Array<{ round: number; stage: string; name: string; matchIds: string[] }>;
  matches?: Record<string, { id: string; stage: string; round: number; participantA: string | null; participantB: string | null; winnerId: string | null; status: string }>;
  participants?: Array<{ participantId: string; userId: string; rating: number }>;
}

export function TournamentDetailClient({ id }: { id: string }) {
  const { sessionUser, sendPlan, notify } = useWallet();
  const [t, setT] = useState<TournamentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [placements, setPlacements] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      setT(await api<TournamentDetail>(`/api/v1/tournaments/${id}`));
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const action = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      notify(success, 'success');
      await load();
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const register = async () => {
    setBusy('register');
    setError(null);
    try {
      const result = await api<{ registered: boolean; pending?: boolean; plan?: TransactionPlan }>(`/api/v1/tournaments/${id}/register`, { method: 'POST' });
      if (result.plan) {
        const hash = await sendPlan(result.plan);
        await api(`/api/v1/tournaments/${id}/register/confirm`, { method: 'POST', body: JSON.stringify({ txHash: hash }) });
      }
      notify('Registered for the tournament', 'success');
      await load();
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const finalizeTournament = async () => {
    setBusy('finalize');
    setError(null);
    try {
      const payload = Object.entries(placements)
        .filter(([, participantId]) => participantId.length > 0)
        .map(([place, participantId]) => ({ place: Number(place), participantId }));
      await api(`/api/v1/tournaments/${id}/finalize`, { method: 'POST', body: JSON.stringify({ placements: payload }) });
      notify('Prize pool paid to the placements', 'success');
      await load();
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const cancelTournament = async () => {
    if (!window.confirm('Cancel this tournament and refund every registered entrant?')) return;
    setBusy('cancel');
    setError(null);
    try {
      await api(`/api/v1/tournaments/${id}/cancel`, { method: 'POST' });
      notify('Tournament cancelled and entries refunded', 'success');
      await load();
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <div className="space-y-4"><Skeleton className="h-12 w-72" /><Skeleton className="h-48 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (error && !t) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!t) return <EmptyState icon="tournament" title="Tournament not found" body="The championship may have been removed." />;

  const bracket = (t.bracket ?? null) as BracketShape | null;
  const handleFor = (participantId: string | null): string => {
    if (!participantId) return 'TBD';
    const p = t.participants.find((x) => x.id === participantId) ?? bracket?.participants?.find((x) => x.participantId === participantId);
    if (p && 'handle' in p) return p.handle;
    return participantId.slice(0, 8);
  };
  const alreadyIn = Boolean(sessionUser && t.participants.some((p) => p.userId === sessionUser.id && p.status !== 'WITHDRAWN'));
  const isOrganizer = Boolean(sessionUser && t.organizerId === sessionUser.id);
  const canSettle = isOrganizer && t.status !== 'FINALIZED' && t.status !== 'CANCELLED';
  const canRegister = t.status === 'REGISTRATION' && Boolean(sessionUser) && !alreadyIn && t.participantCount < t.maxParticipants;
  const canGenerate = isOrganizer && !t.bracketHash && t.status === 'REGISTRATION' && t.participantCount >= 2;

  return (
    <PageTransition>
      <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Link href="/tournaments" className="hover:text-gold">Tournaments</Link><span>/</span><span className="text-silver">{t.title}</span>
      </div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap gap-2">
            <StatusBadge status={t.status} />
            <Badge tone="gold">{t.format.replace(/_/g, ' ')}</Badge>
            <Badge tone="silver">{t.participantCount}/{t.maxParticipants} entrants</Badge>
            <Badge tone="silver">{t.scoringMode === 'PURE_PNL' ? 'Pure PnL' : t.scoringMode === 'RISK_ADJUSTED' ? 'Risk adjusted' : 'Consistency'}</Badge>
          </div>
          <h1 className="font-display text-4xl font-semibold tracking-tight text-ink md:text-5xl">{t.title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">{t.description || 'Elysium championship'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRegister ? (
            <button type="button" className="btn btn-gold" disabled={busy === 'register'} onClick={() => void register()}>
              <Glyph name="tournament" size={16} /> {busy === 'register' ? 'Registering…' : t.entryAmountBaseUnits !== '0' ? 'Register & stake' : 'Register'}
            </button>
          ) : null}
          {canGenerate ? (
            <button type="button" className="btn btn-gold" disabled={busy === 'bracket'} onClick={() => void action('bracket', () => api(`/api/v1/tournaments/${id}/generate-bracket`, { method: 'POST' }), 'Bracket generated and locked')}>
              {busy === 'bracket' ? 'Generating…' : 'Generate & lock bracket'}
            </button>
          ) : null}
          {!sessionUser && t.status === 'REGISTRATION' ? <span className="text-xs text-muted">Connect a wallet to register.</span> : null}
          {alreadyIn ? <Badge tone="jade">You are registered</Badge> : null}
        </div>
      </div>
      {error ? <div className="mb-5"><ErrorBanner message={error} /></div> : null}

      {canSettle ? (
        <Panel className="mb-5 p-5">
          <SectionHeader eyebrow="Organizer" title="Settle the entry pool" sub="Entry stakes are escrowed on Elysium. Finalize to pay the placement schedule, or cancel to refund every registered entrant." />
          {t.placementSchedule.length > 0 && t.participants.some((p) => p.status === 'REGISTERED') ? (
            <div className="space-y-2">
              {[...t.placementSchedule].sort((a, b) => a.place - b.place).map((slot) => (
                <label key={slot.place} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-silver">Place {slot.place} · {(slot.bps / 100).toFixed(0)}% of the pool</span>
                  <select className="field !w-56" value={placements[slot.place] ?? ''} onChange={(e) => setPlacements((current) => ({ ...current, [slot.place]: e.target.value }))}>
                    <option value="">Select participant</option>
                    {t.participants.filter((p) => p.status === 'REGISTERED').map((p) => (
                      <option key={p.id} value={p.id}>@{p.handle}</option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="btn btn-gold btn-sm" disabled={busy === 'finalize'} onClick={() => void finalizeTournament()}>{busy === 'finalize' ? 'Paying…' : 'Finalize & pay placements'}</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy === 'cancel'} onClick={() => void cancelTournament()}>{busy === 'cancel' ? 'Refunding…' : 'Cancel & refund'}</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-muted">Register at least one entrant before settling.</p>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy === 'cancel'} onClick={() => void cancelTournament()}>{busy === 'cancel' ? 'Refunding…' : 'Cancel tournament'}</button>
            </div>
          )}
        </Panel>
      ) : null}

      <div className="grid gap-4 md:grid-cols-4">
        <div className="panel-flat p-4"><div className="label">Starts</div><div className="text-sm text-ink">{formatDateTime(t.startsAt)}</div></div>
        <div className="panel-flat p-4"><div className="label">Registration closes</div><div className="text-sm text-ink">{formatDateTime(t.registrationEndsAt)}</div></div>
        <div className="panel-flat p-4"><div className="label">Entry</div><div className="font-mono text-sm text-ink tabular">{formatBaseUnits(t.entryAmountBaseUnits)} tUSDC</div></div>
        <div className="panel-flat p-4"><div className="label">Match duration</div><div className="font-mono text-sm text-ink tabular">{formatDuration(t.durationSeconds)}</div></div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.45fr_0.85fr]">
        <div className="space-y-5">
          <Panel className="p-5">
            <SectionHeader eyebrow="Bracket" title={t.bracketHash ? 'Locked tournament bracket' : 'Bracket not generated yet'} sub={t.bracketHash ? `Bracket hash ${t.bracketHash.slice(0, 18)}…` : 'The organizer generates the deterministic bracket after registration closes or when the field is ready.'} />
            {bracket?.rounds && bracket.matches ? (
              <div className="flex gap-4 overflow-x-auto pb-3">
                {bracket.rounds.map((round) => (
                  <div key={`${round.stage}-${round.round}`} className="min-w-[230px] flex-1">
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-gold/90">{round.name}</div>
                    <div className="space-y-2">
                      {round.matchIds.map((matchId) => {
                        const match = bracket.matches?.[matchId];
                        if (!match) return null;
                        const aWon = match.winnerId && match.winnerId === match.participantA;
                        const bWon = match.winnerId && match.winnerId === match.participantB;
                        return (
                          <div key={matchId} className="panel-flat overflow-hidden">
                            {[match.participantA, match.participantB].map((pid, idx) => (
                              <div key={idx} className={`flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2 text-xs last:border-0 ${(idx === 0 ? aWon : bWon) ? 'bg-jade/10 text-jade' : 'text-silver'}`}>
                                <span className="truncate">{handleFor(pid)}</span>
                                {((idx === 0 && aWon) || (idx === 1 && bWon)) ? <span className="text-[9px] uppercase tracking-wider">Winner</span> : null}
                              </div>
                            ))}
                            <div className="px-3 py-1 text-[9px] uppercase tracking-[0.14em] text-muted">{statusLabel(match.status)}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="tournament" title="Waiting for the draw" body={t.participantCount < 2 ? 'At least two registered participants are needed before the organizer can publish the bracket.' : 'The bracket will appear here once generated and hashed. Seeds follow rating, registration time and user ID for deterministic tie-breaking.'} />
            )}
          </Panel>

          <Panel className="p-5">
            <SectionHeader eyebrow="Field" title="Registered competitors" />
            {t.participants.length === 0 ? (
              <p className="text-sm text-muted">No entrants yet. Be the first to register.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-shell">
                  <thead><tr><th>#</th><th>Trader</th><th>Region</th><th>Rating</th><th>Status</th></tr></thead>
                  <tbody>
                    {t.participants.map((p, i) => (
                      <tr key={p.id}>
                        <td className="font-mono text-muted tabular">{String(i + 1).padStart(2, '0')}</td>
                        <td><Link href={`/traders/${p.handle}`} className="font-semibold text-ink hover:text-gold">@{p.handle}</Link></td>
                        <td className="text-muted">{p.region ?? '—'}</td>
                        <td className="font-mono text-silver tabular">{p.rating.toFixed(0)}</td>
                        <td><Badge tone={p.status === 'REGISTERED' ? 'jade' : 'muted'}>{p.status}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel gold className="p-5">
            <div className="eyebrow mb-2">Prize schedule</div>
            <div className="space-y-2 text-sm">
              {t.placementSchedule.map((place) => (
                <div key={place.place} className="flex items-center justify-between border-b border-[var(--border)] pb-2 last:border-0">
                  <span className="text-muted">Place #{place.place}</span>
                  <span className="font-mono text-gold tabular">{(place.bps / 100).toFixed(2)}% of net pool</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">A 5% protocol fee applies to the total pool (entry commitments plus sponsor contributions) before placement payouts.</p>
          </Panel>
          <Panel className="p-5">
            <div className="eyebrow mb-2">Rules summary</div>
            <div className="space-y-2 text-xs text-muted">
              <p>Trading venue: <span className="font-mono text-silver">HyperCore perps</span></p>
              <p>Markets: <span className="font-mono text-silver">{t.allowedAssets.join(', ')}</span></p>
              <p>Leverage cap: <span className="font-mono text-silver">{t.leverageCap}x</span></p>
              <p>Bracket hash: <span className="font-mono text-silver">{t.bracketHash ? t.bracketHash.slice(0, 20) + '…' : 'Pending'}</span></p>
            </div>
            <Link href="/help#tournaments" className="btn btn-ghost btn-sm mt-4">Tournament format guide</Link>
          </Panel>
        </div>
      </div>
    </PageTransition>
  );
}
