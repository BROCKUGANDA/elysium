# Demo script (judge walkthrough)

## 1. The arena opens

Open https://elysium.aiazimara.com (production build on the Hetzner host, local-devnet mode). Note the persistent banner: `LOCAL DEVNET · FIXTURE EVIDENCE`. The arena 3D scene falls back to static SVG when WebGL or motion preferences require it.

## 2. Two traders enter

Open **Connect wallet**. Choose Alice (Anvil #1) to sign in. Her identity appears in the header with handle and rating.

## 3. Create the duel

Go to **Arena → Create Duel**. Observe:
- duration/stake/scoring controls;
- per-asset eligibility from CoinGecko + HyperCore books, with explicit reasons for exclusions;
- the rules preview including leverage cap, drawdown limit, external-capital policy and fee.

Publish. The wizard approves the exact stake to EntryManager and sends the competition creation transaction. The match page then shows `REGISTRATION`.

## 4. A second trader accepts

Sign out, connect Bob (Anvil #2), open the same match and accept. Bob approves and joins; the contract moves to `READY`.

## 5. Duel unfolds

At the scheduled start the worker starts the duel (`ACTIVE`). The live screen shows the countdown, verified equity snapshots, source freshness and provisional percentage returns. Official score is not shown as final until settlement.

## 6. Champion emerges

After the end time: `SETTLING` → deterministic scoring + integrity validation → `DISPUTE_WINDOW`. The evidence tab exposes the package digest, Merkle root and on-chain anchor. After the window, finalization creates pull-based allocations. The winner opens **Rewards** and claims; the confirmation shows the on-chain transaction.

## 7. Proof of Performance

Open **Evidence archive → the match**. The verifier recomputes the digest and Merkle root in the browser and reports `VERIFIED`. Edit a field in the archived JSON and re-verify to see `HASH_MISMATCH`.

## 8. Wider circuit

- **Tournaments**: host or open a tournament, register, generate a bracket.
- **Rankings / Champions**: Elo-style standings update only from finalized results.
- **Squads**: create or join a squad; team duels average member returns.
- **Spectate**: public viewing rooms never expose hidden positions.
- **Admin**: role-gated operations console; a normal user receives 403.

## Honest limitations to state

- Contracts run on a local Anvil chain here; Elysium testnet deployment needs a funded deployer key.
- EL1Read is unavailable until an official interface is published; the app labels the HyperCore fallback.
- No real-money prizes; testnet tUSDC only.
