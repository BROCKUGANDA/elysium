'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { keccak256, toBytes, type Abi, type Address, type Hex } from 'viem';
import { abiFor } from '@elysium/chain';
import { api, apiErrorMessage, APP_ENV, WS_BASE } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import type { TransactionPlan } from '@elysium/shared';
import type { PublicCompetitionSummary, RewardItem, SettlementView, SnapshotsResponse } from '@/lib/types';
import { formatBaseUnits, formatDateTime, formatPct, pnlToneClass, relativeTime, shortAddress, statusLabel } from '@/lib/format';
import { Badge, EmptyState, ErrorBanner, Panel, SectionHeader, Skeleton, StatusBadge } from './ui';
import { Glyph, type GlyphName } from './glyphs/Glyph';
import { PageTransition } from './motion';
import { PerformanceChart, type ChartSeries } from './PerformanceChart';
import { EvidenceVerifier } from './EvidenceVerifier';

type CompetitionDetail = PublicCompetitionSummary & { ruleset: Record<string, unknown>; joinable: boolean };
type TabKey = 'overview' | 'rules' | 'evidence' | 'settlement' | 'spectate';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'rules', label: 'Rules' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'settlement', label: 'Settlement' },
  { key: 'spectate', label: 'Spectate' },
];

const SERIES_COLORS = ['#D7AD61', '#45C69A', '#B7C1CB', '#E56E65'];
const REACTIONS: Array<{ emoji: string; glyph: GlyphName; label: string }> = [
  { emoji: '🔥', glyph: 'flame', label: 'Hot' },
  { emoji: '⚔️', glyph: 'duel', label: 'Duel' },
  { emoji: '👑', glyph: 'champion', label: 'Champion' },
  { emoji: '📉', glyph: 'trendDown', label: 'Down' },
  { emoji: '📈', glyph: 'trendUp', label: 'Up' },
];

interface MessageItem {
  id: string;
  handle: string;
  body: string;
  createdAt: string;
}

