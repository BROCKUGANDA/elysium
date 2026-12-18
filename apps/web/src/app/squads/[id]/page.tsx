'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Badge, ErrorBanner, PageHeader, Panel, Skeleton } from '@/components/ui';
import { PageTransition } from '@/components/motion';

interface SquadDetail {
  id: string;
  name: string;
  slug: string;
  description: string;
  region: string | null;
  captainUserId: string;
  visibility: string;
  members: Array<{ userId: string; role: string; status: string; handle: string; displayName: string; rating: string | null; division: string | null }>;
}

export default function SquadDetailPage() {
  const params = useParams<{ id: string }>();
  const { sessionUser, notify } = useWallet();
  const [squad, setSquad] = useState<SquadDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSquad(await api<SquadDetail>(`/api/v1/squads/${params.id}`));
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  }, [params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const join = async () => {
    try {
      await api(`/api/v1/squads/${params.id}/join`, { method: 'POST' });
      notify('Joined squad', 'success');
      await load();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    }
  };

  const leave = async () => {
    try {
      await api(`/api/v1/squads/${params.id}/leave`, { method: 'POST' });
      notify('Left squad', 'success');
      await load();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    }
  };

  if (error) return <ErrorBanner message={error} onRetry={() => void load()} />;
  if (!squad) return <div className="space-y-4"><Skeleton className="h-12 w-64" /><Skeleton className="h-48 w-full" /></div>;
  const active = squad.members.filter((m) => m.status === 'ACTIVE');
  const isMember = Boolean(sessionUser && active.some((m) => m.userId === sessionUser.id));

  return (
    <PageTransition>
      <div className="mb-5 text-xs text-muted"><Link href="/squads" className="hover:text-gold">Squads</Link> / <span className="text-silver">{squad.name}</span></div>
      <PageHeader
        eyebrow={`Squad · ${squad.region ?? 'Global'}`}
        title={squad.name}
        sub={squad.description || 'Elysium squad'}
        actions={
          !isMember && sessionUser ? (
            <button type="button" className="btn btn-gold" onClick={() => void join()}>Join squad</button>
          ) : isMember ? (
            <div className="flex items-center gap-2">
              <Badge tone="jade">Member</Badge>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void leave()}>Leave squad</button>
            </div>
          ) : null
        }
      />
      <Panel className="overflow-hidden">
        <div className="border-b border-[var(--border)] px-5 py-4"><div className="eyebrow">Roster ({active.length}/5)</div></div>
        <div className="overflow-x-auto">
          <table className="table-shell">
            <thead><tr><th>Trader</th><th>Role</th><th>Division</th><th>Rating</th><th>Status</th></tr></thead>
            <tbody>
              {squad.members.map((m) => (
                <tr key={m.userId}>
                  <td><Link href={`/traders/${m.handle}`} className="font-semibold text-ink hover:text-gold">@{m.handle}</Link><div className="text-[10px] text-muted">{m.displayName}</div></td>
                  <td><Badge tone={m.role === 'CAPTAIN' ? 'gold' : 'silver'}>{m.role}</Badge></td>
                  <td className="text-silver">{m.division ?? 'Bronze'}</td>
                  <td className="font-mono text-silver tabular">{m.rating ? Number(m.rating).toFixed(0) : '—'}</td>
                  <td className="text-xs text-muted">{m.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <p className="mt-4 text-xs text-muted">Squad ranking averages active members with at least one finalized duel. Team duels (2–3 active members per side) use the equal-weight average of official net returns.</p>
    </PageTransition>
  );
}
