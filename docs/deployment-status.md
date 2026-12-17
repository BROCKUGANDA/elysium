# Deployment status

Updated 2026-12-17.

## Live

| Surface | Status |
|---|---|
| https://elysium.aiazimara.com | Live, HTTP 200, **Elysium testnet** mode |
| https://elysium-api.aiazimara.com | Live; `/api/v1/system/config` returns chain **99801** with the testnet contract addresses |
| Cloudflare DNS | `elysium` and `elysium-api` proxied CNAMEs to the shared Aiazimara tunnel |
| Hetzner Compose stack | PostgreSQL, Redis, API, worker and web running; Anvil retained for local development |
| Elysium testnet contracts | **Deployed** — see `deployments/99801.json` (18 contracts, real receipts) |
| Testnet stake token + faucet | `TestnetStakeToken` and `TestnetFaucet` deployed with the stack |
| RPC | Alchemy Elysium testnet (`eth_chainId = 0x185d9`) |
| Database | `elysium_testnet` on the Compose PostgreSQL instance |
| Deployer / attestor | `0x05cDAA7fE85E1CB36a26832C735Eb622bb542842` / `0x47E33EB1132E82d7ac35ec82bD6B67C7D824569a` (fresh keys; the publicly known Anvil deployer was rotated and drained) |

## Not deployed / not verified

| Item | Reason |
|---|---|
| EL1Read integration | The official market-data docs describe EL1Read, but the linked `/docs/el1read` quickstart is not currently published/accessible, so the address and ABI cannot be verified. The probe and provider boundary exist; no address or ABI was invented. |
| Mainnet | Intentionally disabled (`ALLOW_MAINNET=false`). |
| Browser wallet-signed testnet session | No injected wallet was available in the headless browser. The public UI renders the real wallet flow; the local Anvil E2E proves the signed lifecycle. |
| OVH VPS deployment | `57.130.80.158` timed out on SSH and HTTP ports; the user selected Hetzner as the target. |

## Integrity

The live arena is an Elysium testnet demonstration with testnet-only assets and no real-money prizes. The deployer and attestor keys are server-side only. HyperCore market data is authenticated-provider input; evidence commitments prove package integrity, not the truth of the external source. Coingecko remains in demo mode.
