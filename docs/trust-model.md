# Trust model

ELYSIUM is careful to separate three different claims.

## 1. Evidence integrity (proven)

The evidence package is canonical JSON. Its Merkle leaves are SHA-256 digests of the ruleset, participants, start/final snapshots, trading events, funding events, market snapshots, scoring and integrity sections. The Merkle root is a sorted-pair tree root, and the package digest is SHA-256 over the canonical package with `merkleRoot` and `evidenceHash` removed.

`EvidenceCommitment` stores `(evidenceHash, merkleRoot, uri)` append-only on-chain. The public verifier recomputes both from the bytes you can read in your browser and compares them to the on-chain anchor. A match proves:

- the package you inspected is byte-for-byte the package that was scored;
- that package has not been altered since it was anchored.

It does **not** prove that an external exchange or data provider told the truth.

## 2. External source truth (not independently proven)

HyperCore account, fill and funding data comes from the Hyperliquid Info API. CoinGecko supplies asset quality metadata; HyperCore books supply reference and venue liquidity. Each record stores its source identifier and source timestamp. The product treats these as authenticated-provider data, not as trustless proofs.

Elysium's EL1Read precompile, when available, provides HyperCore market data that is **sequencer-attested**. It is auditable against archived HyperCore inputs but is not yet backed by a HyperCore state proof. The UI and evidence never claim state-proof verification.

## 3. Settlement authority (bounded)

A configured attestor signs the result with EIP-712. The on-chain `PerformanceAttestation` verifies the signer set and digest. Disputes can block finalization; resolution is limited to a resolver role with recorded rulings. Emergency pause can stop new entries and result proposals but never blocks claims or refunds. Treasury withdrawals are restricted to the `TREASURER_ROLE` and an immutable recipient.

## Admin powers

Admins can suspend users, review integrity alerts, decide disputes, pause/resume competitions and manage feature flags. Every mutation is written to `audit_logs`. No admin endpoint can move participant allocations or alter a locked ruleset.

## What is intentionally not claimed

- No zero-knowledge proof of exchange state.
- No trustless bridge to external exchange balances.
- No real-money custody or production prize pools.
- No claim that a local Anvil demonstration is Elysium testnet.
