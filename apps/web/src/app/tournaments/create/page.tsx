'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Field, PageHeader, Panel, SectionHeader } from '@/components/ui';
import { PageTransition } from '@/components/motion';

const FORMATS = [
  ['SINGLE_ELIMINATION', 'Single elimination'],
  ['DOUBLE_ELIMINATION', 'Double elimination (power-of-two)'],
  ['ROUND_ROBIN', 'Round robin league'],
  ['SWISS', 'Swiss system'],
  ['GROUP_STAGE', 'Group stage + playoffs'],
  ['MULTI_STAGE', 'Multi-stage championship'],
  ['REGIONAL_QUALIFIER', 'Regional qualifier'],
  ['GLOBAL_CHAMPIONSHIP', 'Global championship'],
  ['SEASON_LEAGUE', 'Seasonal league'],
  ['TEAM_CHAMPIONSHIP', 'Team championship'],
];
const ASSETS = ['BTC', 'ETH', 'SOL'];
const DURATIONS = [300, 600, 900, 1800, 3600, 14400];

function localInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function CreateTournamentPage() {
  const router = useRouter();
  const { sessionUser, notify } = useWallet();
  const [title, setTitle] = useState('Elysium Opening Championship');
  const [description, setDescription] = useState('An open knockout championship on Elysium testnet.');
  const [format, setFormat] = useState('SINGLE_ELIMINATION');
  const [maxParticipants, setMaxParticipants] = useState(8);
  const [startsAt, setStartsAt] = useState(() => localInput(Date.now() + 24 * 3600_000));
  const [registrationEndsAt, setRegistrationEndsAt] = useState(() => localInput(Date.now() + 12 * 3600_000));
  const [entry, setEntry] = useState('0');
  const [allowedAssets, setAllowedAssets] = useState<string[]>(['BTC', 'ETH']);
  const [durationSeconds, setDurationSeconds] = useState(900);
  const [scoringMode, setScoringMode] = useState('PURE_PNL');
  const [leverageCap, setLeverageCap] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAsset = (asset: string) => {
    setAllowedAssets((prev) => (prev.includes(asset) ? (prev.length === 1 ? prev : prev.filter((a) => a !== asset)) : [...prev, asset]));
  };

  const submit = async () => {
    if (!sessionUser) {
      notify('Connect a wallet to host a tournament', 'error');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api<{ id: string }>('/api/v1/tournaments', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          format,
          maxParticipants,
          startsAt: new Date(startsAt).toISOString(),
          registrationEndsAt: new Date(registrationEndsAt).toISOString(),
          entryAmountBaseUnits: entry === '0' ? '0' : entry,
          allowedAssets,
          durationSeconds,
          leverageCap,
          scoringMode,
          visibility: 'PUBLIC',
          placementSchedule: [
            { place: 1, bps: 5000 },
            { place: 2, bps: 3000 },
            { place: 3, bps: 2000 },
          ],
        }),
      });
      notify('Tournament created and registration opened', 'success');
      router.push(`/tournaments/${created.id}`);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Tournament organizer"
        title="Host a championship"
        sub="Define the format, eligibility, timing and prize schedule. Registration opens immediately; publish the bracket once the roster is ready."
        actions={<Link href="/tournaments" className="btn btn-ghost">Back to circuit</Link>}
      />
      {error ? <div className="mb-5 rounded-xl border border-vermilion/40 bg-vermilion/5 px-4 py-3 text-sm text-vermilion">{error}</div> : null}
      <div className="grid gap-6 lg:grid-cols-[1.4fr_0.8fr]">
        <div className="space-y-5">
          <Panel className="p-6">
            <SectionHeader eyebrow="Identity" title="Name the championship" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Title"><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={90} /></Field>
              <Field label="Format">
                <select className="field" value={format} onChange={(e) => setFormat(e.target.value)}>
                  {FORMATS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
              <Field label="Description"><input className="field" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} /></Field>
              <Field label="Field size" hint="Singles: 4–64 entrants. Double elimination needs a power-of-two field (4, 8, 16, 32, 64).">
                <input className="field" type="number" min={4} max={64} value={maxParticipants} onChange={(e) => setMaxParticipants(Math.max(4, Math.min(64, Number(e.target.value) || 4)))} />
              </Field>
            </div>
          </Panel>
          <Panel className="p-6">
            <SectionHeader eyebrow="Schedule & rules" title="Registration and matches" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Registration deadline"><input className="field" type="datetime-local" value={registrationEndsAt} onChange={(e) => setRegistrationEndsAt(e.target.value)} /></Field>
              <Field label="Tournament starts"><input className="field" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></Field>
              <Field label="Entry stake">
                <select className="field" value={entry} onChange={(e) => setEntry(e.target.value)}>
                  <option value="0">Free entry</option>
                  <option value="10000000">10 tUSDC</option>
                  <option value="50000000">50 tUSDC</option>
                  <option value="100000000">100 tUSDC</option>
                </select>
              </Field>
              <Field label="Match duration">
                <select className="field" value={durationSeconds} onChange={(e) => setDurationSeconds(Number(e.target.value))}>
                  {DURATIONS.map((d) => <option key={d} value={d}>{d < 3600 ? `${d / 60} minutes` : `${d / 3600} hour(s)`}</option>)}
                </select>
              </Field>
              <Field label="Scoring mode">
                <select className="field" value={scoringMode} onChange={(e) => setScoringMode(e.target.value)}>
                  <option value="PURE_PNL">Pure PnL</option>
                  <option value="RISK_ADJUSTED">Risk-adjusted</option>
                  <option value="CONSISTENCY">Consistency</option>
                </select>
              </Field>
              <Field label="Maximum leverage"><input className="field" type="number" min={1} max={20} value={leverageCap} onChange={(e) => setLeverageCap(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} /></Field>
            </div>
            <div className="mt-4">
              <span className="label">Eligible markets</span>
              <div className="flex flex-wrap gap-2">
                {ASSETS.map((asset) => (
                  <button key={asset} type="button" onClick={() => toggleAsset(asset)} className={allowedAssets.includes(asset) ? 'btn btn-gold btn-sm' : 'btn btn-ghost btn-sm'} aria-pressed={allowedAssets.includes(asset)}>
                    {asset}
                  </button>
                ))}
              </div>
            </div>
          </Panel>
        </div>
        <div>
          <Panel gold className="sticky top-24 p-6">
            <div className="eyebrow mb-2">Prize schedule</div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted">1st place</span><span className="font-mono text-gold">50%</span></div>
              <div className="flex justify-between"><span className="text-muted">2nd place</span><span className="font-mono text-silver">30%</span></div>
              <div className="flex justify-between"><span className="text-muted">3rd place</span><span className="font-mono text-silver">20%</span></div>
            </div>
            <p className="mt-4 text-[11px] leading-relaxed text-muted">
              Brackets are generated deterministically from verified ratings and registration order, with byes assigned to top seeds. Every transition and bracket hash is recorded for audit.
            </p>
            <button type="button" className="btn btn-gold mt-5 w-full !py-3" disabled={busy || !sessionUser} onClick={() => void submit()}>
              {busy ? 'Creating tournament…' : 'Publish tournament & open registration'}
            </button>
            {!sessionUser ? <p className="mt-2 text-center text-[11px] text-muted">Connect a wallet to host.</p> : null}
          </Panel>
        </div>
      </div>
    </PageTransition>
  );
}
