# Deployment status

Updated 2026-12-17.

## Live

| Surface | Status |
|---|---|
| https://elysium.aiazimara.com | Live, HTTP 200, local-devnet demonstration mode |
| https://elysium-api.aiazimara.com | Live; `/api/v1/system/config` returns chain 31337 with deployed contract addresses |
| Cloudflare DNS | `elysium` and `elysium-api` proxied CNAMEs to the shared Aiazimara tunnel |
| Hetzner Compose stack | PostgreSQL, Redis, Anvil, API, worker and web running |
| Public wallet session | Verified in Chromium: SIWE login as a local Anvil account succeeds from the public origin |

## Not deployed

| Item | Reason |
|---|---|
| Elysium testnet contracts (chain 99801) | No funded `DEPLOYER_PRIVATE_KEY` with testnet HYPE is available here. The app reports a missing deployment rather than fabricating addresses. |
| EL1Read integration | The official market-data docs describe EL1Read, but the linked quickstart interface is not currently published/accessible, so the integration cannot be verified. The probe and provider boundary exist; no address or ABI was invented. |
| Mainnet | Intentionally disabled (`ALLOW_MAINNET=false`). |
| OVH VPS deployment | `57.130.80.158` timed out on SSH and HTTP ports during this deployment; the user selected Hetzner as the target. |

## Integrity

The public arena runs on an Anvil chain with testnet-only tUSDC, well-known local Anvil account keys and fixture HYPE prices where HyperCore data is unavailable. It is labelled as a local devnet throughout the UI. It is not represented as Elysium testnet performance or real-money competition.
