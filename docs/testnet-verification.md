# Testnet verification

Run 2026-12-17 against Elysium testnet (chain 99801), the live API at `https://elysium-api.aiazimara.com` and the 18 contracts in `deployments/99801.json`.

Command: `pnpm smoke:testnet` (`scripts/testnet-smoke.ts`).

## Result: 23 passed · 0 failed

| Area | Check | Result |
|---|---|---|
| Chain | System config is testnet 99801 with deployed contracts | PASS |
| Market | BTC eligibility evaluates with an explicit decision (with CoinGecko 24h change + rank) | PASS |
| Market | CoinGecko global context and trending endpoints respond (`/markets/global`, `/markets/trending`) | PASS |
| Market | CoinGecko asset intelligence returns profile, 30d prices, OHLC candles and duration context (`/markets/assets/BTC`) | PASS |
| Market | Integration health reports CoinGecko key mode, tier, endpoint list and per-endpoint status (7/7 ACTIVE) | PASS |
| EL1Read | Integration health reports UNAVAILABLE, labelled fallback, no guessed address/ABI | PASS |
| Public | Leaderboard, tournaments, squads, evidence and competitions respond | PASS |
| Duel | Finalized duel exposes participants, ranks and evidence hash | PASS |
| Evidence | Stored evidence verifies against its settlement commitment | PASS |
| Evidence | Package recomputes locally (SHA-256 digest + Merkle root) | PASS |
| Identity | Overview, accounts, notifications and rewards | PASS |
| Accounts | Provider matrix keeps EL1Read capability-gated | PASS |
| Social | Trader profile, follow and personal competition history | PASS |
| Spectator | Message and reaction persist | PASS |
| Squads | Create, join, member detail | PASS |
| Tournaments | Create, register two traders, lock deterministic bracket | PASS |
| Admin | All 14 console endpoints respond for ADMIN | PASS |
| Admin | Feature flag toggles and restores | PASS |
| Admin | Non-admin session denied (403) | PASS |
| Contracts | Pause controller, escrow balance, finalized duel state | PASS |
| Adversarial | Duplicate prize claim reverts | PASS |
| Adversarial | Faucet cooldown reverts a second drip | PASS |
| Recovery | 401 unauthenticated · 401 CSRF_INVALID · 404 unknown duel · 400 invalid draft | PASS |

The admin checks need a temporary `ADMIN` role. It was granted for the audit and removed afterwards; the script reports failures if run without it.

CoinGecko runs in demo mode with `COINGECKO_API_KEY` set server-side in `/opt/elysium/.env` on the testnet host. The smoke run verified: `keyConfigured=true`, `endpointStatus` ACTIVE for `/ping`, `/coins/markets`, `/coins/{id}/market_chart`, `/coins/{id}`, `/coins/{id}/ohlc`, `/global`, `/search/trending`; asset intelligence returned 31 daily prices, 180 OHLC candles, profile description and a 1σ 15-minute expected move of 0.458%. See [coingecko.md](coingecko.md).

## Live duel (full lifecycle)

| Field | Value |
|---|---|
| Competition | `06ae1ac5-809c-4718-bfc4-dcd3223fe31c` |
| On-chain ID | 3 |
| Final state | FINALIZED |
| Participants | `trader-709979` 0.00000000% rank 1 · `trader-f39fd6` -0.00745284% rank 2 |
| Evidence hash | `0x5cb082d01174dcff82b0bb37fe634c796b94496662334ecb3f5aaf451f459a29` |
| Prize | 19 tUSDC |
| Claim tx | `0x4fefeafd5eb447b4c77fa26d3cb9bfa8e1f8eb62bdce2a76fc446695d42dbccf` |
| Claim delta | +19,000,000 base units |

## Fixes made during the audit

1. **Chain log range** — Alchemy's free tier caps `eth_getLogs` at 10 blocks; `CHAIN_LOG_RANGE` is now configurable and the worker persists its cursor after each chunk.
2. **RPC fallback** — the configured fallback list was unused; the chain client now builds a viem fallback transport.
3. **RPC rate limits** — primary RPC moved to the official Elysium testnet endpoint, with Alchemy as fallback.
4. **Stored evidence verification** — the endpoint now passes the settlement commitment (hash + Merkle root) to the verifier instead of always returning `ONCHAIN_NOT_FOUND`.
5. **Admin treasury** — `TreasuryController.feesAccrued` is a bigint; it is now serialized as a decimal string.
6. **WAF PATCH block** — the zone rule allowed only GET/POST/HEAD/OPTIONS, blocking all API PATCH mutations. The rule now exempts `/api/` on `elysium-api.aiazimara.com` (and keeps the existing TAVYRA exemption).

## Not covered

- Mainnet (intentionally disabled).
- EL1Read execution (interface not verifiable).
- Real-money custody or prize pools.
