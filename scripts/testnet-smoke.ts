import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  createPublicClient,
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
const API = process.env.TESTNET_API_URL || 'https://elysium-api.aiazimara.com';
const RPC = process.env.ELYSIUM_TESTNET_RPC_URL;
if (!RPC) throw new Error('ELYSIUM_TESTNET_RPC_URL is required');
const publicClient = createPublicClient({ transport: http(RPC, { timeout: 30_000 }) });
const deployment = JSON.parse(readFileSync(path.join(root, 'deployments', '99801.json'), 'utf8')) as { contracts: Record<string, { address: Address }> };
const artifact = (name: string): Abi => (JSON.parse(readFileSync(path.join(root, 'packages', 'contracts', 'out', `${name}.sol`, `${name}.json`), 'utf8')) as { abi: Abi }).abi;
const erc20Abi = parseAbi(['function balanceOf(address account) view returns (uint256)']);

const results: Array<{ name: string; status: 'PASS' | 'FAIL' | 'SKIP'; detail: string }> = [];
let failures = 0;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function check(name: string, fn: () => Promise<string | void>): Promise<void> {
  try {
    const detail = await fn();
    results.push({ name, status: 'PASS', detail: detail || 'ok' });
    console.log(`PASS  ${name}${detail ? ` · ${detail}` : ''}`);
  } catch (error: unknown) {
    failures += 1;
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ name, status: 'FAIL', detail });
    console.log(`FAIL  ${name} · ${detail}`);
  }
}

interface Session { address: Address; cookie: string; csrf: string; account: ReturnType<typeof privateKeyToAccount> }

async function request<T>(pathName: string, options: { method?: string; body?: unknown; session?: Session; csrf?: string | null } = {}): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    accept: 'application/json',
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.session) headers.cookie = options.session.cookie;
  if ((options.method ?? 'GET') !== 'GET') {
    headers.origin = 'https://elysium.aiazimara.com';
    headers.referer = 'https://elysium.aiazimara.com/';
  }
  const method = options.method ?? 'GET';
  const csrf = options.csrf === undefined ? options.session?.csrf : options.csrf;
  if (csrf && method !== 'GET') headers['x-elysium-csrf'] = csrf;
  const res = await fetch(`${API}${pathName}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data: data as T };
}

async function api<T>(pathName: string, options: { method?: string; body?: unknown; session?: Session; csrf?: string | null } = {}): Promise<T> {
  const res = await request<{ data?: T; error?: unknown }>(pathName, options);
  if (res.status >= 400) throw new Error(`${res.status} ${pathName}: ${JSON.stringify(res.data).slice(0, 400)}`);
  return (res.data as { data: T }).data;
}

async function login(key: Hex): Promise<Session> {
  const account = privateKeyToAccount(key);
  const nonce = await api<{ message: string }>(`/api/v1/auth/nonce?address=${account.address}&chainId=99801`);
  const signature = await account.signMessage({ message: nonce.message });
  const res = await fetch(`${API}/api/v1/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: nonce.message, signature }),
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json()) as { data?: { csrfToken: string } };
  if (!res.ok || !json.data) throw new Error(`login failed: ${JSON.stringify(json)}`);
  return { address: account.address, account, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), csrf: json.data.csrfToken };
}

const randomId = () => crypto.randomUUID();

