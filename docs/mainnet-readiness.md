# Mainnet readiness

ELYSIUM is **not** mainnet-ready. The current readiness gate reports `BLOCKED · 1/7` and performs no transactions:

```bash
pnpm mainnet:readiness
```

| Gate | Current state |
|---|---|
| Explicit `ALLOW_MAINNET=true` | Not set |
| Mainnet RPC identity | PASS — `eth_chainId = 99901` (Alchemy) |
| Mainnet deployment artifact | Missing — nothing has been deployed |
| Independent contract audit sign-off | Missing |
| Legal, licensing and custody sign-off | Missing |
| Regulated custody provider | Not configured |
| EL1Read execution interface | Blocked — probe `UNAVAILABLE`; quickstart URL does not serve EL1Read documentation |

## Why these are hard gates

- **Real-money custody** requires a licensed custody arrangement, jurisdiction-specific legal analysis, AML/sanctions controls, disclosures and an independent security audit of the monetary contracts. A UI toggle cannot satisfy those obligations.
- **EL1Read execution** requires the official precompile address and ABI. The adapter deliberately fails closed rather than guessing; see `docs/integration-status.md`.
- **Mainnet deployment** would move real funds and create enforceable prize liabilities. The contracts have only been tested on Anvil and Elysium testnet with test assets.

## Required sign-offs

Create these only after the real reviews are complete; the gate validates their presence and required fields:

```json
// docs/audit/mainnet-signoff.json
{ "auditFirm": "…", "reportHash": "…", "signedAt": "…", "scope": "…" }
```

```json
// docs/legal/mainnet-signoff.json
{ "counsel": "…", "jurisdictions": ["…"], "custodyPartner": "…", "licenses": ["…"], "signedAt": "…" }
```

Then set `CUSTODY_PROVIDER`, deploy the audited bytecode to chain 99901, record `deployments/99901.json`, and set `ALLOW_MAINNET=true` only with those approvals in place.

## What can proceed safely now

- Continued Elysium testnet verification (`pnpm smoke:testnet`).
- Security hardening, dependency patching and adversarial tests.
- UX, tournament and evidence improvements.
- EL1Read implementation once the official interface is published.
