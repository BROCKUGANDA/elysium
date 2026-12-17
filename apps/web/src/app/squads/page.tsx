'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { PageHeader, Panel, EmptyState, ErrorBanner, Skeleton } from '@/components/ui';
import { Glyph } from '@/components/glyphs/Glyph';
import { PageTransition } from '@/components/motion';

interface SquadSummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  region: string | null;
  captainUserId: string;
  visibility: string;
  memberCount: number;
  averageRating: number | null;
}

export default function SquadsPage() {
  const { sessionUser, notify } = useWallet();
  const [squads, setSquads] = useState<SquadSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setSquads(await api<SquadSummary[]>('/api/v1/squads'));
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!sessionUser) { notify('Connect a wallet to create a squad', 'error'); return; }
    setBusy(true);
    try {
      await api('/api/v1/squads', { method: 'POST', body: JSON.stringify({ name, description }) });
      setName('');
      setDescription('');
      notify('Squad founded', 'success');
      await load();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageTransition>
      <PageHeader eyebrow="Squad Wars" title="Squads & teams" sub="Squads are groups of up to five traders with shared identity and team ranking. Team duels and championships use the same verified evidence pipeline." />
      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}
      <div className="grid gap-6 lg:grid-cols-[1.45fr_0.55fr]">
        <div>
          {loading ? <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-40 w-full" />)}</div> : squads.length === 0 ? (
            <EmptyState icon="squad" title="No squads have been founded" body="Create the first squad, invite traders and start building a team record." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {squads.map((s) => (
                <Link key={s.id} href={`/squads/${s.id}`} className="panel block p-5 transition hover:border-gold/40">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><h3 className="truncate font-display text-2xl text-ink">{s.name}</h3><p className="mt-1 line-clamp-2 text-xs text-muted">{s.description || 'Elysium squad'}</p></div>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/25 bg-gold/5 text-gold"><Glyph name="squad" size={19} /></span>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs text-muted">
                    <span>{s.memberCount} member{s.memberCount === 1 ? '' : 's'} · {s.region ?? 'Global'}</span>
                    <span className="font-mono text-silver">Avg rating {s.averageRating ?? '—'}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
        <Panel gold className="h-fit p-5">
          <div className="eyebrow mb-2">Found a squad</div>
          <label className="label" htmlFor="squad-name">Name</label>
          <input id="squad-name" className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Obsidian Order" />
          <label className="label mt-3" htmlFor="squad-desc">Motto / description</label>
          <textarea id="squad-desc" className="field min-h-[80px]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={280} placeholder="We trade the open, we defend the close." />
          <button type="button" className="btn btn-gold mt-4 w-full" disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? 'Founding…' : 'Create squad'}</button>
          {!sessionUser ? <p className="mt-2 text-[11px] text-muted">Connect a wallet to create or join a squad.</p> : null}
        </Panel>
      </div>
    </PageTransition>
  );
}
