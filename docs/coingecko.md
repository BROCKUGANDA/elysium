# CoinGecko integration

CoinGecko is ELYSIUM's market-intelligence provider. It decides which assets can be traded in a duel, frames how much a market can move over a chosen duel duration and supplies the asset profile and market-regime context shown in the Exchange. HyperCore provides orderbook depth and venue freshness; CoinGecko provides liquidity, supply, volatility and metadata.

Configured in `.env` / server `.env` (never shipped to the browser):

```
COINGECKO_MODE=demo            # or pro
COINGECKO_API_KEY=...          # x-cg-demo-api-key (demo) / x-cg-pro-api-key (pro)
```

Configured tier: **demo** (30 requests/minute, 10,000/month). The key is only sent server-side from `packages/chain/src/server/coingecko.ts`.

## Endpoints in use

| Endpoint | Cache (fresh / stale) | What it feeds | Product decision |
|---|---|---|---|
| `GET /ping` | 30s / none | `COINGECKO /ping` in `/api/v1/integrations/health` (`endpointStatus`) | Connectivity and API-key health probe; distinguishes a bad key from an asset outage |
| `GET /coins/markets?vs_currency=usd&ids=…&price_change_percentage=1h,24h,7d,30d,1y` | 5m / 15m | Price, market cap, 24h volume, 24h/7d/30d/1y change, rank, supply, ATH/ATL | **Eligibility gate**: 24h volume ≥ $50M, market cap ≥ $500M; 24h change shown on Exchange/Home cards |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=30&interval=daily` | 5m / 15m | 30 daily closes → annualized volatility (log returns × √365) | **Eligibility gate**: annualized volatility ≤ 180%; **duration risk context**: 1σ expected move = volatility × √(duration / 365 days) |
| `GET /coins/{id}/ohlc?vs_currency=usd&days=30` | 5m / 15m | 30-day OHLC candles (180 candles) | Asset-intelligence candlestick chart on `/exchange`; falls back to the `/market_chart` close line if unavailable |
| `GET /coins/{id}?localization=false&tickers=false&market_data=true&…` | 10m / 60m | Description, categories, homepage/explorer links, genesis date, hashing algorithm, sentiment, supply, 30d/60d/1y change | Asset profile and fundamentals on `/exchange` asset intelligence |
| `GET /global` | 2m / 15m | Total market cap, 24h volume, market-cap change 24h, BTC/ETH dominance, active asset count | **Market regime context** strip on `/` and `/exchange`; context only, never an eligibility input |
| `GET /search/trending` | 5m / 15m | Top 15 trending search coins with 24h change, market cap and volume | **Discovery**: "Market attention" list on `/exchange`; coins in the duel universe are flagged and can be inspected; never an eligibility input |

## API surface

| Route | Returns |
|---|---|
| `GET /api/v1/markets/assets` | Overview of BTC/ETH/SOL: price, 24h/7d change, rank, image, volatility, eligibility decision, HyperCore books, CoinGecko freshness |
| `GET /api/v1/markets/assets/:symbol?durationSeconds=900&stakeBaseUnits=0` | Full `CoinGeckoAssetIntelligence`: profile, market snapshot, 30-day prices + OHLC, volatility model with duration expected move, eligibility evaluation, endpoints, cache policy, timestamps |
| `GET /api/v1/markets/global` | `CoinGeckoGlobalResponse` (`source`, `endpoint: /global`, status, stale, mode, fields, sourceTimestamp, ageMs, cache) |
| `GET /api/v1/markets/trending` | `CoinGeckoTrendingResponse` with `supportedAsset` mapping to BTC/ETH/SOL or `null` |
| `GET /api/v1/markets/eligibility?asset=BTC&durationSeconds=900&stakeBaseUnits=…` | Existing eligibility record, now including `durationContext.expectedMovePct` |
| `GET /api/v1/integrations/health` | CoinGecko entry includes `mode`, `tier`, `keyConfigured`, `endpoints` (7) and `endpointStatus` per path |

Stock markets on the `xyz` dex are HyperCore-only: no CoinGecko market exists for them. See [markets.md](markets.md).

## How the CoinGecko decision is enforced

1. **Create duel** (`/arena/create`) calls `/markets/eligibility` per selected asset and duration. CoinGecko liquidity/volatility failures produce explicit `EligibilityReason`s (`LOW_VOLUME`, `LOW_MARKET_CAP`, `VOLATILITY_TOO_HIGH`, `COINGECKO_STALE`, `COINGECKO_UNAVAILABLE`) and exclude the market. The card now also shows the 1σ expected move over the selected duration.
2. **Server-side re-check** — `POST /api/v1/competitions/drafts` calls `MarketService.evaluateEligibility` again and persists the evaluation (`market_eligibility_evaluations`, `market_snapshots`, `MarketEligibilityEvaluated` outbox event). The browser cannot bypass the gate.
3. **Exchange** (`/exchange`) shows the asset universe with 24h change, rank and rationale; selecting an asset loads its full intelligence (profile, OHLC chart, volatility vs duration, eligibility at the chosen duration). Global context and trending are clearly separated from the eligibility decision.
4. **Home** (`/`) shows the global regime strip (market cap, 24h volume, 24h change, BTC dominance) above the asset cards.

## Caching, rate limits and failure behaviour

- Per-endpoint TTL policy lives in `COINGECKO_CACHE` (`packages/chain/src/server/coingecko.ts`): global 2m, markets/chart/OHLC/trending 5m, coin detail 10m, ping 30s. Stale window is 15m for market data (60m for detail metadata), aligned with `ELIGIBILITY_THRESHOLDS.maxCoinGeckoAgeMs`.
- Fresh cache entries are served as `ACTIVE`. If a refresh fails and a cached copy is inside the stale window, it is served as `DEGRADED` / `stale: true` with the failure reason; after the window the endpoint returns `UNAVAILABLE` with `data: null`.
- Concurrent calls for the same key share one in-flight request; the Exchange page fetches `market_chart` once per asset and reuses it for volatility and the line fallback.
- Eligibility fails closed: `COINGECKO_UNAVAILABLE` or `COINGECKO_STALE` excludes the asset. Health reports each endpoint's status and whether the API key is configured.

## Trust model

CoinGecko data is an **authenticated-provider input**, not a trustless proof. Every response stores its source (`COINGECKO`), endpoint, `sourceTimestamp` (provider `last_updated` / candle time / `updated_at`) and `ageMs`; eligibility evaluations persist the CoinGecko input alongside the HyperCore books. Evidence commitments prove the integrity of what ELYSIUM recorded; they do not prove CoinGecko's external data is true.

## Verification

```bash
pnpm probe:integrations             # calls all 7 endpoints directly with the configured key
pnpm --filter @elysium/chain test   # provider unit tests (cache, stale fallback, mapping, 429)
pnpm smoke:testnet                  # checks /markets/global, /markets/trending, /markets/assets/BTC and health endpointStatus
```

Live endpoint results are written to `var/probes/integration-status.json`.
