# Markets

The ELYSIUM market universe, the data source behind each market, and how traders fund them.

## Universe

- **Source of truth:** `packages/shared/src/assets.ts`. Every entry carries `symbol` (`AAPL`), `name`, `assetClass` (`CRYPTO` | `STOCK`), `coinGeckoId` (`null` for stock markets), `hyperCoreCoin` (`xyz:AAPL`) and `dex` (`xyz`; `null` for the primary HyperCore dex).
- **160 markets:** BTC, ETH, SOL plus 157 HIP-3 perpetual markets on HyperCore's `xyz` dex.
- The `xyz` universe mixes single-name equities, ETFs, indices, commodities, FX and pre-IPO names. HyperCore's meta endpoint returns tickers only, so `name` equals the ticker for stock markets.
- Mainnet lists 157 xyz markets; HyperCore **testnet lists a 70-market subset**. A market that is not listed on testnet fails the venue-book gate and cannot be used in a testnet duel. This is the eligibility gate working as designed, not an error.
- **Symbol normalization:** HyperCore reports coins as `xyz:AAPL`. Fills, funding and positions are normalized to the ELYSIUM symbol (`AAPL`) at ingestion (`packages/chain/src/server/hypercore.ts`), so rulesets, evidence and scoring only ever see symbols. Unknown coins stay raw.

## Data sources

| Market class | Price / volume / volatility | Reference book (mainnet) | Venue book (testnet) |
|---|---|---|---|
| `CRYPTO` (BTC/ETH/SOL) | CoinGecko `/coins/markets` + `/coins/{id}/market_chart` | HyperCore `l2Book` | HyperCore testnet `l2Book` (EL1Read when its probe is verified) |
| `STOCK` (xyz dex) | HyperCore `metaAndAssetCtxs` + `candleSnapshot` (`dex: "xyz"`, coin `xyz:AAPL`) | HyperCore `l2Book` | HyperCore testnet `l2Book` |

All HyperCore reads are documented Info API endpoints. `allMids` and `metaAndAssetCtxs` require the `dex` parameter for HIP-3 markets; `l2Book` and `candleSnapshot` take the full coin name.

## Eligibility

- **Crypto:** CoinGecko liquidity (24h volume, market cap) and 30-day volatility gates, then reference-book depth/slippage and venue freshness/deviation. Thresholds live in `ELIGIBILITY_THRESHOLDS` in `packages/shared/src/assets.ts`.
- **Stocks:** no CoinGecko gate exists (`coingecko.status = NOT_CONFIGURED`); volatility is computed from 30-day HyperCore daily candles, and the same reference/venue book depth, slippage, freshness and 2% deviation gates apply.
- Every evaluation is persisted with its inputs when it comes from duel creation (`market_eligibility_evaluations`, `market_snapshots`).

## API

| Route | Returns |
|---|---|
| `GET /api/v1/markets/universe` | Every market with `symbol`, `name`, `assetClass`, `hyperCoreCoin`, `dex` |
| `GET /api/v1/markets/stocks` | HyperCore overview of the 157 xyz markets (price, 24h change, volume, funding, open interest) |
| `GET /api/v1/markets/stocks/:symbol?durationSeconds=900&stakeBaseUnits=0` | Context, 30-day candles, books, volatility and the eligibility decision for one stock market |
| `GET /api/v1/markets/assets` | Crypto-only overview (CoinGecko + HyperCore books) |
| `GET /api/v1/markets/assets/:symbol` | Crypto CoinGecko intelligence; 404 for stock markets |
| `GET /api/v1/markets/eligibility?asset=AAPL&durationSeconds=900&stakeBaseUnits=0` | Eligibility record for any market |

## Funding a trader

There is no per-asset token for any coin or stock: they are perpetual markets on one HyperCore account.

- **Arena stake (tUSDC)** - `TestnetFaucet` on Elysium testnet, claimable from `/wallet` and `/arena`. Entry stakes, prize pools, sponsor funds and refunds settle in tUSDC.
- **HyperCore trading margin (USDC)** - HyperCore testnet drip at <https://app.hyperliquid-testnet.xyz/drip>. It currently requires a prior mainnet deposit on the same address.
- **Elysium gas (HYPE)** - <https://elysium.kinetiq.xyz/testnet-faucet>.

## Verification

```bash
pnpm api:audit                     # read-only probe of every documented GET route
pnpm --filter @elysium/shared test  # universe invariants
pnpm --filter @elysium/chain test   # HyperCore provider parsing and normalization
```
