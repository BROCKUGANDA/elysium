# Integration status

Checked 2026-12-17 from this environment.

| Integration | Status | Evidence / behaviour |
|---|---|---|
| Elysium testnet RPC (99801) | Reachable | `eth_chainId` returns `0x185d9` at `https://testnet-rpc.elysium.kinetiq.xyz` |
| EL1Read precompile | **Unavailable / unverified** | The official HyperCore market-data docs describe EL1Read, but the linked `/docs/el1read` quickstart is not currently published (it redirects to the docs home), so the address and ABI cannot be verified. `El1ReadProvider` fails closed and the UI labels the HyperCore Info fallback. No address or ABI was guessed. |
| HyperCore Info API (evidence plane) | Active | Testnet endpoint for account state, fills, funding; responses normalized with source timestamps |
| HyperCore Info API (reference market plane) | Active | Mainnet endpoint for reference books, mids and liquidity |
| CoinGecko | Active (demo tier) | Asset price, market cap, 24h volume and 30-day volatility; 5-minute cache, stale data excluded after 15 minutes |
| Coinbase reference oracle | Active fallback | Best bid/ask used for reference depth when HyperCore reference data is unavailable |
| PostgreSQL | Active | Required for all persistence; readiness fails without it |
| Redis | Active | Cache, locks and live fan-out |
| Redpanda / Kafka | Not configured in this deployment | The transactional outbox runs with in-process consumers; the Kafka adapter shares the same `EventBus` contract |
| HyperCore write lane | Not implemented | Requires an active Elysium upgrade/predeploy and documented interface; never guessed |
| External exchange adapters | Interface only | Advertised as `CAPABILITY_UNAVAILABLE`; no credential flow exposed |
| WebSocket gateway | Active | Socket.IO namespace `/live`, session-authenticated rooms |

## Trust notes

- HyperCore and CoinGecko data are authenticated-provider inputs, not trustless proofs.
- EL1Read data, when it becomes available, would be sequencer-attested, not backed by a HyperCore state proof.
- Evidence commitments prove package integrity, not the truth of the external source.
