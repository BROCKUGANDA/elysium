import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  keccak256,
  toBytes,
  formatEther,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
  type Chain,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env'), override: false });

type Target = 'local' | 'testnet';

interface Artifact {
  abi: Abi;
  bytecode: Hex;
}

interface DeployedContract {
  address: Address;
  blockNumber: number;
  txHash: Hex;
}

function artifact(file: string, contract: string): Artifact {
  const filePath = path.join(ROOT, 'packages', 'contracts', 'out', `${file}.sol`, `${contract}.json`);
  if (!existsSync(filePath)) throw new Error(`Missing artifact ${filePath}. Run pnpm contracts:build first.`);
  const raw: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
  if (typeof raw !== 'object' || raw === null) throw new Error(`Invalid artifact ${filePath}`);
  const record = raw as { abi?: unknown; bytecode?: unknown };
  let bytecode = '';
  if (typeof record.bytecode === 'string') bytecode = record.bytecode;
  else if (typeof record.bytecode === 'object' && record.bytecode !== null) {
    const obj = record.bytecode as { object?: unknown };
    if (typeof obj.object === 'string') bytecode = obj.object;
  }
  if (!Array.isArray(record.abi) || !/^0x[0-9a-fA-F]+$/.test(bytecode)) {
    throw new Error(`Artifact missing abi/bytecode: ${filePath}`);
  }
  return { abi: record.abi as Abi, bytecode: bytecode as Hex };
}

const SPECS: Record<string, { file: string; contract: string }> = {
  EmergencyPauseController: { file: 'EmergencyPauseController', contract: 'EmergencyPauseController' },
  TreasuryController: { file: 'TreasuryController', contract: 'TreasuryController' },
  RulesetRegistry: { file: 'RulesetRegistry', contract: 'RulesetRegistry' },
  CompetitionEscrow: { file: 'CompetitionEscrow', contract: 'CompetitionEscrow' },
  EntryManager: { file: 'EntryManager', contract: 'EntryManager' },
  PrizeDistribution: { file: 'PrizeDistribution', contract: 'PrizeDistribution' },
  EvidenceCommitment: { file: 'EvidenceCommitment', contract: 'EvidenceCommitment' },
  PerformanceAttestation: { file: 'PerformanceAttestation', contract: 'PerformanceAttestation' },
  SponsorVault: { file: 'SponsorVault', contract: 'SponsorVault' },
  DuelRegistry: { file: 'DuelRegistry', contract: 'DuelRegistry' },
  SettlementEngine: { file: 'SettlementEngine', contract: 'SettlementEngine' },
  DisputeResolution: { file: 'DisputeResolution', contract: 'DisputeResolution' },
  ReputationRegistry: { file: 'ReputationRegistry', contract: 'ReputationRegistry' },
  SeasonManager: { file: 'SeasonManager', contract: 'SeasonManager' },
  TournamentRegistry: { file: 'TournamentRegistry', contract: 'TournamentRegistry' },
  ElysiumCompetitionFactory: { file: 'ElysiumCompetitionFactory', contract: 'ElysiumCompetitionFactory' },
  TestnetStakeToken: { file: 'TestnetStakeToken', contract: 'TestnetStakeToken' },
  TestnetFaucet: { file: 'TestnetFaucet', contract: 'TestnetFaucet' },
};

function getArtifact(name: string): Artifact {
  const spec = SPECS[name];
  if (!spec) throw new Error(`No artifact spec for ${name}`);
  return artifact(spec.file, spec.contract);
}

