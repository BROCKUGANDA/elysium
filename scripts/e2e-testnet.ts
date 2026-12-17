import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseAbi,
  type Abi,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), override: false });

const API = process.env.TESTNET_API_URL || 'https://elysium-api.aiazimara.com';
const RPC = process.env.ELYSIUM_TESTNET_RPC_URL;
if (!RPC) throw new Error('ELYSIUM_TESTNET_RPC_URL is required');
const chain = defineChain({
  id: 99801,
  name: 'Elysium Testnet',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const deployment = JSON.parse(readFileSync(path.join(root, 'deployments', '99801.json'), 'utf8')) as {
  contracts: Record<string, { address: Address }>;
};
const abi = (name: string): Abi => {
  const artifactPath = path.join(root, 'packages', 'contracts', 'out', `${name}.sol`, `${name}.json`);
  return (JSON.parse(readFileSync(artifactPath, 'utf8')) as { abi: Abi }).abi;
};
const erc20Abi = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address account) view returns (uint256)',
]);
const faucetAbi = abi('TestnetFaucet');

interface ApiClientState { cookie: string; csrf: string }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function api<T>(pathName: string, options: { method?: string; body?: unknown; client?: ApiClientState } = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.client?.cookie) headers.cookie = options.client.cookie;
  if (options.client?.csrf && options.method && options.method !== 'GET') headers['x-elysium-csrf'] = options.client.csrf;
  const res = await fetch(`${API}${pathName}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error(`Non-JSON ${res.status} from ${pathName}: ${text.slice(0, 300)}`); }
  if (!res.ok) throw new Error(`API ${res.status} ${pathName}: ${JSON.stringify(json).slice(0, 700)}`);
  return json as T;
}

async function login(privateKey: Hex): Promise<{ address: Address; client: ApiClientState; account: ReturnType<typeof privateKeyToAccount> }> {
  const account = privateKeyToAccount(privateKey);
  const state: ApiClientState = { cookie: '', csrf: '' };
  const nonce = await api<{ data: { message: string } }>(`/api/v1/auth/nonce?address=${account.address}&chainId=99801`);
  const signature = await account.signMessage({ message: nonce.data.message });
  const res = await fetch(`${API}/api/v1/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: nonce.data.message, signature }),
  });
  const json = (await res.json()) as { data?: { csrfToken: string } };
  if (!res.ok || !json.data) throw new Error(`verify failed: ${JSON.stringify(json)}`);
  state.cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  state.csrf = json.data.csrfToken;
  const me = await fetch(`${API}/api/v1/auth/me`, { headers: { cookie: state.cookie } });
  if (!me.ok) throw new Error(`session not accepted: ${me.status}`);
  return { address: account.address, client: state, account };
}