export function CompetitionView({ id, spectator = false, initialTab }: { id: string; spectator?: boolean; initialTab?: TabKey }) {
  const wallet = useWallet();
  const { sessionUser, systemConfig, loadConfig, sendPlan, writeContract, notify } = wallet;
  const [comp, setComp] = useState<CompetitionDetail | null>(null);
  const [settlement, setSettlement] = useState<SettlementView | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotsResponse | null>(null);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [reactions, setReactions] = useState<Array<{ emoji: string; count: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>(initialTab ?? (spectator ? 'spectate' : 'overview'));
  const [disputeReason, setDisputeReason] = useState('');
  const [messageBody, setMessageBody] = useState('');

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const load = useCallback(async () => {
    try {
      const detail = await api<CompetitionDetail>(`/api/v1/competitions/${id}`);
      setComp(detail);
      setError(null);
      const [settlementRes, snapshotsRes, messagesRes, reactionsRes] = await Promise.all([
        api<SettlementView | null>(`/api/v1/competitions/${id}/settlement`).catch(() => null),
        api<SnapshotsResponse>(`/api/v1/competitions/${id}/snapshots`).catch(() => null),
        api<MessageItem[]>(`/api/v1/competitions/${id}/messages`).catch(() => []),
        api<Array<{ emoji: string; count: number }>>(`/api/v1/competitions/${id}/reactions`).catch(() => []),
      ]);
      setSettlement(settlementRes);
      setSnapshots(snapshotsRes);
      setMessages(messagesRes);
      setReactions(reactionsRes);
      if (sessionUser) {
        const rewardList = await api<RewardItem[]>('/api/v1/rewards').catch(() => []);
        setRewards(rewardList.filter((r) => r.competitionId === id));
      } else {
        setRewards([]);
      }
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [id, sessionUser]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    if (!comp) return;
    if (['FINALIZED', 'CANCELLED', 'INVALIDATED'].includes(comp.status)) return;
    const timer = window.setInterval(() => {
      void load();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [comp, load]);

  useEffect(() => {
    const socket = io(`${WS_BASE}/live`, { transports: ['websocket', 'polling'], reconnectionAttempts: 3 });
    socket.on('connect', () => socket.emit('subscribe', { room: `competition:${id}` }));
    socket.on('competition.updated', () => void load());
    socket.on('platform.event', () => void load());
    return () => {
      socket.disconnect();
    };
  }, [id, load]);

  const participantSeries = useMemo<ChartSeries[]>(() => {
    if (!comp || !snapshots) return [];
    const result: ChartSeries[] = [];
    comp.participants.forEach((p, index) => {
      const snaps = snapshots.series.find((s) => s.participantId === p.participantId)?.snapshots ?? [];
      if (snaps.length === 0) return;
      const startEquity = Number(snaps[0]?.equityUsd ?? 0);
      if (!Number.isFinite(startEquity) || startEquity <= 0) return;
      const points = snaps.map((s) => ({
        time: Math.floor(Date.parse(s.capturedAt) / 1000),
        value: ((Number(s.equityUsd) - startEquity) / startEquity) * 100,
      }));
      result.push({ name: p.handle, color: SERIES_COLORS[index % SERIES_COLORS.length], points });
    });
    return result;
  }, [comp, snapshots]);

  const myParticipant = comp?.participants.find((p) => p.userId === sessionUser?.id) ?? null;
  const isOrganizer = Boolean(comp && sessionUser && comp.organizerId === sessionUser.id);
  const isParticipant = Boolean(myParticipant);
  const canPublish = Boolean(comp && comp.status === 'DRAFT' && isOrganizer);
  const canJoin = Boolean(comp && comp.status === 'REGISTRATION' && sessionUser && !isOrganizer && !myParticipant && comp.participants.length < comp.maxParticipants);
  const pendingMe = Boolean(myParticipant && myParticipant.status === 'REGISTERED' && comp?.status === 'REGISTRATION' && !isOrganizer);
  const myRewards = rewards.filter((r) => r.claimable);
  const canDispute = Boolean(comp && comp.status === 'DISPUTE_WINDOW' && isParticipant && settlement?.evidenceHash && (!settlement.disputeEndsAt || Date.parse(settlement.disputeEndsAt) > Date.now()));

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setActionBusy(key);
    setActionError(null);
    try {
      await fn();
    } catch (e: unknown) {
      setActionError(apiErrorMessage(e));
    } finally {
      setActionBusy(null);
    }
  };

  const publishDuel = () =>
    runAction('publish', async () => {
      const res = await api<{ plan: TransactionPlan }>(`/api/v1/competitions/${id}/publish`, { method: 'POST' });
      const hash = await sendPlan(res.plan);
      notify(`Publish transaction confirmed: ${shortAddress(hash)}`, 'success');
      await load();
    });

  const joinDuel = () =>
    runAction('join', async () => {
      const res = await api<{ plan: TransactionPlan }>(`/api/v1/competitions/${id}/join-plan`, { method: 'POST' });
      const hash = await sendPlan(res.plan);
      notify(`Joined the arena: ${shortAddress(hash)}`, 'success');
      await load();
    });

  const openDispute = () =>
    runAction('dispute', async () => {
      if (!disputeReason.trim()) throw new Error('Describe the rule or evidence issue first');
      const terms = await api<{ token: string; bondBaseUnits: string; disputeContract: string; evidenceHash: string; onchainId: string | null }>(`/api/v1/competitions/${id}/dispute-terms`);
      if (!terms.onchainId || !terms.disputeContract) throw new Error('Dispute is not available for this competition');
      await writeContract(abiFor('TestnetStakeToken') as Abi, terms.token as Address, 'approve', [terms.disputeContract as Address, BigInt(terms.bondBaseUnits)]);
      const reasonHash = keccak256(toBytes(disputeReason.trim()));
      await writeContract(abiFor('DisputeResolution') as Abi, terms.disputeContract as Address, 'openDispute', [BigInt(terms.onchainId), reasonHash as Hex, terms.evidenceHash as Hex]);
      notify('Dispute opened on-chain. Finalization is paused pending resolution.', 'success');
      setDisputeReason('');
      await load();
    });

  const claimReward = (reward: RewardItem) =>
    runAction(`claim:${reward.id}`, async () => {
      if (!reward.claimContract || !reward.onchainId) throw new Error('Reward is not claimable on-chain');
      const hash = await writeContract(abiFor('PrizeDistribution') as Abi, reward.claimContract as Address, reward.claimFunction, [BigInt(reward.onchainId)]);
      notify(`${reward.kind === 'REFUND' ? 'Refund' : 'Prize'} claimed: ${shortAddress(hash)}`, 'success');
      await load();
    });

  const sendMessage = () =>
    runAction('message', async () => {
      if (!messageBody.trim()) return;
      await api(`/api/v1/competitions/${id}/messages`, { method: 'POST', body: JSON.stringify({ body: messageBody.trim() }) });
      setMessageBody('');
      await load();
    });

  const react = (emoji: string) =>
    runAction(`react:${emoji}`, async () => {
      const counts = await api<Array<{ emoji: string; count: number }>>(`/api/v1/competitions/${id}/reactions`, { method: 'POST', body: JSON.stringify({ emoji }) });
      setReactions(counts);
    });

  if (loading && !comp) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
        <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-44 w-full" /><Skeleton className="h-44 w-full" /></div>
      </div>
    );
  }
  if (error && !comp) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!comp) return <EmptyState title="Competition not found" body="This arena match may have been removed or the link is invalid." icon="duel" />;

  const feeBps = comp.protocolFeeBps;
  const prizePool = comp.poolBaseUnits;
  const deadlineTarget = comp.status === 'DISPUTE_WINDOW' ? settlement?.disputeEndsAt ?? comp.disputeEndsAt : null;

  return (
    <PageTransition>
      <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Link href={spectator ? '/spectate' : '/arena'} className="hover:text-gold">{spectator ? 'Spectate' : 'Arena'}</Link>
        <span>/</span>
        <span className="text-silver">{comp.title}</span>
      </div>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={comp.status} />
            {comp.isDemo ? <Badge tone="muted">Demo data</Badge> : null}
            <Badge tone="gold">{comp.scoringMode === 'PURE_PNL' ? 'Pure PnL' : comp.scoringMode === 'RISK_ADJUSTED' ? 'Risk-adjusted' : 'Consistency'}</Badge>
            <Badge tone="silver">{comp.visibility === 'PUBLIC' ? 'Public' : 'Private'}</Badge>
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink md:text-5xl">{comp.title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">{comp.description || 'Verified trading duel. Winner is determined by deterministic scoring over the locked evidence package.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={spectator ? `/arena/${comp.id}` : `/spectate/${comp.id}`} className="btn btn-ghost btn-sm">
            <Glyph name="spectator" size={15} />
            {spectator ? 'Open arena view' : 'Spectator room'}
          </Link>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (navigator.clipboard) void navigator.clipboard.writeText(window.location.href).then(() => notify('Link copied', 'success'));
            }}
          >
            Share
          </button>
        </div>
      </div>

      {comp.settleBlockers.length > 0 ? (
        <div className="mb-5 rounded-xl border border-vermilion/35 bg-vermilion/5 px-4 py-3 text-sm text-vermilion">
          Settlement is paused by integrity checks: <span className="font-mono">{comp.settleBlockers.join(', ')}</span>. The result will not be proposed until blockers are resolved.
        </div>
      ) : null}
      {actionError ? <div className="mb-5"><ErrorBanner message={actionError} /></div> : null}

      <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="grid gap-4 sm:grid-cols-2">
          {comp.participants.length === 0 ? (
            <div className="panel-flat flex items-center gap-3 p-4 text-sm text-muted sm:col-span-2">
              <Glyph name="duel" size={18} className="text-gold" /> No competitors yet.
            </div>
          ) : (
            comp.participants.map((p, idx) => (
              <div key={p.participantId} className={`panel relative overflow-hidden p-5 ${idx === 0 ? 'panel-gold' : ''}`}>
                <div className="absolute right-0 top-0 h-24 w-24 rounded-bl-full bg-gold/5" aria-hidden="true" />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="eyebrow mb-1">{isOrganizer && p.userId === sessionUser?.id ? 'Challenger' : `Trader ${idx + 1}`}</div>
                    <div className="truncate font-display text-xl font-semibold text-ink">{p.handle}</div>
                    <div className="mt-1 font-mono text-[10px] text-muted">{shortAddress(p.walletAddress, 8, 6)}</div>
                  </div>
                  <StatusBadge status={p.status === 'ACTIVE' ? 'ACTIVE' : p.status === 'FINISHED' ? 'FINALIZED' : p.status} />
                </div>
                <div className="mt-5 flex items-end justify-between gap-3">
                  <div>
                    <div className="label">{p.rank ? `Rank #${p.rank}` : 'Net return'}</div>
                    <div className={`font-mono text-3xl font-semibold tabular ${pnlToneClass(p.netReturnPct)}`}>{formatPct(p.netReturnPct)}</div>
                  </div>
                  {p.sourceTimestamp ? <div className="text-right text-[10px] text-muted">data {relativeTime(p.sourceTimestamp)}<br />{p.sourceStatus ?? ''}</div> : null}
                </div>
                {p.positions && p.positions.length > 0 ? (
                  <div className="mt-4 space-y-1.5 border-t border-[var(--border)] pt-3">
                    {p.positions.slice(0, 3).map((pos) => (
                      <div key={pos.asset} className="flex items-center justify-between text-xs">
                        <span className="text-silver">{pos.asset} <span className="text-muted">{pos.size}</span></span>
                        <span className="font-mono text-muted">{formatPct(pos.unrealizedPnlUsd === '0' ? 0 : undefined, 2, false)} {pos.leverage ? `· ${pos.leverage}x` : ''}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="eyebrow mb-1">Arena terms</div>
              <div className="font-display text-xl text-ink">{formatBaseUnits(comp.entryAmountBaseUnits)} {comp.entryTokenSymbol} entry</div>
            </div>
            <div className="text-right">
              <div className="label !mb-0">Verified pool</div>
              <div className="font-mono text-xl font-semibold text-gold tabular">{formatBaseUnits(prizePool)} {comp.entryTokenSymbol}</div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
            <Info label="Protocol fee" value={`${(feeBps / 100).toFixed(2)}%`} />
            <Info label="Markets" value={comp.allowedAssets.join(' · ')} />
            <Info label="Starts" value={formatDateTime(comp.startsAt)} />
            <Info label="Ends" value={formatDateTime(comp.endedAt)} />
            <Info label="Venue data" value={comp.sources.venueDataSource.replace(/_/g, ' ')} />
            <Info label="Evidence source" value={comp.sources.evidenceNetwork} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {canPublish ? (
              <button type="button" className="btn btn-gold" disabled={actionBusy === 'publish'} onClick={() => void publishDuel()}>
                {actionBusy === 'publish' ? 'Publishing…' : 'Publish duel on-chain'}
              </button>
            ) : null}
            {canJoin ? (
              <button type="button" className="btn btn-gold" disabled={actionBusy === 'join'} onClick={() => void joinDuel()}>
                <Glyph name="duel" size={16} />
                {actionBusy === 'join' ? 'Joining…' : `Accept duel · ${formatBaseUnits(comp.entryAmountBaseUnits)} ${comp.entryTokenSymbol}`}
              </button>
            ) : null}
            {comp.status === 'REGISTRATION' && !sessionUser ? (
              <span className="text-xs text-muted">Connect a wallet to accept this duel.</span>
            ) : null}
            {pendingMe ? <span className="chip chip-gold">Join transaction submitted — waiting for confirmation</span> : null}
            {comp.status === 'READY' ? <span className="chip chip-gold">Both traders locked. Duel activates at start time.</span> : null}
            {comp.status === 'ACTIVE' ? <span className="chip chip-jade">Duel live · evidence capture running</span> : null}
            {comp.status === 'SETTLING' ? <span className="chip chip-gold">Settlement in progress · awaiting evidence & attestation</span> : null}
            {comp.status === 'DISPUTE_WINDOW' ? <span className="chip chip-gold">Dispute window open {deadlineTarget ? `until ${formatDateTime(deadlineTarget)}` : ''}</span> : null}
          </div>
          {myRewards.length > 0 ? (
            <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-4">
              {myRewards.map((reward) => (
                <button key={reward.id} type="button" className="btn btn-gold w-full" disabled={actionBusy === `claim:${reward.id}`} onClick={() => void claimReward(reward)}>
                  <Glyph name="rewards" size={16} />
                  {actionBusy === `claim:${reward.id}` ? 'Claiming…' : `Claim ${formatBaseUnits(reward.amountBaseUnits)} ${reward.tokenSymbol}`}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-8 flex flex-wrap gap-1 border-b border-[var(--border)]" role="tablist" aria-label="Competition views">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`relative px-4 py-3 text-sm font-semibold transition ${tab === item.key ? 'text-gold' : 'text-muted hover:text-ink'}`}
          >
            {item.label}
            {tab === item.key ? <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-gold" /> : null}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === 'overview' ? (
          <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            <Panel className="p-5">
              <SectionHeader eyebrow="Provisional performance" title="Equity return curve" sub="Live curve from captured account snapshots. Only the finalized evidence package determines the official result." />
              <PerformanceChart series={participantSeries} />
              {snapshots && snapshots.series.length > 0 ? (
                <details className="mt-4 text-xs text-muted">
                  <summary className="cursor-pointer text-gold">Accessible snapshot table</summary>
                  <div className="mt-2 max-h-64 overflow-auto">
                    <table className="table-shell">
                      <thead><tr><th>Participant</th><th>Kind</th><th>Captured</th><th>Equity USD</th><th>Source</th></tr></thead>
                      <tbody>
                        {snapshots.series.flatMap((s) =>
                          s.snapshots.map((snap, i) => (
                            <tr key={`${s.participantId}-${i}`}>
                              <td>{comp.participants.find((p) => p.participantId === s.participantId)?.handle ?? s.participantId.slice(0, 6)}</td>
                              <td className="font-mono">{snap.kind}</td>
                              <td>{formatDateTime(snap.capturedAt)}</td>
                              <td className="font-mono tabular">{Number(snap.equityUsd).toFixed(2)}</td>
                              <td className="font-mono">{snap.source}</td>
                            </tr>
                          )),
                        )}
                      </tbody>
                    </table>
                  </div>
                </details>
              ) : null}
            </Panel>
            <div className="space-y-4">
              <Panel className="p-5">
                <div className="eyebrow mb-2">Proof of Performance</div>
                <p className="text-sm leading-relaxed text-muted">
                  Every competition produces a canonical evidence package containing the locked ruleset, starting/final snapshots, normalized trading events, market data references, deterministic scores, integrity checks and settlement payouts.
                </p>
                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between"><span className="text-muted">Ruleset hash</span><span className="font-mono text-silver">{shortAddress(comp.rulesetHash, 12, 8)}</span></div>
                  <div className="flex items-center justify-between"><span className="text-muted">Evidence hash</span><span className="font-mono text-silver">{comp.evidenceHash ? shortAddress(comp.evidenceHash, 12, 8) : 'Pending settlement'}</span></div>
                  <div className="flex items-center justify-between"><span className="text-muted">On-chain ID</span><span className="font-mono text-silver">{comp.onchainId ? `#${comp.onchainId}` : 'Awaiting publish'}</span></div>
                  <div className="flex items-center justify-between"><span className="text-muted">Settlement</span><StatusBadge status={comp.settlementStatus ?? 'PENDING'} /></div>
                </div>
              </Panel>
              <Panel className="p-5">
                <div className="eyebrow mb-2">Data provenance</div>
                <div className="space-y-2 text-xs text-muted">
                  <p>Reference liquidity and prices: <span className="font-mono text-silver">{comp.sources.referenceNetwork}</span></p>
                  <p>Venue data source: <span className="font-mono text-silver">{comp.sources.venueDataSource}</span></p>
                  <p>Account evidence network: <span className="font-mono text-silver">{comp.sources.evidenceNetwork}</span></p>
                  {comp.isDemo ? <p className="text-gold">Demo fixture data — never counted as official live performance.</p> : null}
                </div>
                <Link href="/evidence" className="btn btn-ghost btn-sm mt-4">Browse evidence archive</Link>
              </Panel>
            </div>
          </div>
        ) : null}

        {tab === 'rules' ? (
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Panel className="p-5">
              <SectionHeader eyebrow="Immutable ruleset" title="Competition rules v1" sub="Ruleset is frozen at publish. No organizer or operator can edit these parameters after the match is locked." />
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <Rule label="Starting state" value="HyperCore perp account equity, PERP_ONLY" />
                <Rule label="Allowed markets" value={comp.allowedAssets.join(', ')} />
                <Rule label="Scoring mode" value={comp.scoringMode} />
                <Rule label="Protocol fee" value={`${(feeBps / 100).toFixed(2)}% of pool`} />
                <Rule label="Leverage cap" value={`${String(comp.ruleset.leverageCap ?? '—')}x`} />
                <Rule label="Max drawdown limit" value={comp.ruleset.maxDrawdownPct ? `${String(comp.ruleset.maxDrawdownPct)}%` : 'Disabled'} />
                <Rule label="External capital policy" value={String(comp.ruleset.externalCapitalPolicy ?? 'DISQUALIFY')} />
                <Rule label="Open positions" value={String(comp.ruleset.openPositionTreatment ?? 'MARK_TO_MARKET_AT_FINAL')} />
                <Rule label="Dispute window" value={`${String(comp.ruleset.disputeWindowSeconds ?? 600)} seconds`} />
                <Rule label="Reference network" value={String(comp.ruleset.marketNetwork ?? 'hyperliquid-mainnet')} />
              </div>
            </Panel>
            <Panel className="p-5">
              <div className="eyebrow mb-2">Canonical ruleset JSON</div>
              <div className="mb-3 break-all font-mono text-[10px] text-muted">sha256: {comp.rulesetHash}</div>
              <pre className="max-h-[460px] overflow-auto rounded-lg bg-obsidian/70 p-3 font-mono text-[11px] leading-relaxed text-silver">{JSON.stringify(comp.ruleset, null, 2)}</pre>
            </Panel>
          </div>
        ) : null}

        {tab === 'evidence' ? (
          comp.evidenceHash ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="eyebrow mb-1">On-chain anchored record</div>
                  <h2 className="font-display text-2xl text-ink">Evidence package</h2>
                </div>
                <Link href={`/evidence/${comp.evidenceHash}`} className="btn btn-ghost btn-sm">Open full archive page</Link>
              </div>
              <EvidenceVerifier hash={comp.evidenceHash} />
            </div>
          ) : (
            <EmptyState icon="evidence" title="Evidence package not committed yet" body="The evidence package is built and anchored when the competition reaches settlement. Live matches continuously capture snapshots and trading events." />
          )
        ) : null}

        {tab === 'settlement' ? (
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Panel className="p-5">
              <SectionHeader eyebrow="Settlement ledger" title="Optimistic settlement" sub="A threshold attestor proposes the result and evidence commitment. After the dispute window, anyone can finalize and allocations become claimable." />
              {settlement ? (
                <div className="space-y-3 text-sm">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Info label="Status" value={statusLabel(settlement.status)} />
                    <Info label="Total pool" value={settlement.totalPoolBaseUnits ? `${formatBaseUnits(settlement.totalPoolBaseUnits)} ${comp.entryTokenSymbol}` : '—'} />
                    <Info label="Protocol fee" value={settlement.protocolFeeBaseUnits ? `${formatBaseUnits(settlement.protocolFeeBaseUnits)} ${comp.entryTokenSymbol}` : '—'} />
                    <Info label="Dispute deadline" value={formatDateTime(settlement.disputeEndsAt)} />
                    <Info label="Proposed" value={formatDateTime(settlement.proposedAt)} />
                    <Info label="Finalized" value={formatDateTime(settlement.finalizedAt)} />
                  </div>
                  {settlement.proposeTxHash ? <TxLine label="Propose transaction" hash={settlement.proposeTxHash} /> : null}
                  {settlement.finalizeTxHash ? <TxLine label="Finalize transaction" hash={settlement.finalizeTxHash} /> : null}
                  {settlement.lastError ? <div className="rounded-lg border border-vermilion/35 bg-vermilion/5 px-3 py-2 text-xs text-vermilion">{settlement.lastError}</div> : null}
                  {Array.isArray((settlement.payoutSchedule as { lines?: unknown }).lines) ? (
                    <div>
                      <div className="label mt-3">Payout allocation</div>
                      <div className="space-y-1.5">
                        {((settlement.payoutSchedule as { lines: Array<{ userId: string; amountBaseUnits: string; walletAddress?: string | null }> }).lines).map((line) => (
                          <div key={line.userId} className="flex items-center justify-between rounded-lg bg-obsidian/35 px-3 py-2 text-xs">
                            <span className="font-mono text-silver">{shortAddress(line.walletAddress ?? line.userId, 10, 6)}</span>
                            <span className="font-mono text-gold tabular">{formatBaseUnits(line.amountBaseUnits)} {comp.entryTokenSymbol}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-muted">No settlement record exists yet. It is created when the duel ends and evidence is validated.</p>
              )}
            </Panel>
            <div className="space-y-4">
              <Panel className="p-5">
                <div className="eyebrow mb-2">Claims</div>
                {myRewards.length === 0 ? (
                  <p className="text-sm text-muted">No claimable rewards for your account in this competition.</p>
                ) : (
                  <div className="space-y-2">
                    {myRewards.map((reward) => (
                      <button key={reward.id} type="button" className="btn btn-gold w-full" disabled={actionBusy === `claim:${reward.id}`} onClick={() => void claimReward(reward)}>
                        {actionBusy === `claim:${reward.id}` ? 'Claiming…' : `Claim ${formatBaseUnits(reward.amountBaseUnits)} ${reward.tokenSymbol}`}
                      </button>
                    ))}
                  </div>
                )}
              </Panel>
              {canDispute ? (
                <Panel className="p-5">
                  <div className="eyebrow mb-2">Open a dispute</div>
                  <p className="text-xs text-muted">Participants can challenge a proposed result during the dispute window by posting a refundable bond (1% of pool). Finalization pauses until a resolver rules.</p>
                  <textarea
                    className="field mt-3 min-h-[90px]"
                    placeholder="Explain the rule breach, missing evidence or scoring error…"
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    maxLength={500}
                  />
                  <button type="button" className="btn btn-danger mt-3 w-full" disabled={actionBusy === 'dispute'} onClick={() => void openDispute()}>
                    {actionBusy === 'dispute' ? 'Opening dispute…' : 'Post bond & open dispute'}
                  </button>
                </Panel>
              ) : null}
            </div>
          </div>
        ) : null}

        {tab === 'spectate' ? (
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Panel className="p-5">
              <SectionHeader eyebrow="Spectator dome" title="Arena room" sub="Public commentary only. Private positions and trades stay hidden unless a trader opts in." />
              <div className="flex flex-wrap gap-2">
                {REACTIONS.map(({ emoji, glyph, label }) => {
                  const count = reactions.find((r) => r.emoji === emoji)?.count ?? 0;
                  return (
                    <button key={emoji} type="button" aria-label={`React: ${label}`} title={label} className="chip chip-gold !normal-case hover:border-gold" onClick={() => (sessionUser ? void react(emoji) : notify('Connect a wallet to react', 'info'))} disabled={actionBusy === `react:${emoji}`}>
                      <Glyph name={glyph} size={13} /> <span className="font-mono">{count}</span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-4 max-h-[360px] space-y-2 overflow-y-auto pr-1">
                {messages.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border)] px-3 py-6 text-center text-xs text-muted">No commentary yet. Watch the curve and drop the first note.</p>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className="rounded-lg bg-obsidian/35 px-3 py-2 text-sm">
                      <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] text-muted">
                        <span className="font-semibold text-gold/90">@{m.handle}</span>
                        <span>{relativeTime(m.createdAt)}</span>
                      </div>
                      <p className="break-words text-silver">{m.body}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="mt-4 flex gap-2">
                <input
                  className="field"
                  placeholder={sessionUser ? 'Add a note (max 280 chars, 1 per 2s)…' : 'Connect a wallet to join the room'}
                  value={messageBody}
                  maxLength={280}
                  disabled={!sessionUser || !systemConfig?.features.ENABLE_SPECTATOR_CHAT}
                  onChange={(e) => setMessageBody(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && sessionUser) void sendMessage();
                  }}
                />
                <button type="button" className="btn btn-gold" disabled={!sessionUser || actionBusy === 'message' || !messageBody.trim()} onClick={() => void sendMessage()}>
                  Send
                </button>
              </div>
            </Panel>
            <Panel className="p-5">
              <div className="eyebrow mb-2">Privacy & evidence</div>
              <ul className="space-y-2 text-xs leading-relaxed text-muted">
                <li>• Spectators see official performance percentages and public profile data only.</li>
                <li>• Open positions are shown only after the participant explicitly opts in from Settings.</li>
                <li>• No API credentials, account secrets or hidden account identifiers are ever broadcast.</li>
                <li>• Evidence hashes and settlement transactions are public and independently verifiable.</li>
              </ul>
              {APP_ENV !== 'local' ? <p className="mt-4 text-[11px] text-gold/80">Testnet demonstration — no real-money prizes.</p> : null}
            </Panel>
          </div>
        ) : null}
      </div>
    </PageTransition>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="panel-flat px-3 py-2.5">
      <div className="label !mb-0.5">{label}</div>
      <div className="break-words font-mono text-xs text-silver tabular">{value}</div>
    </div>
  );
}

function Rule({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-obsidian/30 px-3 py-2.5">
      <div className="label !mb-0.5">{label}</div>
      <div className="text-sm text-ink">{value}</div>
    </div>
  );
}

function TxLine({ label, hash }: { label: string; hash: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-obsidian/35 px-3 py-2 text-xs">
      <span className="text-muted">{label}</span>
      <span className="break-all font-mono text-silver">{hash}</span>
    </div>
  );
}