async function main(): Promise<void> {
  const target = (process.argv[2] || 'local') as Target;
  if (target !== 'local' && target !== 'testnet') throw new Error('Usage: deploy.ts local|testnet');
  const rpcUrl = target === 'local' ? process.env.ELYSIUM_RPC_URL || 'http://127.0.0.1:8545' : process.env.ELYSIUM_RPC_URL || 'https://testnet-rpc.elysium.kinetiq.xyz';
  const expectedChainId = target === 'local' ? 31337 : 99801;
  const privateKey = (target === 'local' ? process.env.DEPLOYER_PRIVATE_KEY || '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' : process.env.DEPLOYER_PRIVATE_KEY || '') as Hex;
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error(target === 'testnet' ? 'DEPLOYER_PRIVATE_KEY is required for testnet deployment.' : 'Invalid DEPLOYER_PRIVATE_KEY');
  }
  const account = privateKeyToAccount(privateKey);
  const chain: Chain = defineChain({
    id: expectedChainId,
    name: target === 'local' ? 'Anvil Local' : 'Elysium Testnet',
    nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
  const transport = http(rpcUrl, { timeout: 30_000 });
  const publicClient: PublicClient = createPublicClient({ chain, transport });
  const walletClient: WalletClient = createWalletClient({ account, chain, transport });

  const chainId = await publicClient.getChainId();
  if (chainId !== expectedChainId) throw new Error(`RPC chain ID ${chainId} does not match expected ${expectedChainId}`);
  const balance = await publicClient.getBalance({ address: account.address });
  // The local 18-contract deployment used ~16.2M gas; at 0.1 gwei that is
  // ~0.0017 HYPE. Require 0.003 HYPE so there is headroom for price changes.
  if (target === 'testnet' && balance < 3_000_000_000_000_000n) {
    throw new Error(
      `Deployer ${account.address} has ${formatEther(balance)} HYPE on Elysium testnet. Fund it from https://elysium.kinetiq.xyz/testnet-faucet and retry. No deployment file was written.`,
    );
  }

  const deployer = account.address;
  let nonce = await publicClient.getTransactionCount({ address: deployer, blockTag: 'pending' });
  const contracts: Record<string, DeployedContract> = {};

  async function deploy(name: string, args: readonly unknown[] = []): Promise<Address> {
    const art = getArtifact(name);
    const hash = await walletClient.deployContract({
      abi: art.abi,
      bytecode: art.bytecode,
      args,
      account,
      chain,
      nonce,
    });
    nonce += 1;
    const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 200, timeout: 60000 });
    if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error(`Deployment failed: ${name} tx=${hash}`);
    contracts[name] = {
      address: receipt.contractAddress,
      blockNumber: Number(receipt.blockNumber),
      txHash: hash,
    };
    console.log(`  deployed ${name.padEnd(28)} ${receipt.contractAddress} block=${receipt.blockNumber}`);
    return receipt.contractAddress;
  }

  const addr = (name: string): Address => {
    const c = contracts[name];
    if (!c) throw new Error(`Missing deployed contract ${name}`);
    return c.address;
  };

  async function grant(contractName: string, role: string, grantee: Address): Promise<void> {
    const art = getArtifact(contractName);
    const roleHash = keccak256(toBytes(role));
    const hash = await walletClient.writeContract({
      address: addr(contractName),
      abi: art.abi,
      functionName: 'grantRole',
      args: [roleHash, grantee],
      account,
      chain,
      nonce,
    });
    nonce += 1;
    const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 200, timeout: 60000 });
    if (receipt.status !== 'success') throw new Error(`grantRole failed: ${contractName}.${role} tx=${hash}`);
  }

  console.log(`Deploying ELYSIUM contracts to ${target} (chain ${chainId}) from ${deployer}`);
  const attestorInput = target === 'local' ? process.env.ATTESTOR_ADDRESSES || '0x90F79bf6EB2c4f870365E785982E1f101E93b906' : process.env.ATTESTOR_ADDRESSES || '';
  const attestor = attestorInput.split(',')[0]?.trim() as Address;
  if (!/^0x[0-9a-fA-F]{40}$/.test(attestor)) throw new Error('ATTESTOR_ADDRESSES is required');
  const treasuryRecipient = (process.env.TREASURY_ADDRESS || deployer) as Address;

  await deploy('EmergencyPauseController', [deployer]);
  await deploy('TreasuryController', [deployer, treasuryRecipient]);
  await deploy('RulesetRegistry', [deployer]);
  await deploy('CompetitionEscrow', [deployer]);
  await deploy('EntryManager', [deployer, addr('CompetitionEscrow')]);
  await deploy('PrizeDistribution', [deployer, addr('CompetitionEscrow')]);
  await deploy('EvidenceCommitment', [deployer]);
  await deploy('PerformanceAttestation', [deployer, [attestor], 1n]);
  await deploy('SponsorVault', [deployer, addr('CompetitionEscrow')]);
  await deploy('DuelRegistry', [deployer, addr('EntryManager'), addr('EmergencyPauseController')]);
  await deploy('SettlementEngine', [
    deployer,
    addr('DuelRegistry'),
    addr('EntryManager'),
    addr('SponsorVault'),
    addr('CompetitionEscrow'),
    addr('PrizeDistribution'),
    addr('EvidenceCommitment'),
    addr('PerformanceAttestation'),
    addr('EmergencyPauseController'),
    addr('TreasuryController'),
  ]);
  await deploy('DisputeResolution', [deployer, addr('DuelRegistry'), addr('EntryManager'), addr('SponsorVault')]);
  await deploy('ReputationRegistry', [deployer]);
  await deploy('SeasonManager', [deployer]);
  await deploy('TournamentRegistry', [deployer]);
  await deploy('ElysiumCompetitionFactory', [
    deployer,
    addr('DuelRegistry'),
    addr('TournamentRegistry'),
    addr('RulesetRegistry'),
    addr('EmergencyPauseController'),
  ]);
  await deploy('TestnetStakeToken', [deployer]);
  await deploy('TestnetFaucet', [deployer, addr('TestnetStakeToken'), 1000n * 10n ** 6n, 86_400n]);

  await grant('TreasuryController', 'ESCROW_ROLE', addr('CompetitionEscrow'));
  await grant('CompetitionEscrow', 'ENTRY_ROLE', addr('EntryManager'));
  await grant('CompetitionEscrow', 'SPONSOR_ROLE', addr('SponsorVault'));
  await grant('CompetitionEscrow', 'SETTLEMENT_ROLE', addr('SettlementEngine'));
  await grant('CompetitionEscrow', 'DISTRIBUTION_ROLE', addr('PrizeDistribution'));
  await grant('EntryManager', 'ENTRY_ROLE', addr('DuelRegistry'));
  await grant('EntryManager', 'ENTRY_ROLE', addr('TournamentRegistry'));
  await grant('PrizeDistribution', 'SETTLEMENT_ROLE', addr('SettlementEngine'));
  await grant('EvidenceCommitment', 'SETTLEMENT_ROLE', addr('SettlementEngine'));
  await grant('DuelRegistry', 'FACTORY_ROLE', addr('ElysiumCompetitionFactory'));
  await grant('DuelRegistry', 'SETTLEMENT_ROLE', addr('SettlementEngine'));
  await grant('DuelRegistry', 'DISPUTE_ROLE', addr('DisputeResolution'));
  await grant('RulesetRegistry', 'FACTORY_ROLE', addr('ElysiumCompetitionFactory'));
  await grant('TournamentRegistry', 'FACTORY_ROLE', addr('ElysiumCompetitionFactory'));
  await grant('TournamentRegistry', 'ATTESTOR_ROLE', attestor);
  await grant('TournamentRegistry', 'KEEPER_ROLE', attestor);
  await grant('SeasonManager', 'ATTESTOR_ROLE', attestor);
  await grant('ReputationRegistry', 'KEEPER_ROLE', attestor);
  await grant('TestnetStakeToken', 'MINTER_ROLE', addr('TestnetFaucet'));

  const deployment = {
    chainId,
    rpcUrl,
    deployer,
    attestor,
    treasuryRecipient,
    contracts,
    verified: false,
    deployedAt: new Date().toISOString(),
  };
  const deploymentsDir = path.join(ROOT, 'deployments');
  mkdirSync(deploymentsDir, { recursive: true });
  const outFile = path.join(deploymentsDir, `${chainId}.json`);
  writeFileSync(outFile, JSON.stringify(deployment, null, 2));
  console.log(`Deployment written to deployments/${chainId}.json`);
}

export async function deployTo(target: Target): Promise<void> {
  process.argv[2] = target;
  await main();
}

if (path.resolve(process.argv[1] ?? '') === path.resolve(__filename)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
