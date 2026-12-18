/**
 * Read-only API audit: probes every documented GET route and asserts the
 * { data } / { error: { code, message } } envelope. Never mutates state.
 *
 *   API_AUDIT_BASE_URL      base URL (default https://elysium-api.aiazimara.com)
 *   API_AUDIT_ALLOW_WRITES  set to 1 to also probe /markets/eligibility (persists an evaluation)
 */
const BASE = (process.env.API_AUDIT_BASE_URL ?? 'https://elysium-api.aiazimara.com').replace(/\/$/, '');
const ALLOW_WRITES = process.env.API_AUDIT_ALLOW_WRITES === '1';

type Envelope = 'data' | 'error' | 'any';
interface ProbeResult {
  path: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  note?: string;
}

async function get(path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

async function probe(path: string, expected: number[], envelope: Envelope): Promise<ProbeResult> {
  try {
    const res = await get(path);
    if (!expected.includes(res.status)) {
      return { path, status: 'FAIL', note: `expected ${expected.join('/')}, got ${res.status}` };
    }
    const record = typeof res.body === 'object' && res.body !== null ? (res.body as Record<string, unknown>) : null;
    if (envelope === 'data' && !(record && 'data' in record)) {
      return { path, status: 'FAIL', note: '200 without a data envelope' };
    }
    if (envelope === 'error') {
      const error = record?.error;
      const wellFormed = typeof error === 'object' && error !== null && typeof (error as Record<string, unknown>).code === 'string' && typeof (error as Record<string, unknown>).message === 'string';
      if (!wellFormed) return { path, status: 'FAIL', note: `${res.status} without an error{code,message} envelope` };
    }
    return { path, status: 'PASS' };
  } catch (error: unknown) {
    return { path, status: 'FAIL', note: error instanceof Error ? error.message : String(error) };
  }
}

function dataArray(body: unknown): Array<Record<string, unknown>> {
  if (typeof body !== 'object' || body === null) return [];
  const data = (body as Record<string, unknown>).data;
  if (!Array.isArray(data)) return [];
  return data.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
}

async function main(): Promise<void> {
  const results: ProbeResult[] = [];

  const publicData = [
    '/api/v1/system/config',
    '/api/v1/markets/assets',
    '/api/v1/markets/global',
    '/api/v1/markets/trending',
    '/api/v1/markets/health',
    '/api/v1/integrations/health',
    '/api/v1/markets/universe',
    '/api/v1/markets/stocks',
    '/api/v1/leaderboard',
    '/api/v1/rankings/global',
    '/api/v1/rankings/regional',
    '/api/v1/champions',
    '/api/v1/community',
    '/api/v1/activity',
    '/api/v1/stats/network',
    '/api/v1/discover',
    '/api/v1/squads',
    '/api/v1/evidence',
    '/api/v1/accounts/providers',
    '/api/v1/competitions',
    '/api/v1/tournaments',
    '/api/v1/seasons',
    '/api/v1/seasons/current',
  ];
  for (const path of publicData) results.push(await probe(path, [200], 'data'));
  results.push(await probe('/health/live', [200], 'any'));
  results.push(await probe('/health/ready', [200], 'any'));

  const guarded = [
    '/api/v1/auth/me',
    '/api/v1/accounts',
    '/api/v1/notifications',
    '/api/v1/notifications/unread-count',
    '/api/v1/rewards',
    '/api/v1/rewards/summary',
    '/api/v1/users/me/competitions',
    '/api/v1/users/me/overview',
    '/api/v1/users/me/email',
    '/api/v1/admin/overview',
    '/api/v1/admin/users',
    '/api/v1/admin/account-verifications',
    '/api/v1/admin/competitions',
    '/api/v1/admin/alerts',
    '/api/v1/admin/disputes',
    '/api/v1/admin/settlements',
    '/api/v1/admin/treasury',
    '/api/v1/admin/sponsors',
    '/api/v1/admin/contracts',
    '/api/v1/admin/audit-logs',
    '/api/v1/admin/feature-flags',
    '/api/v1/admin/market-health',
    '/api/v1/admin/settlement-queue',
  ];
  for (const path of guarded) results.push(await probe(path, [401], 'error'));

  results.push(await probe('/api/v1/markets/eligibility', [400], 'error'));

  const competitions = await get('/api/v1/competitions');
  const firstCompetition = dataArray(competitions.body)[0];
  if (firstCompetition && typeof firstCompetition.id === 'string') {
    for (const suffix of ['', '/messages', '/reactions', '/snapshots', '/settlement']) {
      results.push(await probe(`/api/v1/competitions/${firstCompetition.id}${suffix}`, [200], 'data'));
    }
    if (typeof firstCompetition.rulesetHash === 'string') {
      results.push(await probe(`/api/v1/rulesets/${firstCompetition.rulesetHash}`, [200], 'data'));
    } else {
      results.push({ path: '/api/v1/rulesets/:hash', status: 'SKIP', note: 'no rulesetHash on the first competition' });
    }
  } else {
    results.push({ path: '/api/v1/competitions/:id/*', status: 'SKIP', note: 'no competitions returned' });
  }

  const evidence = await get('/api/v1/evidence');
  const firstEvidence = dataArray(evidence.body)[0];
  if (firstEvidence && typeof firstEvidence.hash === 'string') {
    results.push(await probe(`/api/v1/evidence/${firstEvidence.hash}`, [200], 'data'));
  } else {
    results.push({ path: '/api/v1/evidence/:hash', status: 'SKIP', note: 'no evidence packages returned' });
  }

  const tournaments = await get('/api/v1/tournaments');
  const firstTournament = dataArray(tournaments.body)[0];
  if (firstTournament && typeof firstTournament.id === 'string') {
    results.push(await probe(`/api/v1/tournaments/${firstTournament.id}`, [200], 'data'));
  } else {
    results.push({ path: '/api/v1/tournaments/:id', status: 'SKIP', note: 'no tournaments returned' });
  }

  const squads = await get('/api/v1/squads');
  const firstSquad = dataArray(squads.body)[0];
  if (firstSquad && typeof firstSquad.id === 'string') {
    results.push(await probe(`/api/v1/squads/${firstSquad.id}`, [200], 'data'));
  } else {
    results.push({ path: '/api/v1/squads/:id', status: 'SKIP', note: 'no squads returned' });
  }

  const leaderboard = await get('/api/v1/leaderboard');
  const leaderboardData = typeof leaderboard.body === 'object' && leaderboard.body !== null ? (leaderboard.body as Record<string, unknown>).data : null;
  const entries = typeof leaderboardData === 'object' && leaderboardData !== null ? (leaderboardData as Record<string, unknown>).entries : null;
  const firstTrader = Array.isArray(entries) ? (entries[0] as Record<string, unknown> | undefined) : undefined;
  if (firstTrader && typeof firstTrader.handle === 'string') {
    results.push(await probe(`/api/v1/traders/${firstTrader.handle}`, [200], 'data'));
  } else {
    results.push({ path: '/api/v1/traders/:handle', status: 'SKIP', note: 'leaderboard is empty' });
  }

  if (ALLOW_WRITES) {
    results.push(await probe('/api/v1/markets/eligibility?asset=BTC&durationSeconds=900', [200], 'data'));
  } else {
    results.push({ path: '/api/v1/markets/eligibility?asset=BTC&durationSeconds=900', status: 'SKIP', note: 'set API_AUDIT_ALLOW_WRITES=1 (persists an evaluation)' });
  }

  const width = Math.max(...results.map((result) => result.path.length));
  for (const result of results) {
    console.log(`${result.status.padEnd(4)} ${result.path.padEnd(width)} ${result.note ?? ''}`);
  }
  const failed = results.filter((result) => result.status === 'FAIL');
  const skipped = results.filter((result) => result.status === 'SKIP');
  console.log(`\n${results.length - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped · ${BASE}`);
  if (failed.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  console.error('[api-audit] fatal:', error);
  process.exit(1);
});
