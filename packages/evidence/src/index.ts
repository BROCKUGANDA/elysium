import { canonicalJson, sha256Hex, type RulesetV1 } from '@elysium/shared';
import type { EquitySnapshotInput, PayoutResult, ScoringOutput } from '@elysium/scoring';
import { hexToBytes } from '@noble/hashes/utils';

export interface EvidenceCompetitionHeader {
  id: string;
  onchainId: string | null;
  kind: string;
  title: string;
  rulesetId: string;
  rulesetHash: string;
  scoringVersion: 'scoring-v1';
  startsAt: string;
  endsAt: string;
  disputeWindowSeconds: number;
  isDemo: boolean;
}

export interface EvidenceParticipant {
  participantId: string;
  userId: string;
  handle: string;
  walletAddress: string;
  accountRef: string | null;
  provider: string;
  network: string;
  publicDisplay: {
    showPositions: boolean;
    showTrades: boolean;
    showPnl: boolean;
  };
}

export interface EvidenceIntegrity {
  checks: Array<{ rule: string; passed: boolean; details: string }>;
  alerts: Array<{
    id: string;
    participantId: string | null;
    rule: string;
    severity: string;
    blocking: boolean;
    disqualifying: boolean;
    state: string;
    details: Record<string, unknown>;
  }>;
  verdict: 'CLEAN' | 'DISQUALIFICATIONS_APPLIED' | 'BLOCKED' | 'INVALIDATED';
}

export interface EvidencePackageV1 {
  schemaVersion: 'evidence-v1';
  competition: EvidenceCompetitionHeader;
  ruleset: RulesetV1;
  participants: EvidenceParticipant[];
  snapshots: {
    start: Array<{ participantId: string } & EquitySnapshotInput>;
    periodic: Array<{ participantId: string } & EquitySnapshotInput>;
    final: Array<{ participantId: string } & EquitySnapshotInput>;
  };
  tradingEvents: Array<Record<string, unknown>>;
  fundingEvents: Array<Record<string, unknown>>;
  marketSnapshots: Array<Record<string, unknown>>;
  marketEligibility: Record<string, unknown>;
  scoring: {
    results: ScoringOutput['results'];
    ranking: ScoringOutput['ranking'];
    scoringVersion: 'scoring-v1';
    status: ScoringOutput['status'];
    invalidatedReason: string | null;
  };
  integrity: EvidenceIntegrity;
  settlement: {
    payoutScheduleBps: number;
    protocolFeeBps: number;
    payouts: PayoutResult['payouts'];
    protocolFeeBaseUnits: string;
    totalDistributedBaseUnits: string;
    totalPoolBaseUnits: string;
    settlementRef?: string | null;
  };
  merkleRoot: `0x${string}`;
  evidenceHash: `0x${string}`;
}

export interface EvidenceBuildInput extends Omit<EvidencePackageV1, 'schemaVersion' | 'merkleRoot' | 'evidenceHash'> {
  payouts?: PayoutResult;
}

function combineHashes(left: string, right: string): `0x${string}` {
  const [a, b] = left <= right ? [left, right] : [right, left];
  const bytes = new Uint8Array(64);
  bytes.set(hexToBytes(a.replace(/^0x/, '')), 0);
  bytes.set(hexToBytes(b.replace(/^0x/, '')), 32);
  return `0x${sha256Hex(bytes)}`;
}

export function merkleRootFromHashes(leafHashes: string[]): `0x${string}` {
  if (leafHashes.length === 0) return `0x${sha256Hex('')}`;
  let level = leafHashes.map((h) => (h.startsWith('0x') ? h.slice(2) : h));
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      next.push(combineHashes(left, right).slice(2));
    }
    level = next;
  }
  return `0x${level[0]}`;
}

export function evidenceLeafValues(pkg: Omit<EvidencePackageV1, 'merkleRoot' | 'evidenceHash'> | EvidencePackageV1): unknown[] {
  return [
    pkg.ruleset,
    pkg.participants,
    pkg.snapshots.start,
    pkg.snapshots.final,
    pkg.tradingEvents,
    pkg.fundingEvents,
    pkg.marketSnapshots,
    pkg.scoring,
    pkg.integrity,
  ];
}

export function computeEvidenceMerkleRoot(pkg: Omit<EvidencePackageV1, 'merkleRoot' | 'evidenceHash'> | EvidencePackageV1): `0x${string}` {
  const leafHashes = evidenceLeafValues(pkg).map((leaf) => `0x${sha256Hex(canonicalJson(leaf))}`);
  return merkleRootFromHashes(leafHashes);
}

export function computeEvidenceHash(pkg: Omit<EvidencePackageV1, 'evidenceHash'> | EvidencePackageV1): `0x${string}` {
  const { merkleRoot: _m, evidenceHash: _e, ...rest } = pkg as EvidencePackageV1;
  void _m;
  void _e;
  return `0x${sha256Hex(canonicalJson(rest))}`;
}

