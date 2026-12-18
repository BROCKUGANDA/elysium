'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import type { MarketEligibilityEvaluation, TransactionPlan } from '@elysium/shared';
import { formatBaseUnits, formatDuration, statusLabel } from '@/lib/format';
import { Badge, ErrorBanner, Field, PageHeader, Panel, SectionHeader } from '@/components/ui';
import { AssetPicker } from '@/components/AssetPicker';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';

const DURATIONS = [
  { seconds: 300, label: '5m', name: 'Speed duel' },
  { seconds: 600, label: '10m', name: 'Lightning duel' },
  { seconds: 900, label: '15m', name: 'Standard duel' },
  { seconds: 1800, label: '30m', name: 'Tactical duel' },
  { seconds: 3600, label: '1h', name: 'Endurance duel' },
  { seconds: 14400, label: '4h', name: 'Marathon duel' },
];
const STAKES = [
  { baseUnits: '10000000', label: '10 tUSDC' },
  { baseUnits: '50000000', label: '50 tUSDC' },
  { baseUnits: '100000000', label: '100 tUSDC' },
];
const SCORING_MODES = [
  { key: 'PURE_PNL', label: 'Pure PnL', desc: 'Highest verified net percentage return wins.' },
  { key: 'RISK_ADJUSTED', label: 'Risk-adjusted', desc: 'Net return divided by max(1, max drawdown %) — rewards cleaner returns.' },
  { key: 'CONSISTENCY', label: 'Consistency', desc: 'Highest share of positive 1-minute intervals, then net return.' },
];

