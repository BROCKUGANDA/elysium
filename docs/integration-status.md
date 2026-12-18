# Integration status

Checked 2026-12-17 from this environment.

| Integration | Status | Evidence / behaviour |
|---|---|---|
| Elysium testnet RPC (99801) | Reachable | `eth_chainId` returns `0x185d9` at `https://testnet-rpc.elysium.kinetiq.xyz` |
| EL1Read precompile | **Unavailable / unverified** | The official HyperCore market-data docs describe EL1Read, but the linked `/docs/el1read` quickstart is not currently published (it redirects to the docs home), so the address and ABI cannot be verified. `El1ReadProvider` fails closed and the UI labels the HyperCore Info fallback. No address or ABI was guessed. |
| HyperCore Info API (evidence plane) | Active | Testnet endpoint for account state, fills, funding; responses normalized with source timestamps |
| HyperCore Info API (reference market plane) | Active | Mainnet endpoint for reference books, mids and liquidity |
| HyperCore xyz dex (stocks, indices, commodities) | Active | `metaAndAssetCtxs`, `allMids`, `l2Book` and `candleSnapshot` with `dex: "xyz"`; 157 mainnet markets, 70 listed on testnet. See [markets.md](markets.md). |
| CoinGecko | Active (demo tier, API key configured) | 7 endpoints: `/ping`, `/coins/markets`, `/coins/{id}/market_chart`, `/coins/{id}/ohlc`, `/coins/{id}`, `/global`, `/search/trending`. Drives eligibility (liquidity, market cap, 30-day volatility, duration expected move), asset intelligence (profile, OHLC, supply, links), market regime and discovery. Per-endpoint cache with DEGRADED stale fallback; fails closed after the stale window. See [docs/coingecko.md](coingecko.md). |
| Coinbase reference oracle | Active fallback | Best bid/ask used for reference depth when HyperCore reference data is unavailable |
| PostgreSQL | Active | Required for all persistence; readiness fails without it |
| Redis | Active | Cache, locks and live fan-out |
| Redpanda / Kafka | Configured on the testnet host (`elysium-redpanda:9092`, topic `elysium.events`) | The worker's outbox relay produces every event to Redpanda before marking it PUBLISHED; the Redis pub/sub path stays for live WebSocket delivery |
| HyperCore write lane | Not implemented | Requires an active Elysium upgrade/predeploy and documented interface; never guessed |
| External exchange adapters | Interface only | Advertised as `CAPABILITY_UNAVAILABLE`; no credential flow exposed |
| WebSocket gateway | Active | Socket.IO namespace `/live`, session-authenticated rooms |
| Resend email | Configured via env | Branded HTML/text notification emails from `apps/api/src/common/email.ts`; delivery is skipped with a logged reason when `RESEND_API_KEY` is unset. Addresses are double opt-in (`users.email_verified_at`) and can be opted out in Settings. |

## Trust notes

- HyperCore and CoinGecko data are authenticated-provider inputs, not trustless proofs.
- EL1Read data, when it becomes available, would be sequencer-attested, not backed by a HyperCore state proof.
- Evidence commitments prove package integrity, not the truth of the external source.
