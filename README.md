# ELYSIUM

**Enter the arena. Trade for glory.**

ELYSIUM is a competitive-trading arena: traders connect verified HyperCore accounts, enter equal-stake duels or tournaments, trade under a locked ruleset, and are ranked by deterministic, evidence-backed performance rather than self-reported PnL.

Live arena: **https://elysium.aiazimara.com** (Elysium testnet, no real-money prizes)
API: **https://elysium-api.aiazimara.com**

## What is implemented

- **Duel lifecycle** end to end: draft, ruleset lock, on-chain publish, second-party join, start, evidence capture, deterministic scoring, integrity checks, result proposal, dispute window, finalization, pull-based prize/refund claims.
- **Proof of Performance**: canonical evidence packages with SHA-256 digest and Merkle root, archived off-chain and anchored on-chain; a browser verifier recomputes both.
- **Deterministic scoring v1**: equity-based net return, max drawdown, win rate, profit factor, Sharpe, Sortino, consistency, exposure, concentration, position duration; integer/decimal arithmetic and documented tie-breaks.
- **Tournaments**: single/double elimination, round robin, Swiss, group stage and multi-stage formats with deterministic seeded brackets.
- **Squads, rankings, champions, trader profiles, spectator rooms, rewards, notifications, admin console.**
- **Market intelligence**: CoinGecko market, chart, OHLC, profile, global and trending endpoints drive crypto eligibility, duration volatility context and asset intelligence; HyperCore `xyz` stock/index/commodity perps are priced and evaluated from documented HyperCore Info reads (`metaAndAssetCtxs`, `allMids`, `l2Book`, `candleSnapshot`); HyperCore reference/venue books, cross-venue deviation and freshness checks; EL1Read adapter with an explicit capability probe. See [docs/coingecko.md](docs/coingecko.md) and [docs/markets.md](docs/markets.md).
- **Smart contracts**: 17 modular Solidity contracts with pull-based payouts, attestor signatures, dispute resolution, escrow invariants and pause semantics.

## Stack

Next.js 15 · React 19 · TypeScript · Tailwind CSS v4 · NestJS · Drizzle ORM · PostgreSQL · Redis · Socket.IO · viem/wagmi · Solidity 0.8.28 · Foundry · OpenZeppelin 5.

## Quick start (local Anvil)

```bash
pnpm install
pnpm db:local:init      # local PostgreSQL + Redis
pnpm db:migrate
pnpm chain:local       # Anvil 31337 + deploy contracts
pnpm seed:local        # fund two local demo accounts with testnet tUSDC
pnpm dev               # web :3000 · api :4000 · worker
```

## Verification

```bash
pnpm test              # unit suites (scoring, evidence, tournament, chain, API, web)
pnpm contracts:test    # Foundry: 13 tests covering lifecycle, disputes, pause, reentrancy, escrow invariants
pnpm typecheck         # all workspaces
pnpm build             # all workspaces
pnpm test:e2e          # full duel → settlement → claim → evidence → tournament → squad → admin denial
pnpm recovery:test     # auth/CSRF/state-machine/duplicate-claim invariants
pnpm load:test         # bounded read load, no external provider calls
```

E2E verified result on local Anvil: Alice `+5%`, Bob `-2%`, 200 tUSDC pool, 5% protocol fee, Alice claims 190 tUSDC, evidence `VERIFIED`.

## Documentation

- [Architecture](docs/architecture.md)
- [Trust model](docs/trust-model.md)
- [Verification](docs/verification.md)
- [Deployment](docs/deployment.md)
- [Deployment status](docs/deployment-status.md)
- [Integration status](docs/integration-status.md)
- [CoinGecko integration](docs/coingecko.md)
- [Demo script](docs/demo-script.md)
- [Testnet verification](docs/testnet-verification.md)
- [Mainnet readiness](docs/mainnet-readiness.md)

## Boundaries

The application is a testnet demonstration (a local Anvil environment remains for development). No real-money prizes are enabled. Elysium testnet contracts are deployed at the addresses in `deployments/99801.json`; mainnet remains disabled. EL1Read is treated as unavailable until the official precompile interface is verified at runtime; market eligibility then uses the labelled HyperCore Info fallback. Evidence integrity proves the package that was scored is the package on-chain; it does not independently prove the honesty of an external venue.

## License

Apache License 2.0. Copyright 2026 Aiazimara. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
