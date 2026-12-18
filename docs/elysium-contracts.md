# Contracts and addresses

What ELYSIUM deploys itself, which Elysium ecosystem contracts it uses, and what is verified on the testnet.

## Platform contracts (Elysium testnet 99801)

Source of truth: `deployments/99801.json`. Roles are held by the deployer admin, the attestor signer and the settlement/treasury services as configured at deploy time.

| Contract | Address | Purpose |
|---|---|---|
| ElysiumCompetitionFactory | `0xd38e1a969f93f12dbe2975fc631607b9c4f70d05` | Creates and registers competition instances |
| DuelRegistry | `0x27d015ab1bddd0ebe6fa1963c0fe3d8a43bd4a9c` | Duel lifecycle: publish, join, start, finalize |
| CompetitionEscrow | `0x0271d4f69dfc0328b3f1c3a1d829dfbc8344a827` | Holds duel entry stakes; role-gated releases only |
| EntryManager | `0x519573458ef8f78d8cbcf490aa34d1196bd7c48b` | Entry registration and stake accounting |
| PrizeDistribution | `0xe5ac6511700424e4b15b6b49d846c51a9d75b890` | Prize pool accounting and reward claims |
| SettlementEngine | `0x8547128a59a4adeff97d3de4967f03fa24a4fb5b` | Settlement proposals and finalization |
| EvidenceCommitment | `0xd80738dfe6f0a7848f81a9c8d9cabce9351c487b` | Commits evidence package hashes on-chain |
| PerformanceAttestation | `0xcd49bd1b340aa3fde080600de39d39fcf9e30ab2` | Attested performance and equity roots |
| DisputeResolution | `0x6c574af1be5669c81145a40fedba303223a8f36d` | Disputes, bonds and rulings |
| ReputationRegistry | `0x08f5220e77bdf2f9ec13a12a5162faa747e2321c` | Ratings and reputation records |
| RulesetRegistry | `0xcd261c64d65e2abeb3b14df6f7f94745a82c1b94` | Canonical rulesets addressed by hash |
| SponsorVault | `0x1caa6fffedc20472e7e34be9eff52b7a3b269ed9` | Sponsor-funded prize pools |
| TreasuryController | `0x922278ba76b38b6fe523b98d7f8df36184d26243` | Protocol treasury and payouts |
| EmergencyPauseController | `0x5bbf06fa71d48f6f578e7306c0c5ddd93c424745` | Guardian pause switches |
| SeasonManager | `0x568639dae51a0f3d11fde09b8c2adc536246d25d` | Season metadata and attested points roots |
| TournamentRegistry | `0x6a548760f80c5a1a591f13de5fa5be1d24441644` | Tournament creation, brackets and finalization |
| TournamentEscrow | `0xa0d777e59cf7688d66ab8772e44e12d12e24fb6b` | Tournament entry stakes, placement payouts and refunds |
| TestnetStakeToken (tUSDC) | `0x7d075a0616afe52dc98b4047198afe12d626f459` | 6-decimal test stake token |
| TestnetFaucet | `0xa01794af74d32fa927490f69f92f5e1061649e15` | tUSDC drip with a 24-hour per-address cooldown |

## Elysium ecosystem contracts

Published in the Elysium docs ([contract addresses](https://elysium.kinetiq.xyz/docs/contract-addresses)). Bytecode checked against both Elysium RPCs on 2026-12-18 (`0x` means absent, non-empty code means deployed):

| Contract | Address | Testnet 99801 | Mainnet 99901 |
|---|---|---|---|
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | Present (canonical) | Present (canonical) |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | Present (canonical) | Present (canonical) |
| CreateX | `0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed` | Present (canonical) | Present (canonical) |
| Safe 1.3.0 GnosisSafeL2 | `0x3E5c63644E683549055b9Be8653de26E0B4CD36E` | Present (canonical) | Present (canonical) |
| Safe proxy factory | `0xa6B71E26C5e0845f74c812102Ca7114b6a896AB2` | Present (canonical) | Present (canonical) |
| Disperse | `0xd15fE25eD0Dba12fE05e7029C88b10C25e8880E3` | Absent | Present |
| USDC | `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65` | Absent | Present |
| WHYPE | `0xbA876237B0F021A6c6D852d6c26E107997cC5E81` | Absent | Present |
| Gateway router | `0x61EbbC3A29f1970aF2Ce862bA9c5364832E14d17` | Absent | Present |

The bridge contracts on HyperEVM are in the docs table; ELYSIUM links to them rather than duplicating the list in code.

ELYSIUM does not depend on the bridge or the mainnet tokens at runtime: arena stakes use tUSDC on testnet and HyperCore trading uses the trader's own HyperCore USDC margin. The canonical Multicall3, Permit2 and Safe deployments are available if a future flow needs batched reads, permit approvals or treasury custody.

## Bridging funds to Elysium

From the [token bridging docs](https://elysium.kinetiq.xyz/docs/token-bridging-on-elysium):

| Route | Direction | Mechanism |
|---|---|---|
| Native HYPE | HyperEVM ↔ Elysium | Native value both ways, no wrapper or token contract |
| Canonical bridge | HyperEVM → Elysium | Lock on HyperEVM, mint a 1:1 representation on Elysium |
| Mirror bridge | Elysium → HyperEVM | Lock on Elysium, mint a 1:1 mirror on HyperEVM (one-time two-transaction setup) |
| Core linkage | HyperEVM ↔ HyperCore | Deposit-wallet escrow credited by HyperCore |

Fee-on-transfer and rebasing tokens are not supported. Bridged funds and withdrawals follow the rollup's optimistic challenge period (about 24 hours on mainnet); plan funding accordingly.

## HyperCore read and write adapters

`El1ReadProvider` is probe-gated: it reads `var/probes/el1read.json` and fails closed unless the official quickstart ABI has been verified. No EL1Read quickstart is published today (`/docs/el1read` redirects to the overview), so the provider has no generated adapter and the market service uses the explicitly labelled HyperCore testnet Info API for the venue plane. Calldata is never guessed.

## HyperCore write lane

The [HyperCore trading docs](https://elysium.kinetiq.xyz/docs/trading-on-hypercore-from-elysium) describe the `ElysiumCoreWriter` predeploy and the keeper lane for driving HyperCore orders from Elysium contracts through a trade-only agent. It ships in an ArbOS network upgrade about four weeks after mainnet, so it is not integrated yet: there is no deployed address or interface to call. ELYSIUM reads HyperCore today (`HyperCoreInfoProvider`) and keeps the write lane unimplemented until the predeploy is live.

## Operational guidance

- Keep admin and treasury keys behind a Safe multisig rather than a single EOA.
- Always check an address against the docs before approving a token or sending funds; look-alike tokens exist.
- Grant the narrowest role for each signer (attestor signs settlements, distributor releases escrow, admin only manages roles).
