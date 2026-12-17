# Architecture

## Shape

A pnpm monorepo with three deployable apps and six shared packages:

| Unit | Responsibility |
|---|---|
| `apps/web` | Next.js App Router UI, arena 3D scene, wallet provider, spectator and admin surfaces |
| `apps/api` | NestJS modular monolith: identity, accounts, market data, competitions, evidence, settlement, tournament, platform, admin, realtime gateway, plus the standalone worker |
| `apps/worker` | Separate process running the same outbox/ingestion/settlement/tournament modules |
| `packages/shared` | Zod contracts, enums, state machines, event envelope, hashing |
| `packages/scoring` | Pure deterministic scoring v1 |
| `packages/tournament` | Pure bracket/standings engine |
| `packages/evidence` | Canonical evidence builder and browser/Node verifier |
| `packages/chain` | viem clients, generated ABIs, HyperCore/CoinGecko/EL1Read providers |
| `packages/contracts` | Foundry project with Solidity sources and tests |

## Competition state machine

`DRAFT → PUBLISHED → REGISTRATION → READY → ACTIVE → SETTLING → DISPUTE_WINDOW → FINALIZED`, with explicit `CANCELLED`, `PAUSED`, `INVALIDATED`. Transitions are asserted by a shared transition table and mirrored by the on-chain `CompetitionState` enum; arbitrary status writes are rejected.

## Settlement pipeline

1. Worker detects `endedAt` and calls `beginSettlement` (permissionless).
2. Trading ingestion has stored start/periodic/final equity snapshots, normalized fills, positions and funding, each with a source timestamp separate from ingestion time.
3. Integrity rules evaluate gaps, stale data, external capital flows, leverage/drawdown/position breaches, account mismatch and disallowed assets. Any open blocking alert prevents a result proposal.
4. `scoreCompetition` produces official metrics and ranking with deterministic tie-breaks; `buildPayouts` computes the protocol fee and integer payout splits.
5. The evidence service assembles the canonical package, computes SHA-256 leaves, a sorted-pair Merkle root and the package digest, writes the archive, and records the package.
6. The attestor signs an EIP-712 result attestation; `SettlementEngine.proposeResult` verifies it, commits evidence and opens the dispute window.
7. After the window, with no open dispute, `finalizeResult` is permissionless and creates pull-based allocations in `PrizeDistribution` plus a treasury fee allocation.

No final result is ever computed from frontend state. Duplicate proposals/submissions are guarded by on-chain state and off-chain idempotency records.

## Eventing

The transactional outbox in PostgreSQL is the source of truth. Events are inserted in the same transaction as the state change, relayed with ordered retries, consumed idempotently through `processed_events(consumer, event_id)`, and moved to dead-letter handling after bounded retries with backoff and jitter. Redis pub/sub fans events out to the Socket.IO live gateway.

## Key invariants

- Escrow token balance ≥ open entry, sponsor, payout, refund and fee liabilities.
- A ruleset is immutable once published and referenced by hash.
- Rewards are pull-based; no admin function moves a participant's allocation.
- Evidence commitments are append-only.
- A competition cannot finalize with an unresolved blocking integrity alert or open dispute.
- Admin mutations are written to an append-only audit ledger.

## Deployment topology

Web/API/worker containers on the Hetzner host share the Cloudflare Tunnel Docker network; the tunnel maps `elysium.aiazimara.com` to the web container and `elysium-api.aiazimara.com` to the API. PostgreSQL, Redis and an Anvil chain run as isolated Compose services. See [deployment.md](deployment.md).
