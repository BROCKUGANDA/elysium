'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Abi, Address } from 'viem';
import { abiFor } from '@elysium/chain';
import { verifyEvidencePackage, type EvidencePackageV1, type EvidenceVerification } from '@elysium/evidence';
import { api, apiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/wallet';
import { Badge, Panel, Skeleton } from './ui';
import { shortAddress } from '@/lib/format';

interface EvidenceResponse {
  id: string;
  competitionId: string;
  hash: string;
  merkleRoot: string;
  uri: string;
  sizeBytes: number;
  package: EvidencePackageV1;
  createdAt: string;
}

export function EvidenceVerifier({ hash, showJson = false }: { hash: string; showJson?: boolean }) {
  const { publicClient, systemConfig, loadConfig } = useWallet();
  const [row, setRow] = useState<EvidenceResponse | null>(null);
  const [verification, setVerification] = useState<EvidenceVerification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api<EvidenceResponse>(`/api/v1/evidence/${hash}`);
      setRow(data);
      const pkg = data.package;
      let onchain: { evidenceHash?: string | null; merkleRoot?: string | null } | undefined;
      let config = systemConfig;
      if (!config) config = await loadConfig();
      const onchainId = pkg.competition?.onchainId;
      const contract = config?.contracts.evidenceCommitment;
      if (onchainId && contract) {
        try {
          const abi = abiFor('EvidenceCommitment') as Abi;
          const commitment = await publicClient.readContract({
            address: contract as Address,
            abi,
            functionName: 'latest',
            args: [BigInt(onchainId)],
          });
          const record = commitment as unknown as { evidenceHash?: string; merkleRoot?: string };
          if (record.evidenceHash) onchain = { evidenceHash: record.evidenceHash, merkleRoot: record.merkleRoot ?? null };
        } catch {
          onchain = undefined;
        }
      }
      setVerification(verifyEvidencePackage(pkg, onchain));
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [hash, publicClient, systemConfig, loadConfig]);

  useEffect(() => {
    void run();
  }, [run]);

  if (loading && !row) return <Skeleton className="h-44 w-full" />;
  if (error) return <div className="panel border-vermilion/40 p-4 text-sm text-vermilion">{error}</div>;
  if (!row || !verification) return null;

  const statusTone = verification.status === 'VERIFIED' ? 'jade' : verification.status === 'ONCHAIN_NOT_FOUND' ? 'gold' : 'red';
  const pkg = row.package;
  return (
    <div className="space-y-4">
      <Panel gold className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="eyebrow mb-1.5">Proof of Performance · evidence-v1</div>
            <h2 className="font-display text-2xl text-ink">{pkg.competition?.title ?? 'Competition record'}</h2>
            <p className="mt-1 text-xs text-muted">
              Local hashes are recomputed in your browser from the canonical package and compared with the on-chain commitment. This proves integrity of the record, not truth of the external data source.
            </p>
          </div>
          <Badge tone={statusTone}>{verification.status.replace(/_/g, ' ')}</Badge>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <div className="panel-flat p-3">
            <div className="label">Evidence hash</div>
            <div className="break-all font-mono text-xs text-gold">{row.hash}</div>
            <div className="mt-2 text-[11px] text-muted">Computed: <span className="break-all font-mono text-silver">{verification.computedEvidenceHash ?? '—'}</span></div>
          </div>
          <div className="panel-flat p-3">
            <div className="label">Merkle root</div>
            <div className="break-all font-mono text-xs text-silver">{row.merkleRoot}</div>
            <div className="mt-2 text-[11px] text-muted">Computed: <span className="break-all font-mono text-silver">{verification.computedMerkleRoot ?? '—'}</span></div>
          </div>
        </div>
        <div className="mt-4 grid gap-2 text-xs sm:grid-cols-3">
          <div className="panel-flat p-3">
            <div className="label">Local hash matches</div>
            <div className={verification.evidenceHashMatches ? 'text-jade' : 'text-vermilion'}>{verification.evidenceHashMatches ? 'Yes' : 'No'}</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label">Merkle tree matches</div>
            <div className={verification.merkleMatches ? 'text-jade' : 'text-vermilion'}>{verification.merkleMatches ? 'Yes' : 'No'}</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label">On-chain commitment</div>
            <div className={verification.onchainMatch ? 'text-jade' : verification.onchainMatch === false ? 'text-vermilion' : 'text-gold'}>
              {verification.onchainMatch === true ? 'Matched' : verification.onchainMatch === false ? 'Mismatch' : 'Not found'}
            </div>
          </div>
        </div>
        {verification.notes.length > 0 ? (
          <ul className="mt-4 space-y-1 text-xs text-muted">
            {verification.notes.map((note) => (
              <li key={note}>• {note}</li>
            ))}
          </ul>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void run()} disabled={loading}>
            {loading ? 'Verifying…' : 'Re-run verification'}
          </button>
          <span className="text-[11px] text-muted">Archive size {(row.sizeBytes / 1024).toFixed(1)} KiB · on-chain ID {pkg.competition?.onchainId ? `#${pkg.competition.onchainId}` : 'not anchored'}</span>
        </div>
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="p-5">
          <div className="eyebrow mb-2">Scoring summary</div>
          <div className="space-y-2">
            {(pkg.scoring?.results ?? []).map((r) => (
              <div key={r.participantId} className="flex items-center justify-between gap-3 rounded-lg bg-obsidian/35 px-3 py-2 text-sm">
                <span className="truncate text-silver">{pkg.participants.find((p) => p.participantId === r.participantId)?.handle ?? r.userId.slice(0, 8)}</span>
                <span className="font-mono text-xs text-ink tabular">{r.metrics.netReturnPct ?? '—'}% · rank {r.rank ?? '—'} · {r.status}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 text-xs text-muted">
            Scoring version <span className="font-mono text-silver">{pkg.scoring?.scoringVersion}</span> · verdict <span className="text-silver">{pkg.integrity?.verdict}</span>
          </div>
        </Panel>
        <Panel className="p-5">
          <div className="eyebrow mb-2">Integrity checks</div>
          <div className="space-y-2">
            {(pkg.integrity?.checks ?? []).map((c) => (
              <div key={c.rule} className="flex items-center justify-between gap-3 rounded-lg bg-obsidian/35 px-3 py-2 text-xs">
                <span className="font-mono text-silver">{c.rule}</span>
                <Badge tone={c.passed ? 'jade' : 'red'}>{c.passed ? 'Passed' : 'Failed'}</Badge>
              </div>
            ))}
          </div>
          <div className="mt-3 text-[11px] text-muted">Alerts recorded: {(pkg.integrity?.alerts ?? []).length}</div>
        </Panel>
      </div>

      {showJson ? (
        <details className="panel p-4 text-xs text-silver">
          <summary className="cursor-pointer font-semibold text-gold">Inspect canonical evidence package</summary>
          <pre className="mt-3 max-h-[520px] overflow-auto rounded-lg bg-obsidian/70 p-3 font-mono text-[11px] leading-relaxed">{JSON.stringify(pkg, null, 2)}</pre>
        </details>
      ) : null}
      <div className="text-[11px] text-muted">Archive URI: <span className="font-mono">{shortAddress(row.uri, 42, 12)}</span></div>
    </div>
  );
}
