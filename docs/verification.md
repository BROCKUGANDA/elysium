# Verification

All commands run from the repository root.

## Automated gates

| Command | What it proves | Verified result |
|---|---|---|
| `pnpm test` | Unit tests for scoring, evidence, tournament engine, chain registry, shared schemas, API error handling | Passing |
| `pnpm contracts:test` | Foundry: lifecycle transitions, unauthorized proposal, dispute uphold/overturn/invalidate, pause semantics, double claim, reentrancy, fee-on-transfer rejection, escrow invariants, mainnet refusal, reputation/season anchors | 13/13 passing |
| `pnpm typecheck` | All workspaces typecheck | Passing |
| `pnpm build` | All workspaces build | Passing |
| `pnpm test:e2e` | Full lifecycle against local Anvil: publish, join, start, score, propose, dispute window, finalize, claim, evidence verify, tournament bracket, squad, admin denial | Passing |
| `pnpm recovery:test` | 404/401/400/403 paths, CSRF rejection, metrics, finalized-join rejection, duplicate claim revert | Passing |
| `pnpm load:test` | 200 bounded read requests, no external provider or chain calls | Passing, 0 errors |

## Required proof cases

### Scoring

- Start 1000, end 1050, no flows → `netReturnPct = 5.00000000`.
- Deposit 200, end 1250, `NEUTRALIZE` → `5.00000000`.
- Same case under `DISQUALIFY` → `DISQUALIFIED` with `EXTERNAL_CAPITAL_FLOW`.
- Identical results → same rank, equal split of the affected payouts.

### Evidence

- Untouched package → `VERIFIED`, matching on-chain commitment.
- One edited fill → `HASH_MISMATCH`.
- Tampered Merkle leaf → `MERKLE_MISMATCH`.
- Missing anchor → `ONCHAIN_NOT_FOUND`.

### Eligibility

- Fresh BTC → `ELIGIBLE` with source badges.
- CoinGecko unavailable and cache too old → `EXCLUDED / COINGECKO_UNAVAILABLE`.
- EL1Read unavailable → HyperCore Info venue fallback, labelled.
- Stale reference book → `REFERENCE_BOOK_UNAVAILABLE`.
- Venue mark > 2% from reference → `VENUE_PRICE_DEVIATION`.

### Contracts

`forge test` covers every state transition and adversarial case listed above.

## End-to-end observed values

Local Anvil duel:

```
Alice  5.00000000%  rank 1  FINISHED
Bob   -2.00000000%  rank 2  FINISHED
Pool 200 tUSDC · fee 10 tUSDC · Alice prize 190 tUSDC
Claim tx confirmed, balance delta = 190000000 base units
Evidence verification: VERIFIED
```

## UI verification

Browser checks against the production build verified the homepage, exchange, wallet session, duel creation, live match, settlement and rewards claim. An accessibility smoke across key routes checked `lang`, a single `h1`, accessible names on buttons/links, labelled inputs and image `alt` text.

## Not verified in this environment

- Elysium testnet contract deployment (requires funded deployer HYPE).
- EL1Read execution (official precompile interface not verified as active).
- Mainnet operation (intentionally disabled).
