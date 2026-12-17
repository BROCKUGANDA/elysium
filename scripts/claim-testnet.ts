import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createPublicClient, createWalletClient, defineChain, http, parseAbi, type Abi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), override: false });

const API = process.env.TESTNET_API_URL || 'https://elysium-api.aiazimara.com';
const RPC = process.env.ELYSIUM_TESTNET_RPC_URL;
if (!RPC) throw new Error('ELYSIUM_TESTNET_RPC_URL is required');
const competitionId = process.argv[2];
if (!competitionId) throw new Error('Usage: tsx scripts/claim-testnet.ts <competitionId>');
const chain = defineChain({ id: 99801, name: 'Elysium Testnet', nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const deployment = JSON.parse(readFileSync(path.join(root, 'deployments', '99801.json'), 'utf8')) as { contracts: Record<string, { address: Address }> };
const artifact = (name: string): Abi => (JSON.parse(readFileSync(path.join(root, 'packages', 'contracts', 'out', `${name}.sol`, `${name}.json`), 'utf8')) as { abi: Abi }).abi;
const erc20Abi = parseAbi(['function balanceOf(address account) view returns (uint256)']);

const keys: Hex[] = [
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
];

async function login(key: Hex) {
  const account = privateKeyToAccount(key);
  const nonce = await fetch(`${API}/api/v1/auth/nonce?address=${account.address}&chainId=99801`).then((r) => r.json()) as { data: { message: string } };
  const signature = await account.signMessage({ message: nonce.data.message });
  const res = await fetch(`${API}/api/v1/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: nonce.data.message, signature }) });
  const json = await res.json() as { data?: { csrfToken: string } };
  if (!res.ok || !json.data) throw new Error(`login failed: ${JSON.stringify(json)}`);
  return { account, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), csrf: json.data.csrfToken };
}

async function main(): Promise<void> {
  const comp = await fetch(`${API}/api/v1/competitions/${competitionId}`).then((r) => r.json()) as { data: { onchainId: string; status: string; evidenceHash: string | null; participants: Array<{ handle: string; netReturnPct: string; rank: number; status: string }> } };
  console.log('competition', comp.data.status, 'onchainId', comp.data.onchainId, 'evidence', comp.data.evidenceHash);
  console.log('participants', JSON.stringify(comp.data.participants));
  const onchainId = BigInt(comp.data.onchainId);
  for (const key of keys) {
    const user = await login(key);
    const rewards = await fetch(`${API}/api/v1/rewards`, { headers: { cookie: user.cookie } }).then((r) => r.json()) as { data: Array<{ id: string; competitionId: string; kind: string; amountBaseUnits: string; status: string; claimTxHash: string | null }> };
    const mine = rewards.data.filter((r) => r.competitionId === competitionId);
    console.log(user.account.address, JSON.stringify(mine));
    if (!mine.some((r) => r.status === 'CLAIMABLE' || r.status === 'PENDING')) continue;
    const token = deployment.contracts.TestnetStakeToken!.address;
    const before = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [user.account.address] });
    const wallet = createWalletClient({ account: user.account, chain, transport: http(RPC) });
    const hash = await wallet.writeContract({ address: deployment.contracts.PrizeDistribution!.address, abi: artifact('PrizeDistribution'), functionName: 'claim', args: [onchainId] });
    await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
    const after = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [user.account.address] });
    console.log(`claimed ${user.account.address} tx=${hash} delta=${after - before}`);
  }
}

main().catch((error) => { console.error('CLAIM_FAILED', error instanceof Error ? error.message : error); process.exit(1); });
