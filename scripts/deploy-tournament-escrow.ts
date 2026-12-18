/**
 * Targeted deploy of TournamentEscrow on an existing deployment, without
 * redeploying the rest of the protocol.
 *
 *   pnpm tsx scripts/deploy-tournament-escrow.ts [chainId]
 *
 * Idempotent: skips the deploy when the deployment already lists the contract,
 * and always (re)grants DISTRIBUTION_ROLE to the attestor and approves the stake token.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createPublicClient, createWalletClient, defineChain, http, keccak256, toHex, formatEther, type Abi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(ROOT, '.env'), override: false });

interface DeploymentEntry {
  address: Address;
  blockNumber: number;
  txHash: Hex;
}

interface DeploymentFile {
  chainId: number;
  rpcUrl: string;
  deployer: Address;
  attestor: Address;
  contracts: Record<string, DeploymentEntry>;
  [key: string]: unknown;
}

function artifact(): { abi: Abi; bytecode: Hex } {
  const file = path.join(ROOT, 'packages', 'contracts', 'out', 'TournamentEscrow.sol', 'TournamentEscrow.json');
  if (!existsSync(file)) throw new Error(`Missing artifact ${file}. Run pnpm contracts:build first.`);
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof raw !== 'object' || raw === null) throw new Error(`Invalid artifact ${file}`);
  const record = raw as { abi?: unknown; bytecode?: unknown };
  const bytecode = typeof record.bytecode === 'object' && record.bytecode !== null ? (record.bytecode as { object?: unknown }).object : record.bytecode;
  if (!Array.isArray(record.abi) || typeof bytecode !== 'string' || !/^0x[0-9a-fA-F]+$/.test(bytecode)) {
    throw new Error(`Artifact missing abi/bytecode: ${file}`);
  }
  return { abi: record.abi as Abi, bytecode: bytecode as Hex };
}

async function main(): Promise<void> {
  const chainId = Number(process.argv[2] ?? 99801);
  const deploymentPath = path.join(ROOT, 'deployments', `${chainId}.json`);
  if (!existsSync(deploymentPath)) throw new Error(`No deployment at ${deploymentPath}`);
  const deployment = JSON.parse(readFileSync(deploymentPath, 'utf8')) as DeploymentFile;
  if (deployment.chainId !== chainId) throw new Error(`Deployment chainId ${deployment.chainId} does not match ${chainId}`);

  const privateKey = (process.env.DEPLOYER_PRIVATE_KEY ?? '') as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new Error('DEPLOYER_PRIVATE_KEY is required');
  const account = privateKeyToAccount(privateKey);
  const chain = defineChain({
    id: chainId,
    name: chainId === 99801 ? 'Elysium Testnet' : 'Elysium',
    nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
    rpcUrls: { default: { http: [deployment.rpcUrl] } },
  });
  const transport = http(deployment.rpcUrl, { timeout: 30_000 });
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ account, chain, transport });
  const balance = await publicClient.getBalance({ address: account.address });
  console.log(`Deployer ${account.address} · ${formatEther(balance)} HYPE on chain ${chainId}`);
  if (balance < 3_000_000_000_000_000n) throw new Error('Deployer needs at least 0.003 HYPE from https://elysium.kinetiq.xyz/testnet-faucet');

  const { abi, bytecode } = artifact();
  const stakeToken = deployment.contracts.TestnetStakeToken?.address;
  if (!stakeToken) throw new Error('TestnetStakeToken missing from the deployment');

  let escrow = deployment.contracts.TournamentEscrow;
  if (!escrow) {
    const hash = await walletClient.deployContract({ abi, bytecode, args: [account.address], account, chain });
    const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 400, timeout: 120_000 });
    if (!receipt.contractAddress) throw new Error('TournamentEscrow deploy produced no address');
    escrow = { address: receipt.contractAddress, blockNumber: Number(receipt.blockNumber), txHash: hash };
    deployment.contracts.TournamentEscrow = escrow;
    writeFileSync(deploymentPath, `${JSON.stringify(deployment, null, 2)}\n`);
    console.log(`TournamentEscrow deployed at ${escrow.address} (block ${escrow.blockNumber})`);
  } else {
    console.log(`TournamentEscrow already deployed at ${escrow.address}`);
  }

  const send = async (functionName: string, args: readonly unknown[], label: string) => {
    const hash = await walletClient.writeContract({ address: escrow.address, abi, functionName, args, account, chain } as Parameters<typeof walletClient.writeContract>[0]);
    const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 400, timeout: 120_000 });
    if (receipt.status !== 'success') throw new Error(`${label} reverted: ${hash}`);
    console.log(`${label}: ${hash}`);
  };

  await send('grantRole', [keccak256(toHex('DISTRIBUTION_ROLE')), deployment.attestor], `DISTRIBUTION_ROLE -> attestor ${deployment.attestor}`);
  await send('setTokenApproved', [stakeToken, true], `Approved stake token ${stakeToken}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