async function waitFor<T>(label: string, fn: () => Promise<T | null>, timeoutMs: number, intervalMs = 3000): Promise<T> {
  const start = Date.now();
  let last = '';
  while (Date.now() - start < timeoutMs) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (error: unknown) {
      last = error instanceof Error ? error.message : String(error);
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for ${label}${last ? `: ${last}` : ''}`);
}

async function main(): Promise<void> {
  const aliceKey = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as Hex;
  const bobKey = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80' as Hex;
  const keeperKey = process.env.DEPLOYER_PRIVATE_KEY as Hex;
  const keeper = privateKeyToAccount(keeperKey);
  const keeperWallet = createWalletClient({ account: keeper, chain, transport: http(RPC) });
  const alice = await login(aliceKey);
  const bob = await login(bobKey);
  console.log(`Signed in: alice=${alice.address} bob=${bob.address}`);

  // Fund participants for gas from the deployer, if needed.
  for (const target of [alice.address, bob.address]) {
    const balance = await publicClient.getBalance({ address: target });
    if (balance < 400_000_000_000_000n) {
      const hash = await keeperWallet.sendTransaction({ to: target, value: 600_000_000_000_000n });
      await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
      console.log(`Funded gas for ${target}`);
    }
  }

  // Fund both participants with testnet stake tokens from the deployed faucet.
  for (const target of [alice.address, bob.address]) {
    const balance = await publicClient.readContract({ address: deployment.contracts.TestnetStakeToken!.address, abi: erc20Abi, functionName: 'balanceOf', args: [target] });
    if (balance >= 10_000_000n) continue;
    const hash = await keeperWallet.writeContract({ address: deployment.contracts.TestnetFaucet!.address, abi: faucetAbi, functionName: 'claimFor', args: [target] });
    await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
    console.log(`Faucet funded ${target}`);
  }

  for (const user of [alice, bob]) {
    await api('/api/v1/users/me/eligibility', { method: 'POST', client: user.client, body: { ageConfirmed: true, country: 'US' } });
    const nonce = await api<{ data: { message: string } }>(`/api/v1/auth/nonce?address=${user.address}&chainId=99801&purpose=ACCOUNT_LINK`);
    const signature = await user.account.signMessage({ message: nonce.data.message });
    await api('/api/v1/accounts/hypercore/verify', {
      method: 'POST',
      client: user.client,
      body: { address: user.address, message: nonce.data.message, signature },
    });
    console.log(`HyperCore account linked for ${user.address}`);
  }

  const block = await publicClient.getBlock({ blockTag: 'latest' });
  const startsAt = new Date((Number(block.timestamp) + 330) * 1000).toISOString();
  const draft = await api<{ data: { competition: { id: string }; rulesetHash: string } }>('/api/v1/competitions/drafts', {
    method: 'POST',
    client: alice.client,
    body: {
      title: 'Testnet Duel · Opening Bell',
      description: 'Live duel on Elysium testnet',
      visibility: 'PUBLIC',
      allowedAssets: ['BTC'],
      durationSeconds: 300,
      registrationWindowSeconds: 180,
      startsAt,
      entryAmountBaseUnits: '10000000',
      scoringMode: 'PURE_PNL',
      leverageCap: 5,
      maxDrawdownPct: '20',
      maxPositionNotionalPct: '100',
      externalCapitalPolicy: 'DISQUALIFY',
      disputeWindowSeconds: 60,
      protocolFeeBps: 500,
    },
  });
  const compId = draft.data.competition.id;
  console.log(`Draft ${compId} ruleset=${draft.data.rulesetHash.slice(0, 18)}… startsAt=${startsAt}`);

  const aliceWallet = createWalletClient({ account: alice.account, chain, transport: http(RPC) });
  const bobWallet = createWalletClient({ account: bob.account, chain, transport: http(RPC) });

  const publish = await api<{ data: { plan: { to: Address; data: Hex; approval?: { token: Address; spender: Address; amount: string } } } }>(`/api/v1/competitions/${compId}/publish`, { method: 'POST', client: alice.client });
  if (publish.data.plan.approval) {
    const h = await aliceWallet.writeContract({ address: publish.data.plan.approval.token, abi: erc20Abi, functionName: 'approve', args: [publish.data.plan.approval.spender, BigInt(publish.data.plan.approval.amount)] });
    await publicClient.waitForTransactionReceipt({ hash: h, timeout: 120_000 });
  }
  const publishHash = await aliceWallet.sendTransaction({ to: publish.data.plan.to, data: publish.data.plan.data });
  const publishReceipt = await publicClient.waitForTransactionReceipt({ hash: publishHash, timeout: 120_000 });
  if (publishReceipt.status !== 'success') throw new Error('publish reverted');
  console.log(`Published ${publishHash}`);

  await waitFor('REGISTRATION', async () => {
    const res = await api<{ data: { status: string } }>(`/api/v1/competitions/${compId}`);
    return res.data.status === 'REGISTRATION' ? res.data : null;
  }, 90_000);

  const join = await api<{ data: { plan: { to: Address; data: Hex; approval?: { token: Address; spender: Address; amount: string } } } }>(`/api/v1/competitions/${compId}/join-plan`, { method: 'POST', client: bob.client });
  if (join.data.plan.approval) {
    const h = await bobWallet.writeContract({ address: join.data.plan.approval.token, abi: erc20Abi, functionName: 'approve', args: [join.data.plan.approval.spender, BigInt(join.data.plan.approval.amount)] });
    await publicClient.waitForTransactionReceipt({ hash: h, timeout: 120_000 });
  }
  const joinHash = await bobWallet.sendTransaction({ to: join.data.plan.to, data: join.data.plan.data });
  const joinReceipt = await publicClient.waitForTransactionReceipt({ hash: joinHash, timeout: 120_000 });
  if (joinReceipt.status !== 'success') throw new Error('join reverted');
  console.log(`Joined ${joinHash}`);

  await waitFor('READY', async () => {
    const res = await api<{ data: { status: string } }>(`/api/v1/competitions/${compId}`);
    return res.data.status === 'READY' ? res.data : null;
  }, 90_000);
  console.log('READY. Waiting for the scheduled start…');

  await waitFor('ACTIVE', async () => {
    const res = await api<{ data: { status: string } }>(`/api/v1/competitions/${compId}`);
    return res.data.status === 'ACTIVE' ? res.data : null;
  }, 420_000);
  console.log('ACTIVE. Waiting 5 minutes for the trading window…');

  await waitFor('DISPUTE_WINDOW', async () => {
    const res = await api<{ data: { status: string; settlementStatus: string | null; settleBlockers: string[] } }>(`/api/v1/competitions/${compId}`);
    if (res.data.status === 'SETTLING' && res.data.settlementStatus === 'BLOCKED' && res.data.settleBlockers.length) {
      throw new Error(`settlement blocked: ${res.data.settleBlockers.join(', ')}`);
    }
    return res.data.status === 'DISPUTE_WINDOW' ? res.data : null;
  }, 480_000, 5000);
  console.log('DISPUTE_WINDOW reached; waiting for finalization…');

  const finalized = await waitFor('FINALIZED', async () => {
    const res = await api<{ data: { status: string; onchainId: string | null; evidenceHash: string | null; participants: Array<{ handle: string; netReturnPct: string; rank: number; status: string }> } }>(`/api/v1/competitions/${compId}`);
    return res.data.status === 'FINALIZED' ? res.data : null;
  }, 240_000, 5000);
  console.log(`FINALIZED onchainId=${finalized.onchainId} evidence=${finalized.evidenceHash}`);
  console.log(JSON.stringify(finalized.participants));

  for (const user of [alice, bob]) {
    const rewards = await api<{ data: Array<{ id: string; amountBaseUnits: string; status: string }> }>('/api/v1/rewards', { client: user.client });
    const claimable = rewards.data.filter((r) => r.status === 'CLAIMABLE' || r.status === 'PENDING');
    console.log(`${user.address} claimable rewards: ${JSON.stringify(claimable)}`);
    if (!claimable.length) continue;
    const token = deployment.contracts.TestnetStakeToken!.address;
    const wallet = createWalletClient({ account: user.account, chain, transport: http(RPC) });
    const before = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [user.address] });
    const h = await wallet.writeContract({ address: deployment.contracts.PrizeDistribution!.address, abi: abi('PrizeDistribution'), functionName: 'claim', args: [BigInt(finalized.onchainId!)] });
    await publicClient.waitForTransactionReceipt({ hash: h, timeout: 120_000 });
    const after = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [user.address] });
    console.log(`Claimed ${user.address} tx=${h} delta=${after - before}`);
  }

  console.log(`TESTNET_DUEL_PASSED ${compId}`);
}

main().catch((error) => {
  console.error('TESTNET_DUEL_FAILED', error instanceof Error ? error.message : error);
  process.exit(1);
});
