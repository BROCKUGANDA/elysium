import {
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { abiFor, chainForId, contractAddress, type ChainDeployment } from '@elysium/chain';
import { loadConfig } from '../config.js';
import { ElysiumHttpException } from './http.js';

export interface ChainClients {
  publicClient: PublicClient;
  walletClient: WalletClient;
  account: Address;
  deployment: ChainDeployment;
}

export function requireDeployment(): ChainDeployment {
  const config = loadConfig();
  if (!config.deployment) {
    throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', `Contracts are not deployed on chain ${config.chainId}`);
  }
  return config.deployment;
}

export function createChainClients(useDeployerKey = false): ChainClients {
  const config = loadConfig();
  const deployment = requireDeployment();
  const key = useDeployerKey ? config.deployerPrivateKey || config.attestorPrivateKey : config.attestorPrivateKey || config.deployerPrivateKey;
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new ElysiumHttpException(503, 'RPC_UNAVAILABLE', 'ATTESTOR_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY is required for worker transactions');
  }
  const account = privateKeyToAccount(key as Hex);
  const chain = chainForId(config.chainId);
  const rpcTransports = [config.rpcUrl, ...config.fallbackRpcs].map((url) => http(url, { timeout: 30_000 }));
  const transport = rpcTransports.length > 1 ? fallback(rpcTransports, { rank: false }) : rpcTransports[0]!;
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ account, chain, transport });
  return { publicClient, walletClient, account: account.address, deployment };
}

export function createAdminChainClients(): ChainClients {
  return createChainClients(true);
}

export async function waitForSuccess(publicClient: PublicClient, hash: Hex): Promise<TransactionReceipt> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 300, timeout: 60_000 });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
  return receipt;
}

export async function sendContractTx(
  clients: ChainClients,
  contractName: string,
  functionName: string,
  args: readonly unknown[],
): Promise<{ hash: Hex; receipt: TransactionReceipt }> {
  const address = contractAddress(clients.deployment, contractName);
  if (!address) throw new Error(`Contract ${contractName} missing from deployment`);
  const abi: Abi = abiFor(contractName as Parameters<typeof abiFor>[0]);
  const hash = await clients.walletClient.writeContract({
    address: address as Address,
    abi,
    functionName,
    args,
    account: clients.walletClient.account!,
    chain: clients.walletClient.chain ?? null,
  } as Parameters<WalletClient['writeContract']>[0]);
  const receipt = await waitForSuccess(clients.publicClient, hash);
  return { hash, receipt };
}

export async function readContractValue<T>(
  clients: ChainClients,
  contractName: string,
  functionName: string,
  args: readonly unknown[] = [],
): Promise<T> {
  const address = contractAddress(clients.deployment, contractName);
  if (!address) throw new Error(`Contract ${contractName} missing from deployment`);
  const abi: Abi = abiFor(contractName as Parameters<typeof abiFor>[0]);
  const result = await clients.publicClient.readContract({
    address: address as Address,
    abi,
    functionName,
    args,
  } as Parameters<PublicClient['readContract']>[0]);
  return result as unknown as T;
}

export interface OnchainDuel {
  id: bigint;
  clientRef: Hex;
  creator: Address;
  opponent: Address;
  rulesetHash: Hex;
  token: Address;
  entryAmount: bigint;
  registrationStartsAt: bigint;
  registrationEndsAt: bigint;
  startsAt: bigint;
  endedAt: bigint;
  disputeWindowSeconds: number;
  state: number;
  disputeEndsAt: bigint;
  disputeOpen: boolean;
  upheldEarly: boolean;
  overturned: boolean;
  resultHash: Hex;
  evidenceHash: Hex;
  merkleRoot: Hex;
  payoutHash: Hex;
}

export async function readDuel(clients: ChainClients, onchainId: string | bigint): Promise<OnchainDuel> {
  const raw = await readContractValue<OnchainDuel>(clients, 'DuelRegistry', 'getDuel', [BigInt(onchainId)]);
  return raw;
}
