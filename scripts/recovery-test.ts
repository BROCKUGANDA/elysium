import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createPublicClient, createWalletClient, defineChain, http, type Abi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), override: false });
const API = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
const RPC = process.env.ELYSIUM_RPC_URL || 'http://127.0.0.1:8545';
const chain = defineChain({ id: 31337, name: 'Anvil Local', nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const deployment = JSON.parse(readFileSync(path.join(root, 'deployments', '31337.json'), 'utf8')) as { contracts: Record<string, { address: Address }> };
const artifact = (name: string): Abi => (JSON.parse(readFileSync(path.join(root, 'packages', 'contracts', 'out', `${name}.sol`, `${name}.json`), 'utf8')) as { abi: Abi }).abi;

const ALICE_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' as Hex;

interface Session {
  cookie: string;
  csrf: string;
  address: Address;
  account: ReturnType<typeof privateKeyToAccount>;
}

async function login(): Promise<Session> {
  const account = privateKeyToAccount(ALICE_KEY);
  const nonceRes = await fetch(`${API}/api/v1/auth/nonce?address=${account.address}&chainId=31337`).then((r) => r.json()) as { data: { message: string } };
  const signature = await account.signMessage({ message: nonceRes.data.message });
  const res = await fetch(`${API}/api/v1/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: nonceRes.data.message, signature }) });
  const json = (await res.json()) as { data?: { csrfToken: string } };
  if (!res.ok || !json.data) throw new Error('Login failed');
  const session = {
    account,
    address: account.address,
    cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '),
    csrf: json.data.csrfToken,
  };
  const me = await fetch(`${API}/api/v1/auth/me`, { headers: { cookie: session.cookie } });
  if (!me.ok) throw new Error(`Session not accepted after login: ${me.status} ${await me.text()}`);
  return session;
}

async function status(pathName: string, init: RequestInit & { session?: Session } = {}): Promise<{ status: number; body: string }> {
  const { session, ...request } = init;
  const headers = new Headers(request.headers);
  headers.set('accept', 'application/json');
  if (request.body !== undefined) headers.set('content-type', 'application/json');
  if (session) {
    headers.set('cookie', session.cookie);
    headers.set('x-elysium-csrf', session.csrf);
  }
  const res = await fetch(`${API}${pathName}`, { ...request, headers });
  return { status: res.status, body: await res.text() };
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAILED: ${message}`);
  console.log(`[recovery] PASS ${message}`);
}

async function main(): Promise<void> {
  const ready = await fetch(`${API}/health/ready`).then((r) => r.json() as Promise<{ ready?: boolean }>);
  expect(ready.ready === true, 'API readiness reports Postgres, RPC and deployment healthy');

  const unknown = await status('/api/v1/does-not-exist');
  expect(unknown.status === 404, 'Unknown route returns 404');

  const unauth = await status('/api/v1/competitions/drafts', { method: 'POST', body: '{}' });
  expect(unauth.status === 401, 'Unauthenticated draft creation returns 401');

  const badJson = await status('/api/v1/auth/verify', { method: 'POST', body: '{not-json' });
  expect(badJson.status >= 400 && badJson.status < 500, 'Malformed JSON is rejected as a client error');

  const alice = await login();
  const invalidDraft = await status('/api/v1/competitions/drafts', {
    method: 'POST',
    session: alice,
    body: JSON.stringify({ title: 'x', allowedAssets: ['NOPE'], entryAmountBaseUnits: '0', startsAt: 'not-a-date' }),
  });
  expect(invalidDraft.status === 400 && invalidDraft.body.includes('VALIDATION_FAILED'), `Invalid draft payload returns structured validation error details (got ${invalidDraft.status}: ${invalidDraft.body.slice(0, 160)})`);

  const missingCsrf = await status('/api/v1/users/me/profile', { method: 'PATCH', body: JSON.stringify({ displayName: 'Nope' }), headers: { cookie: alice.cookie } });
  expect(missingCsrf.status === 401 || missingCsrf.status === 403, 'State-changing request without CSRF token is rejected');

  const adminDenied = await status('/api/v1/admin/overview', { session: alice });
  expect(adminDenied.status === 403, 'Non-admin session is denied the admin overview');

  const metrics = await fetch(`${API}/metrics`).then((r) => r.text());
  expect(metrics.length > 0 && /elysium/i.test(metrics), 'Prometheus metrics endpoint exposes Elysium metrics');

  const compsRes = await fetch(`${API}/api/v1/competitions?status=FINALIZED&limit=20`).then((r) => r.json()) as { data: Array<{ id: string; status: string; participants: Array<{ userId: string }> }> };
  const finalized = compsRes.data[0];
  expect(Boolean(finalized), 'A finalized competition exists for duplicate-action checks');
  if (finalized) {
    const duplicateJoin = await status(`/api/v1/competitions/${finalized.id}/join-plan`, { method: 'POST', session: alice });
    expect(duplicateJoin.status === 409 || duplicateJoin.status === 400 || duplicateJoin.status === 403, `Joining or re-joining a finalized competition is rejected by the state machine (got ${duplicateJoin.status})`);
  }

  // Duplicate payout protection: simulate claiming an already-claimed prize allocation and expect revert.
  const rewardsRes = await fetch(`${API}/api/v1/rewards`, { headers: { cookie: alice.cookie } }).then((r) => r.json()) as { data: Array<{ status: string; onchainId: string | null }> };
  const claimed = rewardsRes.data.find((r) => r.status === 'CLAIMED' && r.onchainId);
  if (claimed) {
    const wallet = createWalletClient({ account: alice.account, chain, transport: http(RPC) });
    let reverted = false;
    try {
      await publicClient.simulateContract({
        address: deployment.contracts.PrizeDistribution!.address,
        abi: artifact('PrizeDistribution'),
        functionName: 'claim',
        args: [BigInt(claimed.onchainId!)],
        account: wallet.account,
      });
    } catch {
      reverted = true;
    }
    expect(reverted, 'Duplicate on-chain prize claim reverts (pull-based allocation already consumed)');
  } else {
    console.log('[recovery] SKIP duplicate claim check (no previously claimed reward for Alice in this environment)');
  }

  console.log('[recovery] RECOVERY AND INVARIANT CHECKS PASSED');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
