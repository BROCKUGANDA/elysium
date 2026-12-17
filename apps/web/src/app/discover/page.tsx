'use client';

import { useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { Badge, ErrorBanner, PageHeader, Panel } from '@/components/ui';
import { PageTransition } from '@/components/motion';

interface DiscoverData {
  traders: Array<{ userId: string; handle: string; displayName: string; rating: number; division: string }>;
  competitions: Array<{ id: string; title: string; status: string; scoringMode: string }>;
  squads: Array<{ id: string; name: string; slug: string; region: string | null }>;
}

export default function DiscoverPage() {
  const [q, setQ] = useState('');
  const [data, setData] = useState<DiscoverData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    if (!q.trim()) return;
    try {
      setData(await api<DiscoverData>(`/api/v1/discover?q=${encodeURIComponent(q.trim())}`));
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  };

  return (
    <PageTransition>
      <PageHeader eyebrow="Discover" title="Find rivals, events and squads" sub="Search traders, competitions and squads across ELYSIUM." />
      <div className="mb-6 flex flex-wrap gap-2">
        <input className="field max-w-xl" placeholder="Search handle, competition title or squad…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} aria-label="Search ELYSIUM" />
        <button type="button" className="btn btn-gold" onClick={() => void search()}>Search</button>
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      {!data ? <Panel className="p-10 text-center text-sm text-muted">Enter a name or title to begin exploring the arena.</Panel> : (
        <div className="grid gap-5 lg:grid-cols-3">
          <Panel className="p-5">
            <div className="eyebrow mb-3">Traders</div>
            {data.traders.length === 0 ? <p className="text-sm text-muted">No traders matched.</p> : data.traders.map((t) => (
              <Link key={t.userId} href={`/traders/${t.handle}`} className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-obsidian/35 px-3 py-2.5 hover:border-gold/30">
                <span><span className="block text-sm font-semibold text-ink">@{t.handle}</span><span className="text-[10px] text-muted">{t.displayName}</span></span>
                <Badge tone="gold">{t.rating.toFixed(0)} · {t.division}</Badge>
              </Link>
            ))}
          </Panel>
          <Panel className="p-5">
            <div className="eyebrow mb-3">Competitions</div>
            {data.competitions.length === 0 ? <p className="text-sm text-muted">No competitions matched.</p> : data.competitions.map((c) => (
              <Link key={c.id} href={`/arena/${c.id}`} className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-obsidian/35 px-3 py-2.5">
                <span className="text-sm text-ink">{c.title}</span>
                <Badge tone="silver">{c.status}</Badge>
              </Link>
            ))}
          </Panel>
          <Panel className="p-5">
            <div className="eyebrow mb-3">Squads</div>
            {data.squads.length === 0 ? <p className="text-sm text-muted">No squads matched.</p> : data.squads.map((s) => (
              <Link key={s.id} href={`/squads/${s.id}`} className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-obsidian/35 px-3 py-2.5">
                <span className="text-sm text-ink">{s.name}</span>
                <span className="text-[10px] text-muted">{s.region ?? 'Global'}</span>
              </Link>
            ))}
          </Panel>
        </div>
      )}
    </PageTransition>
  );
}