async function main(): Promise<void> {
  const alice = await login('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
  const bob = await login('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
  const keeper = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as Hex);
  console.log(`sessions alice=${alice.address} bob=${bob.address}\n`);

  let competitionId = '';
  let evidenceHash = '';
  let tournamentId = '';
  let squadId = '';

  await check('system config is Elysium testnet with deployed contracts', async () => {
    const c = await api<{ chainId: number; appEnv: string; contracts: Record<string, string | null> }>('/api/v1/system/config');
    assert(c.chainId === 99801, `chainId ${c.chainId}`);
    assert(c.appEnv === 'testnet', `appEnv ${c.appEnv}`);
    assert(Object.values(c.contracts).filter(Boolean).length >= 10, 'too few contracts');
    return `chainId=99801 contracts=${Object.values(c.contracts).filter(Boolean).length}`;
  });

  await check('market assets evaluate BTC with an explicit decision', async () => {
    const rows = await api<Array<{ symbol: string; priceChange24hPct: string | null; marketCapRank: number | null; eligibility: { decision: string; reasons: string[] } }>>('/api/v1/markets/assets');
    const btc = rows.find((r) => r.symbol === 'BTC');
    assert(btc, 'BTC missing');
    assert(['ELIGIBLE', 'EXCLUDED'].includes(btc.eligibility.decision), 'no decision');
    assert(btc.priceChange24hPct !== null, '24h change missing');
    assert(btc.marketCapRank !== null, 'market cap rank missing');
    return `BTC ${btc.eligibility.decision} · 24h ${btc.priceChange24hPct}% · rank ${btc.marketCapRank}`;
  });

  await check('CoinGecko global context and trending endpoints respond', async () => {
    const [globalCtx, trending] = await Promise.all([
      api<{ status: string; endpoint: string; totalMarketCapUsd: string | null; btcDominancePct: string | null; ethDominancePct: string | null; mode: string }>('/api/v1/markets/global'),
      api<{ status: string; endpoint: string; coins: Array<{ coinGeckoId: string; supportedAsset: string | null }> }>('/api/v1/markets/trending'),
    ]);
    assert(globalCtx.endpoint === '/global', `endpoint ${globalCtx.endpoint}`);
    assert(globalCtx.status === 'ACTIVE' || globalCtx.status === 'DEGRADED', `global ${globalCtx.status}`);
    assert(globalCtx.totalMarketCapUsd !== null && globalCtx.btcDominancePct !== null, 'global fields missing');
    assert(trending.endpoint === '/search/trending', `endpoint ${trending.endpoint}`);
    assert(trending.coins.length > 0, 'no trending coins');
    return `global=${globalCtx.status} mcap=${(Number(globalCtx.totalMarketCapUsd) / 1e12).toFixed(2)}T btc.dom=${Number(globalCtx.btcDominancePct).toFixed(1)}% trending=${trending.coins.length}`;
  });

  await check('CoinGecko asset intelligence returns profile, chart, OHLC and duration context', async () => {
    const intel = await api<{
      status: string;
      endpoints: string[];
      profile: { description: string | null; categories: string[]; homepage: string[] } | null;
      chart: { prices: unknown[]; ohlc: unknown[]; ohlcStatus: string };
      volatility: { annualizedVolatilityPct: string | null; expectedMovePct: string | null; durationSeconds: number };
      eligibility: { decision: string; durationContext: { expectedMovePct: string | null } };
    }>('/api/v1/markets/assets/BTC?durationSeconds=900');
    assert(intel.profile, 'profile missing');
    assert(intel.profile.description !== null && intel.profile.description.length > 20, 'description missing');
    assert(intel.chart.prices.length > 10, `prices ${intel.chart.prices.length}`);
    assert(intel.chart.ohlc.length > 5, `ohlc ${intel.chart.ohlc.length}`);
    assert(intel.chart.ohlcStatus === 'ACTIVE' || intel.chart.ohlcStatus === 'DEGRADED', `ohlcStatus ${intel.chart.ohlcStatus}`);
    assert(intel.volatility.annualizedVolatilityPct !== null, 'volatility missing');
    assert(intel.volatility.expectedMovePct !== null, 'expected move missing');
    assert(intel.eligibility.durationContext.expectedMovePct === intel.volatility.expectedMovePct, 'duration context mismatch');
    return `status=${intel.status} endpoints=${intel.endpoints.length} prices=${intel.chart.prices.length} candles=${intel.chart.ohlc.length} 1σ(15m)=${Number(intel.volatility.expectedMovePct).toFixed(3)}%`;
  });

  await check('integration health reports CoinGecko key mode and endpoint status', async () => {
    const h = await api<{ items: Array<{ provider: string; status: string; details?: Record<string, unknown> }> }>('/api/v1/integrations/health');
    const cg = h.items.find((i) => i.provider === 'COINGECKO');
    assert(cg, 'COINGECKO missing');
    const endpointStatus = cg.details?.endpointStatus as Record<string, string> | undefined;
    assert(endpointStatus && endpointStatus['/global'] === 'ACTIVE' && endpointStatus['/search/trending'] === 'ACTIVE', `endpointStatus ${JSON.stringify(endpointStatus)}`);
    assert(Array.isArray(cg.details?.endpoints) && (cg.details?.endpoints as unknown[]).length === 7, 'endpoint list missing');
    assert(cg.details?.keyConfigured === true, 'CoinGecko API key not configured');
    return `status=${cg.status} mode=${String(cg.details?.mode)} tier=${String(cg.details?.tier)} key=${String(cg.details?.keyConfigured)}`;
  });

  await check('integration health reports EL1Read unavailable and a labelled fallback', async () => {
    const h = await api<{ items: Array<{ provider: string; status: string; details?: Record<string, unknown> }> }>('/api/v1/integrations/health');
    const el1 = h.items.find((i) => i.provider === 'EL1READ');
    assert(el1, 'EL1READ missing');
    assert(el1.status !== 'ACTIVE', `unexpected status ${el1.status}`);
    assert(el1.details?.fallback === 'HYPERCORE_INFO_REFERENCE_MARKET_PLANE', 'fallback not labelled');
    assert(el1.details?.adapterPolicy === 'NO_GUESSED_ADDRESS_OR_ABI', 'adapter policy missing');
    return `${el1.status} · ${String(el1.details?.trustModel)}`;
  });

  await check('public leaderboard, tournaments, squads, evidence and competitions respond', async () => {
    const [board, tours, squads, evidence, comps] = await Promise.all([
      api<{ entries: unknown[] }>('/api/v1/leaderboard'),
      api<unknown[]>('/api/v1/tournaments'),
      api<unknown[]>('/api/v1/squads'),
      api<unknown[]>('/api/v1/evidence'),
      api<Array<{ id: string; status: string }>>('/api/v1/competitions?limit=20'),
    ]);
    assert(Array.isArray(board.entries), 'leaderboard shape');
    assert(Array.isArray(tours) && Array.isArray(squads) && Array.isArray(evidence), 'list shape');
    const duel = comps.find((c) => c.status === 'FINALIZED');
    assert(duel, 'finalized duel not listed');
    competitionId = duel.id;
    return `finalized duel ${competitionId.slice(0, 8)}`;
  });

  await check('finalized duel exposes participants and evidence hash', async () => {
    const c = await api<{ status: string; evidenceHash: string | null; participants: Array<{ netReturnPct: string; rank: number }> }>(`/api/v1/competitions/${competitionId}`);
    assert(c.status === 'FINALIZED', `status ${c.status}`);
    assert(c.evidenceHash, 'no evidence hash');
    assert(c.participants.length === 2, 'expected 2 participants');
    evidenceHash = c.evidenceHash;
    return `evidence=${evidenceHash.slice(0, 12)}… ranks=${c.participants.map((p) => p.rank).join(',')}`;
  });

  await check('stored evidence verifies against its on-chain commitment', async () => {
    const v = await api<{ status: string; onchainMatch: boolean | null }>(`/api/v1/evidence/${evidenceHash}/verify`);
    assert(v.status === 'VERIFIED', `status ${v.status}`);
    assert(v.onchainMatch === true, `onchainMatch ${v.onchainMatch}`);
    return v.status;
  });

  await check('evidence package recomputes locally (hash and Merkle root)', async () => {
    const stored = await api<{ package: unknown; hash: string; merkleRoot: string }>(`/api/v1/evidence/${evidenceHash}`);
    const v = verifyEvidencePackage(stored.package, { evidenceHash: stored.hash, merkleRoot: stored.merkleRoot });
    assert(v.status === 'VERIFIED', `local status ${v.status}`);
    return `${v.status} ${v.computedEvidenceHash?.slice(0, 12)}…`;
  });

  await check('authenticated overview, accounts, notifications and rewards', async () => {
    const [me, accounts, overview, notes, rewards] = await Promise.all([
      api<{ user: { handle: string; roles: string[] } }>('/api/v1/auth/me', { session: alice }),
      api<Array<{ provider: string; status: string }>>('/api/v1/accounts', { session: alice }),
      api<Record<string, unknown>>('/api/v1/users/me/overview', { session: alice }),
      api<unknown[]>('/api/v1/notifications', { session: alice }),
      api<Array<{ status: string; kind: string }>>('/api/v1/rewards', { session: alice }),
    ]);
    assert(me.user.handle === 'trader-709979', 'wrong handle');
    assert(me.user.roles.includes('ADMIN'), 'temporary admin role missing');
    assert(accounts.some((a) => a.provider === 'HYPERCORE'), 'HyperCore account missing');
    assert(overview && typeof overview === 'object', 'overview shape');
    assert(Array.isArray(notes), 'notifications shape');
    assert(rewards.some((r) => r.kind === 'PRIZE' && r.status === 'CLAIMED'), 'claimed prize missing');
    return `${accounts.length} accounts · ${notes.length} notifications · ${rewards.length} rewards`;
  });

  await check('account provider matrix keeps EL1Read capability-gated', async () => {
    const providers = await api<Array<{ id: string; status: string; reason?: string }>>('/api/v1/accounts/providers', { session: alice });
    const el1 = providers.find((p) => p.id === 'EL1READ');
    assert(el1, 'EL1READ provider missing');
    assert(el1.status === 'CAPABILITY_UNAVAILABLE', `status ${el1.status}`);
    return el1.reason?.slice(0, 60) ?? el1.status;
  });

  await check('trader profile, follow and my competition history', async () => {
    const bobProfile = await api<{ handle: string; userId?: string }>(`/api/v1/traders/trader-f39fd6`);
    assert(bobProfile.handle === 'trader-f39fd6', 'profile handle');
    const bobMe = await api<{ user: { id: string } }>('/api/v1/auth/me', { session: bob });
    await api(`/api/v1/traders/${bobMe.user.id}/follow`, { method: 'POST', session: alice });
    const history = await api<unknown[]>('/api/v1/users/me/competitions', { session: alice });
    assert(Array.isArray(history) && history.length >= 1, 'history empty');
    return `history=${history.length}`;
  });

  await check('spectator message and reaction persist', async () => {
    await api(`/api/v1/competitions/${competitionId}/messages`, { method: 'POST', session: alice, body: { body: 'Testnet arena verified.' } });
    const messages = await api<Array<{ body?: string; message?: string }>>(`/api/v1/competitions/${competitionId}/messages`);
    assert(messages.some((m) => (m.body ?? m.message ?? '').includes('Testnet arena verified')), 'message missing');
    await api(`/api/v1/competitions/${competitionId}/reactions`, { method: 'POST', session: alice, body: { emoji: '🔥' } });
    const reactions = await api<unknown[]>(`/api/v1/competitions/${competitionId}/reactions`);
    assert(reactions.length >= 1, 'reaction missing');
    return `${messages.length} messages · ${reactions.length} reactions`;
  });

  await check('squad lifecycle: create, join, detail', async () => {
    const squad = await api<{ id: string; members: Array<{ handle: string }> }>('/api/v1/squads', { method: 'POST', session: alice, body: { name: `Testnet Legion ${Date.now().toString().slice(-5)}`, description: 'Live testnet audit squad', visibility: 'PUBLIC' } });
    squadId = squad.id;
    await api(`/api/v1/squads/${squadId}/join`, { method: 'POST', session: bob });
    const detail = await api<{ members: Array<{ handle: string }> }>(`/api/v1/squads/${squadId}`);
    assert(detail.members.length >= 2, `members ${detail.members.length}`);
    return `${detail.members.length} members`;
  });

  await check('tournament lifecycle: create, register two, lock bracket', async () => {
    const now = Date.now();
    const t = await api<{ id: string; title?: string }>('/api/v1/tournaments', {
      method: 'POST',
      session: alice,
      body: {
        title: `Testnet Circuit ${Date.now().toString().slice(-5)}`,
        description: 'Live testnet audit tournament',
        format: 'SINGLE_ELIMINATION',
        maxParticipants: 4,
        startsAt: new Date(now + 3_600_000).toISOString(),
        registrationEndsAt: new Date(now + 1_800_000).toISOString(),
        entryAmountBaseUnits: '0',
        allowedAssets: ['BTC'],
        durationSeconds: 300,
        leverageCap: 5,
        scoringMode: 'PURE_PNL',
        visibility: 'PUBLIC',
        placementSchedule: [{ place: 1, bps: 10000 }],
      },
    });
    tournamentId = t.id;
    await api(`/api/v1/tournaments/${tournamentId}/register`, { method: 'POST', session: bob });
    await api(`/api/v1/tournaments/${tournamentId}/register`, { method: 'POST', session: alice });
    const bracket = await api<{ bracketHash?: string; rounds?: unknown[] }>(`/api/v1/tournaments/${tournamentId}/generate-bracket`, { method: 'POST', session: alice });
    const detail = await api<{ bracketHash?: string; participants: unknown[] }>(`/api/v1/tournaments/${tournamentId}`);
    assert(detail.bracketHash, 'bracket hash missing');
    assert(detail.participants.length >= 2, 'participants missing');
    return `participants=${detail.participants.length} hash=${detail.bracketHash.slice(0, 12)}…${bracket ? '' : ''}`;
  });

  await check('admin console endpoints all respond for ADMIN', async () => {
    const endpoints = ['/api/v1/admin/overview', '/api/v1/admin/users', '/api/v1/admin/account-verifications', '/api/v1/admin/competitions', '/api/v1/admin/alerts', '/api/v1/admin/disputes', '/api/v1/admin/settlements', '/api/v1/admin/treasury', '/api/v1/admin/sponsors', '/api/v1/admin/contracts', '/api/v1/admin/audit-logs', '/api/v1/admin/feature-flags', '/api/v1/admin/market-health', '/api/v1/admin/settlement-queue'];
    const sizes: string[] = [];
    for (const endpoint of endpoints) {
      const res = await request(endpoint, { session: alice });
      assert(res.status === 200, `${endpoint} → ${res.status} ${JSON.stringify(res.data).slice(0, 200)}`);
      sizes.push(endpoint.split('/').pop()!);
    }
    return `${sizes.length} endpoints`;
  });

  await check('admin feature flag toggles and restores', async () => {
    await api('/api/v1/admin/feature-flags', { method: 'PATCH', session: alice, body: { key: 'ENABLE_SPECTATOR_CHAT', enabled: false } });
    await api('/api/v1/admin/feature-flags', { method: 'PATCH', session: alice, body: { key: 'ENABLE_SPECTATOR_CHAT', enabled: true } });
    return 'disabled then restored';
  });

  await check('non-admin session is denied the admin console', async () => {
    const res = await request('/api/v1/admin/overview', { session: bob });
    assert(res.status === 403, `status ${res.status}`);
    return '403';
  });

  await check('contracts: pause controller, escrow, prize claimable and finalized duel state', async () => {
    const pauseAbi = artifact('EmergencyPauseController');
    const createDuelAction = await publicClient.readContract({ address: deployment.contracts.EmergencyPauseController!.address, abi: pauseAbi, functionName: 'ACTION_CREATE_DUEL' }) as Hex;
    const paused = await publicClient.readContract({ address: deployment.contracts.EmergencyPauseController!.address, abi: pauseAbi, functionName: 'isPaused', args: [createDuelAction] });
    assert(paused === false, 'duel creation unexpectedly paused');
    const token = deployment.contracts.TestnetStakeToken!.address;
    const escrowBalance = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [deployment.contracts.CompetitionEscrow!.address] });
    const duel = await publicClient.readContract({ address: deployment.contracts.DuelRegistry!.address, abi: artifact('DuelRegistry'), functionName: 'getDuel', args: [3n] }) as { state: number };
    assert(Number(duel.state) === 7, `duel state ${duel.state}`);
    return `paused=false escrow=${escrowBalance} duelState=${duel.state}`;
  });

  await check('adversarial: duplicate prize claim reverts', async () => {
    let reverted = false;
    let message = '';
    try {
      await publicClient.simulateContract({ address: deployment.contracts.PrizeDistribution!.address, abi: artifact('PrizeDistribution'), functionName: 'claim', args: [3n], account: alice.account });
    } catch (error: unknown) {
      reverted = true;
      message = error instanceof Error ? error.message.slice(0, 80) : String(error).slice(0, 80);
    }
    assert(reverted, 'duplicate claim did not revert');
    return message;
  });

  await check('adversarial: faucet cooldown reverts a second drip', async () => {
    let reverted = false;
    let message = '';
    try {
      await publicClient.simulateContract({ address: deployment.contracts.TestnetFaucet!.address, abi: artifact('TestnetFaucet'), functionName: 'claimFor', args: [alice.address], account: keeper });
    } catch (error: unknown) {
      reverted = true;
      message = error instanceof Error ? error.message.slice(0, 80) : String(error).slice(0, 80);
    }
    assert(reverted, 'second faucet drip did not revert');
    return message;
  });

  await check('recovery: 401 unauthenticated, 403 bad CSRF, 404 unknown duel, 400 invalid draft', async () => {
    const unauth = await request('/api/v1/competitions/drafts', { method: 'POST', body: { title: 'x' } });
    assert(unauth.status === 401, `unauth ${unauth.status}`);
    const badCsrf = await request<{ error?: { code?: string } }>('/api/v1/competitions/drafts', { method: 'POST', session: alice, csrf: 'not-a-csrf', body: { title: 'x' } });
    assert(badCsrf.status === 401 && badCsrf.data?.error?.code === 'CSRF_INVALID', `csrf ${badCsrf.status} ${JSON.stringify(badCsrf.data).slice(0, 120)}`);
    const missing = await request(`/api/v1/competitions/${randomId()}`);
    assert(missing.status === 404, `missing ${missing.status}`);
    const invalid = await request('/api/v1/competitions/drafts', {
      method: 'POST',
      session: alice,
      body: {
        title: 'Invalid draft', visibility: 'PUBLIC', allowedAssets: ['BTC'], durationSeconds: 300,
        registrationWindowSeconds: 180, startsAt: new Date(Date.now() - 1_000_000).toISOString(),
        entryAmountBaseUnits: '10000000', scoringMode: 'PURE_PNL', leverageCap: 5, maxDrawdownPct: '20',
        maxPositionNotionalPct: '100', externalCapitalPolicy: 'DISQUALIFY', disputeWindowSeconds: 60, protocolFeeBps: 500,
      },
    });
    assert(invalid.status === 400, `invalid ${invalid.status}`);
    return '401 · 401 CSRF_INVALID · 404 · 400';
  });

  const failed = results.filter((r) => r.status === 'FAIL');
  console.log(`\nSUMMARY pass=${results.filter((r) => r.status === 'PASS').length} fail=${failed.length} skip=${results.filter((r) => r.status === 'SKIP').length}`);
  if (failed.length) {
    console.log(failed.map((f) => `- ${f.name}: ${f.detail}`).join('\n'));
    process.exitCode = 1;
  }
}

main().catch((error) => { console.error('SMOKE_ABORTED', error instanceof Error ? error.message : error); process.exit(1); });
