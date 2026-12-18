import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'packages', 'contracts', 'out');

const names = [
  ['EmergencyPauseController', 'EmergencyPauseController'],
  ['TreasuryController', 'TreasuryController'],
  ['RulesetRegistry', 'RulesetRegistry'],
  ['CompetitionEscrow', 'CompetitionEscrow'],
  ['EntryManager', 'EntryManager'],
  ['PrizeDistribution', 'PrizeDistribution'],
  ['EvidenceCommitment', 'EvidenceCommitment'],
  ['PerformanceAttestation', 'PerformanceAttestation'],
  ['SponsorVault', 'SponsorVault'],
  ['DuelRegistry', 'DuelRegistry'],
  ['SettlementEngine', 'SettlementEngine'],
  ['DisputeResolution', 'DisputeResolution'],
  ['ReputationRegistry', 'ReputationRegistry'],
  ['SeasonManager', 'SeasonManager'],
  ['TournamentRegistry', 'TournamentRegistry'],
  ['TournamentEscrow', 'TournamentEscrow'],
  ['ElysiumCompetitionFactory', 'ElysiumCompetitionFactory'],
  ['TestnetStakeToken', 'TestnetStakeToken'],
  ['TestnetFaucet', 'TestnetFaucet'],
];

const abis = {};
for (const [name, dir] of names) {
  const file = path.join(outDir, `${dir}.sol`, `${name}.json`);
  const artifact = JSON.parse(readFileSync(file, 'utf8'));
  abis[name] = artifact.abi;
}
const text = `// AUTO-GENERATED from Foundry artifacts by scripts/export-abis.mjs. Do not edit by hand.\nimport type { Abi } from 'viem';\n\nexport const ABIS = ${JSON.stringify(abis, null, 2)} as const satisfies Record<string, Abi>;\n\nexport type ContractName = keyof typeof ABIS;\n`;
const target = path.join(root, 'packages', 'chain', 'src', 'abis.generated.ts');
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, text);
console.log(`Wrote ${target} (${text.length} bytes)`);
