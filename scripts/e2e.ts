import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  defineChain,
  http,
  parseAbi,
  type Abi,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { verifyEvidencePackage } from '../packages/evidence/dist/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), override: false });
const API = process.env.API_URL || 'http://localhost:4000';
const RPC = process.env.ELYSIUM_RPC_URL || 'http://127.0.0.1:8545';
const chain = defineChain({
  id: 31337,
  name: 'Anvil Local',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const deployment = JSON.parse(readFileSync(path.join(root, 'deployments', '31337.json'), 'utf8')) as {
  contracts: Record<string, { address: Address }>;
};
const abi = (name: string): Abi => {
  const artifactPath = path.join(root, 'packages', 'contracts', 'out', `${name}.sol`, `${name}.json`);
  const artifact = JSON.parse(readFileSync(artifactPath, 'utf8')) as { abi: Abi };
  return artifact.abi;
};
const erc20Abi = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address account) view returns (uint256)',
]);
const faucetAbi = abi('TestnetFaucet');

interface ApiClientState {
  cookie: string;
  csrf: string;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function api<T>(
  pathName: string,
  options: { method?: string; body?: unknown; client?: ApiClientState } = {},
): Promise<T> {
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
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response ${res.status} from ${pathName}: ${text.slice(0, 300)}`);
  }
  if (!res.ok) {
    throw new Error(`API ${res.status} ${pathName}: ${JSON.stringify(json).slice(0, 600)}`);
  }
  return json as T;
}

async function login(privateKey: Hex): Promise<{ address: Address; client: ApiClientState; account: ReturnType<typeof privateKeyToAccount> }> {
  const account = privateKeyToAccount(privateKey);
  const address = account.address;
  const state: ApiClientState = { cookie: '', csrf: '' };
  const nonce = await api<{ data: { message: string } }>(`/api/v1/auth/nonce?address=${address}&chainId=31337`);
  const signature = await account.signMessage({ message: nonce.data.message });
  const res = await fetch(`${API}/api/v1/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: nonce.data.message, signature }),
  });
  const json = (await res.json()) as { data?: { csrfToken: string }; error?: unknown };
  if (!res.ok || !json.data) throw new Error(`verify failed: ${JSON.stringify(json)}`);
  const setCookies = res.headers.getSetCookie();
  state.cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
  state.csrf = json.data.csrfToken;
  return { address, client: state, account };
}

async function waitFor<T>(label: string, fn: () => Promise<T | null>, timeoutMs = 60_000, intervalMs = 1500): Promise<T> {
  const start = Date.now();
  let lastError = '';
  while (Date.now() - start < timeoutMs) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (error: unknown) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError}` : ''}`);
}

async function rpc<T>(method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: T; error?: { message?: string } };
  if (json.error) throw new Error(json.error.message ?? 'rpc error');
  return json.result as T;
}

