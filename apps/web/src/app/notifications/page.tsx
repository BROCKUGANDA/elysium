'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { EmptyState, ErrorBanner, PageHeader, Panel } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { formatDateTime } from '@/lib/format';

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export default function NotificationsPage() {
  const { sessionUser, notify } = useWallet();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!sessionUser) { setLoading(false); return; }
    try {
      setItems(await api<NotificationRow[]>('/api/v1/notifications'));
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [sessionUser]);

  useEffect(() => {
    void load();
  }, [load]);

  const markOne = async (id: string) => {
    try {
      await api(`/api/v1/notifications/${id}/read`, { method: 'POST' });
      await load();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    }
  };

  const markAll = async () => {
    try {
      await api('/api/v1/notifications/read-all', { method: 'POST' });
      notify('All notifications marked read', 'success');
      await load();
    } catch (e: unknown) {
      notify(apiErrorMessage(e), 'error');
    }
  };

  return (
    <PageTransition>
      <PageHeader
        eyebrow="Notifications"
        title="Arena dispatches"
        sub="Challenge invitations, settlement outcomes, victories and integrity notices."
        actions={sessionUser && items.some((i) => !i.read) ? <button type="button" className="btn btn-ghost" onClick={() => void markAll()}>Mark all read</button> : null}
      />
      {!sessionUser ? <EmptyState icon="evidence" title="Connect a wallet to view notifications" body="Arena updates are delivered to the wallet-linked account inbox." /> : null}
      {error ? <ErrorBanner message={error} /> : null}
      {sessionUser && !loading && items.length === 0 ? <EmptyState icon="evidence" title="No notifications yet" body="Enter a competition to start receiving match, settlement and ranking updates." action={<Link href="/arena" className="btn btn-gold">Open the arena</Link>} /> : null}
      {items.length > 0 ? (
        <div className="space-y-2">
          {items.map((n) => (
            <Panel key={n.id} className={`flex items-start justify-between gap-4 p-4 ${n.read ? '' : 'border-gold/35'}`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${n.read ? 'bg-[var(--border)]' : 'bg-gold'}`} aria-hidden="true" />
                  <span className="font-semibold text-ink">{n.title}</span>
                  <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted">{n.type.replace(/_/g, ' ')}</span>
                </div>
                <p className="mt-1 text-sm text-silver">{n.body}</p>
                <div className="mt-1.5 text-[11px] text-muted">{formatDateTime(n.createdAt)}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!n.read ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => void markOne(n.id)}>Mark read</button> : null}
                {n.href ? <Link href={n.href} className="btn btn-ghost btn-sm">Open</Link> : null}
              </div>
            </Panel>
          ))}
        </div>
      ) : null}
    </PageTransition>
  );
}
