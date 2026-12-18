'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { Abi, Address } from 'viem';
import { abiFor } from '@elysium/chain';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import type { RewardItem } from '@/lib/types';
import { formatBaseUnits, formatDateTime, shortAddress } from '@/lib/format';
import { Badge, EmptyState, ErrorBanner, PageHeader, Panel, Skeleton, Stat } from '@/components/ui';
import { PageTransition } from '@/components/motion';

export default function RewardsPage() {
  const { sessionUser, writeContract, notify } = useWallet();
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (): Promise<RewardItem[]> => {
    if (!sessionUser) { setLoading(false); return []; }
    try {
      const rows = await api<RewardItem[]>('/api/v1/rewards');
      setRewards(rows);
      setError(null);
      return rows;
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
      return [];
    } finally {
      setLoading(false);
    }
  }, [sessionUser]);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async (reward: RewardItem) => {
    if (!reward.claimContract || !reward.onchainId) return;
    setBusy(reward.id);
    setError(null);
    try {
      const hash = await writeContract(abiFor('PrizeDistribution') as Abi, reward.claimContract as Address, reward.claimFunction, [BigInt(reward.onchainId)]);
      notify(`${reward.kind === 'REFUND' ? 'Refund' : 'Prize'} claimed: ${shortAddress(hash)}`, 'success');
      // The claim is indexed asynchronously; poll until the reward stops being claimable.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 2000);
        await promise;
        const rows = await load();
        if (rows.find((row) => row.id === reward.id)?.claimable === false) break;
      }
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const claimable = rewards.filter((r) => r.claimable);
  const totalClaimable = claimable.reduce((sum, r) => sum + BigInt(r.amountBaseUnits), 0n);
  const pending = rewards.filter((r) => r.status === 'PENDING_DISPUTE');

  if (!sessionUser) {
    return (
      <PageTransition>
        <PageHeader eyebrow="Rewards" title="The imperial treasury" sub="Prizes and refunds are pull-based claims recorded on-chain. Connect the wallet that earned them." />
        <EmptyState icon="rewards" title="Connect a wallet to view rewards" body="Your claimable prizes, pending dispute holds and refunds appear here." />
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <PageHeader eyebrow="Rewards" title="The imperial treasury" sub="Pull-based prize and refund claims. Settlement never pushes funds; you claim from the on-chain allocation." />
      {error ? <div className="mb-5"><ErrorBanner message={error} /></div> : null}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Claimable now" value={`${formatBaseUnits(totalClaimable.toString())} tUSDC`} icon="rewards" tone="gold" />
        <Stat label="Pending dispute windows" value={String(pending.length)} icon="settlement" />
        <Stat label="Total reward records" value={String(rewards.length)} icon="escrow" />
      </div>
      {loading ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div> : rewards.length === 0 ? (
        <EmptyState icon="rewards" title="No rewards yet" body="Win a verified duel or receive a refund from a cancelled competition to see claimable rewards here." action={<Link href="/arena" className="btn btn-gold">Enter the arena</Link>} />
      ) : (
        <Panel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-shell">
              <thead><tr><th>Competition</th><th>Kind</th><th>Amount</th><th>Status</th><th>Claim transaction</th><th></th></tr></thead>
              <tbody>
                {rewards.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/arena/${r.competitionId}`} className="font-semibold text-ink hover:text-gold">{r.competitionTitle}</Link></td>
                    <td><Badge tone={r.kind === 'REFUND' ? 'silver' : 'gold'}>{r.kind}</Badge></td>
                    <td className="font-mono text-gold tabular">{formatBaseUnits(r.amountBaseUnits)} {r.tokenSymbol}</td>
                    <td><Badge tone={r.claimable ? 'jade' : r.status === 'PENDING_DISPUTE' ? 'gold' : r.status === 'CLAIMED' || r.status === 'REFUNDED' ? 'silver' : 'red'}>{r.status.replace(/_/g, ' ')}</Badge></td>
                    <td className="font-mono text-[11px] text-muted">{r.claimTxHash ? shortAddress(r.claimTxHash, 10, 6) : '—'}{r.claimedAt ? ` · ${formatDateTime(r.claimedAt)}` : ''}</td>
                    <td className="text-right">
                      {r.claimable ? <button type="button" className="btn btn-gold btn-sm" disabled={busy === r.id} onClick={() => void claim(r)}>{busy === r.id ? 'Claiming…' : 'Claim'}</button> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </PageTransition>
  );
}