function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function CreateDuelPage() {
  const router = useRouter();
  const { sessionUser, sendPlan, notify, systemConfig } = useWallet();
  const adjustedStartRef = useRef(false);
  const [title, setTitle] = useState('Opening Night Duel');
  const [description, setDescription] = useState('Verified head-to-head trading competition.');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [selectedAssets, setSelectedAssets] = useState<string[]>(['BTC']);
  const [durationSeconds, setDurationSeconds] = useState(900);
  const [startsAt, setStartsAt] = useState(() => toLocalInput(Date.now() + 30 * 60_000));
  const [entry, setEntry] = useState('100000000');
  const [scoringMode, setScoringMode] = useState('PURE_PNL');
  const [leverageCap, setLeverageCap] = useState(5);
  const [maxDrawdownPct, setMaxDrawdownPct] = useState('20');
  const [externalCapitalPolicy, setExternalCapitalPolicy] = useState<'DISQUALIFY' | 'NEUTRALIZE'>('DISQUALIFY');
  const [eligibility, setEligibility] = useState<Record<string, MarketEligibilityEvaluation | 'loading' | 'error'>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (adjustedStartRef.current || !systemConfig?.chainNow) return;
    adjustedStartRef.current = true;
    const chainMs = Date.parse(systemConfig.chainNow);
    if (chainMs > Date.now()) setStartsAt(toLocalInput(chainMs + 30 * 60_000));
  }, [systemConfig]);

  useEffect(() => {
    let cancelled = false;
    for (const asset of selectedAssets) {
      setEligibility((prev) => ({ ...prev, [asset]: 'loading' }));
      void api<MarketEligibilityEvaluation>(`/api/v1/markets/eligibility?asset=${asset}&durationSeconds=${durationSeconds}&stakeBaseUnits=${entry}`)
        .then((res) => {
          if (!cancelled) setEligibility((prev) => ({ ...prev, [asset]: res }));
        })
        .catch(() => {
          if (!cancelled) setEligibility((prev) => ({ ...prev, [asset]: 'error' }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedAssets, durationSeconds, entry]);

  const refreshEligibility = (asset: string) => {
    setEligibility((prev) => {
      const next = { ...prev };
      delete next[asset];
      return next;
    });
  };

  const toggleAsset = (asset: string) => {
    const current = eligibility[asset];
    if (selectedAssets.includes(asset)) {
      if (selectedAssets.length === 1) return;
      setSelectedAssets(selectedAssets.filter((a) => a !== asset));
      return;
    }
    if (current && current !== 'loading' && current !== 'error' && current.decision === 'EXCLUDED') {
      notify(`${asset} is excluded by the market eligibility gate: ${current.reasons.join(', ')}`, 'error');
      return;
    }
    setSelectedAssets([...selectedAssets, asset]);
    refreshEligibility(asset);
  };

  const entryBig = useMemo(() => BigInt(entry), [entry]);
  const durationLabel = DURATIONS.find((d) => d.seconds === durationSeconds)?.label ?? `${durationSeconds}s`;

  const submit = async () => {
    if (!sessionUser) {
      notify('Connect a wallet before creating a duel', 'error');
      return;
    }
    setError(null);
    setBusy(true);
    let createdId: string | null = null;
    try {
      const draft = await api<{ competition: { id: string }; evaluations: MarketEligibilityEvaluation[] }>('/api/v1/competitions/drafts', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          visibility,
          allowedAssets: selectedAssets,
          durationSeconds,
          registrationWindowSeconds: 300,
          startsAt: new Date(startsAt).toISOString(),
          entryAmountBaseUnits: entry,
          scoringMode,
          leverageCap,
          maxDrawdownPct: maxDrawdownPct.trim() === '' ? null : maxDrawdownPct.trim(),
          maxPositionNotionalPct: '100',
          externalCapitalPolicy,
          disputeWindowSeconds: 600,
          protocolFeeBps: 500,
        }),
      });
      createdId = draft.competition.id;
      const pub = await api<{ plan: TransactionPlan }>(`/api/v1/competitions/${createdId}/publish`, { method: 'POST' });
      const hash = await sendPlan(pub.plan);
      notify(`Duel published on-chain: ${hash.slice(0, 10)}…`, 'success');
      router.push(`/arena/${createdId}`);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
      if (createdId) router.push(`/arena/${createdId}`);
    } finally {
      setBusy(false);
    }
  };

  const selectedDuration = DURATIONS.find((d) => d.seconds === durationSeconds) ?? DURATIONS[2];
  const winnerPrize = (entryBig * 2n * 95n) / 100n;

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Create duel"
        title="Issue a challenge to the arena"
        sub="Choose the format, markets, risk constraints and locked ruleset. Your entry stake is escrowed on-chain when you publish; an opponent locks an equal stake when they accept."
        actions={<Link href="/arena" className="btn btn-ghost">Back to arena</Link>}
      />
      {!sessionUser ? (
        <div className="mb-5 rounded-xl border border-gold/30 bg-gold/5 px-4 py-3 text-sm text-gold">
          Connect a wallet from the top-right to publish. You can configure the duel first; publishing is disabled until signed in.
        </div>
      ) : null}
      {error ? <div className="mb-5"><ErrorBanner message={error} /></div> : null}

      <div className="grid gap-6 lg:grid-cols-[1.45fr_0.85fr]">
        <div className="space-y-5">
          <Panel className="p-6">
            <SectionHeader eyebrow="01 · Identity & timing" title="Format the contest" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Duel title">
                <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={90} placeholder="Opening Night Duel" />
              </Field>
              <Field label="Visibility">
                <select className="field" value={visibility} onChange={(e) => setVisibility(e.target.value as 'PUBLIC' | 'PRIVATE')}>
                  <option value="PUBLIC">Public — open to eligible challengers</option>
                  <option value="PRIVATE">Private — invite flow (public join disabled)</option>
                </select>
              </Field>
              <Field label="Description" hint="Shown on the arena card and match page.">
                <input className="field" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
              </Field>
              <Field label="Scheduled start" hint="Chain time schedule. Registration closes 60s before the start.">
                <input className="field" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
              </Field>
            </div>
            <div className="mt-5">
              <span className="label">Duration</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DURATIONS.map((d) => (
                  <button
                    key={d.seconds}
                    type="button"
                    onClick={() => setDurationSeconds(d.seconds)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${durationSeconds === d.seconds ? 'border-gold/70 bg-gold/10' : 'border-[var(--border)] bg-obsidian/35 hover:border-gold/30'}`}
                  >
                    <div className="font-mono text-lg font-semibold text-ink">{d.label}</div>
                    <div className="text-[11px] text-muted">{d.name}</div>
                  </button>
                ))}
              </div>
            </div>
          </Panel>

          <Panel className="p-6">
            <SectionHeader eyebrow="02 · Markets" title="Choose eligible markets" sub="Crypto markets are gated by CoinGecko quality filters, HyperCore mainnet liquidity and venue freshness; stock, index and commodity markets by HyperCore books and candles. Excluded markets cannot be selected." />
            <AssetPicker
              selected={selectedAssets}
              onToggle={toggleAsset}
              max={3}
              statusFor={(symbol) => {
                const state = eligibility[symbol];
                if (state === undefined) return 'IDLE';
                if (state === 'loading') return 'CHECKING';
                if (state === 'error') return 'ERROR';
                return state.decision;
              }}
            />
            {selectedAssets.length > 0 ? (
              <div className="mt-4 grid gap-3 md:grid-cols-3">
                {selectedAssets.map((asset) => {
                  const state = eligibility[asset];
                  return (
                    <div key={asset} className="rounded-xl border border-[var(--border)] bg-obsidian/30 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-xl text-ink">{asset}</span>
                        {state === 'loading' || state === undefined ? <Badge tone="muted">Checking…</Badge> : state === 'error' ? <Badge tone="red">Unavailable</Badge> : <Badge tone={state.decision === 'ELIGIBLE' ? 'jade' : 'red'}>{state.decision}</Badge>}
                      </div>
                      {state && state !== 'loading' && state !== 'error' ? (
                        <div className="mt-2 space-y-1 text-[11px] leading-relaxed text-muted">
                          {state.decision === 'ELIGIBLE' ? (
                            <>
                              <div>Vol {state.coingecko.annualizedVolatilityPct ? `${Number(state.coingecko.annualizedVolatilityPct).toFixed(1)}%` : '—'} · 24h vol {state.coingecko.volume24hUsd ? `$${(Number(state.coingecko.volume24hUsd) / 1_000_000).toFixed(0)}M` : '—'}</div>
                              <div>1σ move over {durationLabel}: <span className="font-mono text-silver">±{state.durationContext.expectedMovePct ? Number(state.durationContext.expectedMovePct).toFixed(3) : '—'}%</span></div>
                              <div className="font-mono text-[10px] text-silver/80">Ref: {state.referenceBook.source}</div>
                              <div className="font-mono text-[10px] text-silver/80">Venue: {state.venueBook.source}</div>
                            </>
                          ) : (
                            state.explanations.slice(0, 2).map((reason) => <div key={reason} className="text-vermilion/90">{reason}</div>)
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </Panel>

          <Panel className="p-6">
            <SectionHeader eyebrow="03 · Stake, scoring & risk" title="Lock the ruleset" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Entry stake">
                <select className="field" value={entry} onChange={(e) => setEntry(e.target.value)}>
                  {STAKES.map((s) => <option key={s.baseUnits} value={s.baseUnits}>{s.label} per trader</option>)}
                </select>
              </Field>
              <Field label="Maximum leverage" hint="Snapshots above this gross exposure disqualify the participant.">
                <input className="field" type="number" min={1} max={20} value={leverageCap} onChange={(e) => setLeverageCap(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} />
              </Field>
              <Field label="Maximum drawdown %" hint="Leave empty to disable. Breach disqualifies from official ranking.">
                <input className="field" value={maxDrawdownPct} onChange={(e) => setMaxDrawdownPct(e.target.value)} placeholder="20" />
              </Field>
              <Field label="External capital movements" hint="Deposits or withdrawals during the duel.">
                <select className="field" value={externalCapitalPolicy} onChange={(e) => setExternalCapitalPolicy(e.target.value as 'DISQUALIFY' | 'NEUTRALIZE')}>
                  <option value="DISQUALIFY">Disqualify (default, strictest)</option>
                  <option value="NEUTRALIZE">Neutralize flows in return calculation</option>
                </select>
              </Field>
            </div>
            <div className="mt-5">
              <span className="label">Scoring mode</span>
              <div className="grid gap-2 md:grid-cols-3">
                {SCORING_MODES.map((mode) => (
                  <button
                    key={mode.key}
                    type="button"
                    onClick={() => setScoringMode(mode.key)}
                    className={`rounded-xl border p-3.5 text-left transition ${scoringMode === mode.key ? 'border-gold/70 bg-gold/[0.07]' : 'border-[var(--border)] bg-obsidian/30 hover:border-gold/30'}`}
                  >
                    <div className="text-sm font-semibold text-ink">{mode.label}</div>
                    <div className="mt-1 text-[11px] leading-relaxed text-muted">{mode.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel gold className="sticky top-24 p-6">
            <div className="eyebrow mb-2">Ruleset preview</div>
            <h3 className="font-display text-2xl text-ink">{title || 'Untitled duel'}</h3>
            <div className="mt-4 space-y-2 text-sm">
              <Row label="Format" value={`${selectedDuration.label} · ${selectedDuration.name}`} />
              <Row label="Markets" value={selectedAssets.join(', ')} />
              <Row label="Scoring" value={SCORING_MODES.find((m) => m.key === scoringMode)?.label ?? scoringMode} />
              <Row label="Visibility" value={visibility === 'PUBLIC' ? 'Public' : 'Private'} />
              <Row label="Entry per trader" value={`${formatBaseUnits(entry)} tUSDC`} />
              <Row label="Total prize pool" value={`${formatBaseUnits((entryBig * 2n).toString())} tUSDC`} />
              <Row label="Protocol fee (5%)" value={`${formatBaseUnits(((entryBig * 2n) / 20n).toString())} tUSDC`} />
              <Row label="Winner receives" value={`${formatBaseUnits(winnerPrize.toString())} tUSDC`} accent />
              <Row label="Leverage cap" value={`${leverageCap}x`} />
              <Row label="Max drawdown" value={maxDrawdownPct.trim() ? `${maxDrawdownPct}%` : 'Disabled'} />
              <Row label="Duration" value={formatDuration(durationSeconds)} />
            </div>
            <div className="mt-5 rounded-lg border border-[var(--border)] bg-obsidian/40 p-3 text-[11px] leading-relaxed text-muted">
              Publishing locks this ruleset hash on-chain. Starting equity, equity snapshots, normalized fills, market data references and scoring are packaged into a Proof of Performance record for settlement.
            </div>
            <button type="button" className="btn btn-gold mt-5 w-full !py-3" disabled={busy || !sessionUser || !title.trim()} onClick={() => void submit()}>
              <Glyph name="escrow" size={17} />
              {busy ? 'Waiting for wallet…' : `Approve & publish · ${formatBaseUnits(entry)} tUSDC`}
            </button>
            <p className="mt-2 text-center text-[10px] text-muted">Two on-chain actions: ERC-20 approval to the escrow contract, then createDuel.</p>
          </Panel>
        </div>
      </div>
    </PageTransition>
  );
}

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-2 last:border-0">
      <span className="text-xs text-muted">{label}</span>
      <span className={`text-right font-mono text-xs tabular ${accent ? 'text-gold' : 'text-silver'}`}>{value}</span>
    </div>
  );
}