export function buildEvidencePackage(input: EvidenceBuildInput): EvidencePackageV1 {
  const { payouts, ...rest } = input;
  const base: Omit<EvidencePackageV1, 'merkleRoot' | 'evidenceHash'> = {
    schemaVersion: 'evidence-v1',
    ...rest,
    settlement: {
      ...rest.settlement,
      ...(payouts
        ? {
            payouts: payouts.payouts,
            protocolFeeBaseUnits: payouts.protocolFeeBaseUnits,
            totalDistributedBaseUnits: payouts.totalDistributedBaseUnits,
            totalPoolBaseUnits: payouts.totalPoolBaseUnits,
          }
        : {}),
    },
  };
  const merkleRoot = computeEvidenceMerkleRoot(base);
  const evidenceHash = computeEvidenceHash({ ...base, merkleRoot } as EvidencePackageV1);
  return { ...base, merkleRoot, evidenceHash };
}

export interface EvidenceVerification {
  status: 'VERIFIED' | 'HASH_MISMATCH' | 'MERKLE_MISMATCH' | 'ONCHAIN_NOT_FOUND' | 'INVALID_PACKAGE';
  computedEvidenceHash: `0x${string}` | null;
  computedMerkleRoot: `0x${string}` | null;
  evidenceHashMatches: boolean;
  merkleMatches: boolean;
  onchainEvidenceHash: string | null;
  onchainMerkleRoot: string | null;
  onchainMatch: boolean | null;
  notes: string[];
}

function isEvidencePackage(value: unknown): value is EvidencePackageV1 {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.schemaVersion === 'evidence-v1' &&
    typeof record.ruleset === 'object' &&
    typeof record.participants === 'object' &&
    typeof record.snapshots === 'object' &&
    typeof record.scoring === 'object' &&
    typeof record.integrity === 'object' &&
    typeof record.merkleRoot === 'string' &&
    typeof record.evidenceHash === 'string'
  );
}

export function verifyEvidencePackage(
  raw: unknown,
  onchain?: { evidenceHash?: string | null; merkleRoot?: string | null },
): EvidenceVerification {
  const notes: string[] = [];
  if (!isEvidencePackage(raw)) {
    return {
      status: 'INVALID_PACKAGE',
      computedEvidenceHash: null,
      computedMerkleRoot: null,
      evidenceHashMatches: false,
      merkleMatches: false,
      onchainEvidenceHash: onchain?.evidenceHash ?? null,
      onchainMerkleRoot: onchain?.merkleRoot ?? null,
      onchainMatch: null,
      notes: ['Package does not satisfy evidence-v1 shape'],
    };
  }
  const computedMerkleRoot = computeEvidenceMerkleRoot(raw);
  const computedEvidenceHash = computeEvidenceHash(raw);
  const merkleMatches = computedMerkleRoot.toLowerCase() === raw.merkleRoot.toLowerCase();
  const evidenceHashMatches = computedEvidenceHash.toLowerCase() === raw.evidenceHash.toLowerCase();
  const onchainEvidenceHash = onchain?.evidenceHash ?? null;
  const onchainMerkleRoot = onchain?.merkleRoot ?? null;

  if (!merkleMatches) notes.push('Merkle root does not match the canonical evidence leaves');
  if (!evidenceHashMatches) notes.push('Evidence hash does not match the canonical package content (hashes removed)');
  if (!evidenceHashMatches) {
    return { status: 'HASH_MISMATCH', computedEvidenceHash, computedMerkleRoot, evidenceHashMatches, merkleMatches, onchainEvidenceHash, onchainMerkleRoot, onchainMatch: null, notes };
  }
  if (!merkleMatches) {
    return { status: 'MERKLE_MISMATCH', computedEvidenceHash, computedMerkleRoot, evidenceHashMatches, merkleMatches, onchainEvidenceHash, onchainMerkleRoot, onchainMatch: null, notes };
  }
  if (!onchainEvidenceHash) {
    notes.push('No on-chain commitment supplied; local archive integrity verified only');
    return { status: 'ONCHAIN_NOT_FOUND', computedEvidenceHash, computedMerkleRoot, evidenceHashMatches, merkleMatches, onchainEvidenceHash: null, onchainMerkleRoot: null, onchainMatch: null, notes };
  }
  const onchainMatch =
    onchainEvidenceHash.toLowerCase() === computedEvidenceHash.toLowerCase() &&
    (!onchainMerkleRoot || onchainMerkleRoot.toLowerCase() === computedMerkleRoot.toLowerCase());
  if (!onchainMatch) {
    return { status: 'HASH_MISMATCH', computedEvidenceHash, computedMerkleRoot, evidenceHashMatches, merkleMatches, onchainEvidenceHash, onchainMerkleRoot, onchainMatch: false, notes: ['On-chain commitment does not match this package'] };
  }
  notes.push('Archive integrity matches the on-chain commitment. This proves integrity of the record, not truth of the external data source.');
  return { status: 'VERIFIED', computedEvidenceHash, computedMerkleRoot, evidenceHashMatches, merkleMatches, onchainEvidenceHash, onchainMerkleRoot, onchainMatch: true, notes };
}