async function main(): Promise<void> {
  const aliceKey = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as Hex;
  const bobKey = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a' as Hex;
  const keeperKey = (process.env.ATTESTOR_PRIVATE_KEY || '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6') as Hex;
  const keeper = privateKeyToAccount(keeperKey);
  const keeperWallet = createWalletClient({ account: keeper, chain, transport: http(RPC) });
  const alice = await login(aliceKey);
  const bob = await login(bobKey);
  console.log(`Signed in: alice=${alice.address} bob=${bob.address}`);

  // Allow testnet faucet to be triggered for both users by any funded account (skip if already funded).
  for (const target of [alice.address, bob.address]) {
    const balance = await publicClient.readContract({
      address: deployment.contracts.TestnetStakeToken!.address,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [target],
    });
    if (balance >= 100_000_000n) continue;
    try {
      const hash = await keeperWallet.writeContract({
        address: deployment.contracts.TestnetFaucet!.address,
        abi: faucetAbi,
        functionName: 'claimFor',
        args: [target],
      });
      await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 200, timeout: 60000 });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!/cooldown/i.test(msg)) throw error;
    }
  }
  console.log('Faucet funded (or already funded) for alice and bob.');

  for (const user of [alice, bob]) {
    await api('/api/v1/users/me/eligibility', { method: 'POST', client: user.client, body: { ageConfirmed: true, country: 'US' } });
  }
  const chainBlock = await publicClient.getBlock({ blockTag: 'pending' });
  const chainNowSec = Number(chainBlock.timestamp);
  const startsAt = new Date(Math.max(chainNowSec * 1000, Date.now()) + 300_000).toISOString();
  const draft = await api<{ data: { competition: { id: string }; rulesetHash: string; evaluations: unknown[] } }>('/api/v1/competitions/drafts', {
    method: 'POST',
    client: alice.client,
    body: {
      title: 'Opening Night Duel',
      description: 'Smoke test duel on local Anvil',
      visibility: 'PUBLIC',
      allowedAssets: ['BTC'],
      durationSeconds: 300,
      registrationWindowSeconds: 180,
      startsAt,
      entryAmountBaseUnits: '100000000',
      scoringMode: 'PURE_PNL',
      leverageCap: 5,
      maxDrawdownPct: '20',
      maxPositionNotionalPct: '100',
      externalCapitalPolicy: 'DISQUALIFY',
      disputeWindowSeconds: 600,
      protocolFeeBps: 500,
    },
  });
  const compId = draft.data.competition.id;
  console.log(`Draft created: ${compId} ruleset=${draft.data.rulesetHash}`);

  const aliceWallet = createWalletClient({ account: alice.account, chain, transport: http(RPC) });
  const bobWallet = createWalletClient({ account: bob.account, chain, transport: http(RPC) });

  const publish = await api<{ data: { plan: { to: Address; data: Hex; approval?: { token: Address; spender: Address; amount: string } } } }>(
    `/api/v1/competitions/${compId}/publish`,
    { method: 'POST', client: alice.client },
  );
  if (publish.data.plan.approval) {
    const approveHash = await aliceWallet.writeContract({
      address: publish.data.plan.approval.token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [publish.data.plan.approval.spender, BigInt(publish.data.plan.approval.amount)],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveHash, pollingInterval: 200, timeout: 60000 });
  }
  const publishHash = await aliceWallet.sendTransaction({ to: publish.data.plan.to, data: publish.data.plan.data });
  const publishReceipt = await publicClient.waitForTransactionReceipt({ hash: publishHash, pollingInterval: 200, timeout: 60000 });
  if (publishReceipt.status !== 'success') throw new Error('Publish transaction reverted');
  console.log(`Published tx=${publishHash} status=${publishReceipt.status}`);

  await waitFor('REGISTRATION state', async () => {
    const res = await api<{ data: { status: string; onchainId: string | null } }>(`/api/v1/competitions/${compId}`);
    return res.data.status === 'REGISTRATION' ? res.data : null;
  });
  console.log('Competition reached REGISTRATION.');

  const joinPlan = await api<{ data: { plan: { to: Address; data: Hex; approval?: { token: Address; spender: Address; amount: string } } } }>(
    `/api/v1/competitions/${compId}/join-plan`,
    { method: 'POST', client: bob.client },
  );
  if (joinPlan.data.plan.approval) {
    const approveHash = await bobWallet.writeContract({
      address: joinPlan.data.plan.approval.token,
      abi: erc20Abi,
      functionName: 'approve',
      args: [joinPlan.data.plan.approval.spender, BigInt(joinPlan.data.plan.approval.amount)],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveHash, pollingInterval: 200, timeout: 60000 });
  }
  const joinHash = await bobWallet.sendTransaction({ to: joinPlan.data.plan.to, data: joinPlan.data.plan.data });
  const joinReceipt = await publicClient.waitForTransactionReceipt({ hash: joinHash, pollingInterval: 200, timeout: 60000 });
  if (joinReceipt.status !== 'success') throw new Error('Join transaction reverted');
  console.log(`Joined tx=${joinHash} status=${joinReceipt.status}`);

  await waitFor('READY state', async () => {
    const res = await api<{ data: { status: string } }>(`/api/v1/competitions/${compId}`);
    return res.data.status === 'READY' ? res.data : null;
  });
  console.log('Competition reached READY.');

  // Time travel: start, relative to the actual chain head so pending-block drift cannot misalign the schedule.
  const headBeforeStart = await publicClient.getBlock({ blockTag: 'latest' });
  const startSec = Math.floor(Date.parse(startsAt) / 1000);
  const deltaToStart = Math.max(1, startSec - Number(headBeforeStart.timestamp) + 5);
  await rpc('evm_increaseTime', [deltaToStart]);
  await rpc('evm_mine', []);
  await waitFor('ACTIVE state', async () => {
    const res = await api<{ data: { status: string } }>(`/api/v1/competitions/${compId}`);
    return res.data.status === 'ACTIVE' ? res.data : null;
  }, 60_000);
  console.log('Competition ACTIVE.');

  // Time travel: end and settle.
  await rpc('evm_increaseTime', [310]);
  await rpc('evm_mine', []);
  await waitFor('DISPUTE_WINDOW state', async () => {
    const res = await api<{ data: { status: string; settlementStatus: string | null; settleBlockers: string[] } }>(`/api/v1/competitions/${compId}`);
    if (res.data.status === 'SETTLING' && res.data.settlementStatus === 'BLOCKED') {
      throw new Error(`Settlement blocked: ${res.data.settleBlockers.join(', ')}`);
    }
    return res.data.status === 'DISPUTE_WINDOW' ? res.data : null;
  }, 90_000);
  console.log('Settlement proposed; DISPUTE_WINDOW reached.');

  await rpc('evm_increaseTime', [610]);
  await rpc('evm_mine', []);
  const finalized = await waitFor('FINALIZED state', async () => {
    const res = await api<{ data: { status: string; onchainId: string | null; evidenceHash: string | null; participants: Array<{ userId: string; handle: string; netReturnPct: string | null; rank: number | null; status: string }> } }>(
      `/api/v1/competitions/${compId}`,
    );
    return res.data.status === 'FINALIZED' ? res.data : null;
  }, 90_000);
  console.log(`FINALIZED. evidence=${finalized.evidenceHash}`);
  console.log(JSON.stringify(finalized.participants.map((p) => ({ handle: p.handle, return: p.netReturnPct, rank: p.rank, status: p.status }))));

  const rewards = await api<{ data: Array<{ id: string; kind: string; amountBaseUnits: string; status: string; claimTxHash: string | null }> }>('/api/v1/rewards', { client: alice.client });
  const prize = rewards.data.find((r) => r.kind === 'PRIZE');
  if (!prize) throw new Error('No prize reward found for alice');
  console.log(`Alice prize: ${prize.amountBaseUnits} status=${prize.status}`);
  const before = await publicClient.readContract({
    address: deployment.contracts.TestnetStakeToken!.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [alice.address],
  });
  const prizeAbi = abi('PrizeDistribution');
  const claimHash = await aliceWallet.writeContract({
    address: deployment.contracts.PrizeDistribution!.address,
    abi: prizeAbi,
    functionName: 'claim',
    args: [BigInt(finalized.onchainId!)],
  });
  const claimReceipt = await publicClient.waitForTransactionReceipt({ hash: claimHash, pollingInterval: 200, timeout: 60000 });
  if (claimReceipt.status !== 'success') throw new Error('Reward claim transaction reverted');
  const after = await publicClient.readContract({
    address: deployment.contracts.TestnetStakeToken!.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [alice.address],
  });
  const delta = after - before;
  if (delta !== BigInt(prize.amountBaseUnits)) throw new Error(`Claim delta ${delta.toString()} != reward amount ${prize.amountBaseUnits}`);
  console.log(`Claim tx=${claimHash} status=${claimReceipt.status} delta=${delta.toString()}`);
  await waitFor('CLAIMED reward status', async () => {
    const synced = await api<{ data: Array<{ claimTxHash: string | null; status: string }> }>('/api/v1/rewards', { client: alice.client });
    return synced.data.find((r) => r.claimTxHash?.toLowerCase() === claimHash.toLowerCase()) ? synced.data : null;
  }, 30_000);
  console.log('Reward claim event indexed into CLAIMED state.');

  // Evidence verification against on-chain commitment.
  const evidenceHash = finalized.evidenceHash;
  if (!evidenceHash) throw new Error('Missing evidence hash');
  const evidenceRes = await api<{ data: { package: unknown } }>(`/api/v1/evidence/${evidenceHash}`);
  const commitmentAbi = abi('EvidenceCommitment');
  const commitment = await publicClient.readContract({
    address: deployment.contracts.EvidenceCommitment!.address,
    abi: commitmentAbi,
    functionName: 'latest',
    args: [BigInt(finalized.onchainId!)],
  });
  const commitmentObj = commitment as unknown as { evidenceHash: Hex; merkleRoot: Hex };
  const verification = verifyEvidencePackage(evidenceRes.data.package, {
    evidenceHash: commitmentObj.evidenceHash,
    merkleRoot: commitmentObj.merkleRoot,
  });
  console.log(`Evidence verification: ${verification.status}`);
  if (verification.status !== 'VERIFIED') throw new Error(`Evidence verification failed: ${JSON.stringify(verification)}`);
  const evidenceList = await api<{ data: Array<{ hash: string }> }>('/api/v1/evidence');
  if (!evidenceList.data.some((e) => e.hash === evidenceHash)) throw new Error('Evidence archive listing is missing the finalized package');

  // Notifications and leaderboard must reflect the finalized duel.
  const notes = await api<{ data: Array<{ title: string }> }>('/api/v1/notifications', { client: alice.client });
  if (notes.data.length === 0) throw new Error('Expected at least one notification for the winner');
  const board = await api<{ data: { entries: Array<{ handle: string; wins: number }> } }>('/api/v1/leaderboard?scope=global&limit=100');
  if (!board.data.entries.some((e) => e.handle === 'trader-709979' && e.wins >= 1)) throw new Error('Leaderboard does not reflect the finalized result');

  // Tournament lifecycle: create, register two traders, lock and persist a deterministic bracket.
  const chainPending = await publicClient.getBlock({ blockTag: 'pending' });
  const baseMs = Math.max(Number(chainPending.timestamp) * 1000, Date.now());
  const tournament = await api<{ data: { id: string; status: string } }>('/api/v1/tournaments', {
    method: 'POST',
    client: alice.client,
    body: {
      title: 'E2E Championship',
      description: 'Automated end-to-end bracket verification',
      format: 'SINGLE_ELIMINATION',
      maxParticipants: 4,
      startsAt: new Date(baseMs + 15 * 60_000).toISOString(),
      registrationEndsAt: new Date(baseMs + 10 * 60_000).toISOString(),
      entryAmountBaseUnits: '0',
      allowedAssets: ['BTC'],
      durationSeconds: 300,
      leverageCap: 5,
      scoringMode: 'PURE_PNL',
      visibility: 'PUBLIC',
      placementSchedule: [
        { place: 1, bps: 6000 },
        { place: 2, bps: 4000 },
      ],
    },
  });
  if (tournament.data.status !== 'REGISTRATION') throw new Error(`Tournament unexpected status ${tournament.data.status}`);
  await api(`/api/v1/tournaments/${tournament.data.id}/register`, { method: 'POST', client: alice.client });
  await api(`/api/v1/tournaments/${tournament.data.id}/register`, { method: 'POST', client: bob.client });
  const bracket = await api<{ data: { bracketHash: string; bracket: unknown } }>(`/api/v1/tournaments/${tournament.data.id}/generate-bracket`, {
    method: 'POST',
    client: alice.client,
  });
  if (!/^0x[0-9a-f]{64}$/i.test(bracket.data.bracketHash)) throw new Error('Tournament bracket hash missing');
  const tournamentDetail = await api<{ data: { status: string; bracket: unknown; participants: Array<{ handle: string }> } }>(`/api/v1/tournaments/${tournament.data.id}`);
  if (tournamentDetail.data.status !== 'ACTIVE' || !tournamentDetail.data.bracket) throw new Error('Tournament bracket did not lock');
  if (tournamentDetail.data.participants.length < 2) throw new Error('Tournament participants missing');
  console.log(`Tournament bracket locked: ${bracket.data.bracketHash}`);

  // Squad lifecycle: create and join.
  const squad = await api<{ data: { id: string } }>('/api/v1/squads', {
    method: 'POST',
    client: alice.client,
    body: { name: `E2E Squad ${Date.now()}`, description: 'Automated lifecycle squad' },
  });
  await api(`/api/v1/squads/${squad.data.id}/join`, { method: 'POST', client: bob.client });
  const squadDetail = await api<{ data: { members: Array<{ handle: string }> } }>(`/api/v1/squads/${squad.data.id}`);
  if (squadDetail.data.members.length < 2) throw new Error('Squad join did not persist');

  // Permission check: a normal USER cannot read the admin console.
  let adminDenied = false;
  try {
    await api('/api/v1/admin/overview', { client: alice.client });
  } catch (error: unknown) {
    adminDenied = /403|FORBIDDEN|Admin role/i.test(error instanceof Error ? error.message : String(error));
  }
  if (!adminDenied) throw new Error('Admin console was not protected from a normal user session');

  console.log('E2E LIFECYCLE PASSED');
  void decodeEventLog;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
