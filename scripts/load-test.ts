import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), override: false });

const API = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
const TOTAL_REQUESTS = Math.max(20, Number(process.env.LOAD_REQUESTS || '200'));
const CONCURRENCY = Math.max(1, Number(process.env.LOAD_CONCURRENCY || '10'));

// Bounded read-only load against database/cache-backed endpoints. Deliberately excludes /markets/eligibility
// and any chain-mutating route so the test never spams CoinGecko/HyperCore or spends testnet funds.
const PATHS = ['/health/ready', '/api/v1/competitions?limit=20', '/api/v1/leaderboard?limit=50', '/api/v1/evidence', '/api/v1/champions', '/api/v1/stats/network'];

interface Result {
  path: string;
  ok: boolean;
  status: number;
  ms: number;
}

async function once(i: number): Promise<Result> {
  const pathName = PATHS[i % PATHS.length]!;
  const start = performance.now();
  try {
    const res = await fetch(`${API}${pathName}`, { headers: { accept: 'application/json' } });
    await res.arrayBuffer();
    return { path: pathName, ok: res.ok, status: res.status, ms: performance.now() - start };
  } catch {
    return { path: pathName, ok: false, status: 0, ms: performance.now() - start };
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)]!;
}

async function worker(next: () => number, results: Result[]): Promise<void> {
  for (;;) {
    const i = next();
    if (i >= TOTAL_REQUESTS) return;
    results[i] = await once(i);
  }
}

async function main(): Promise<void> {
  const health = await fetch(`${API}/health/ready`).then((r) => r.ok).catch(() => false);
  if (!health) throw new Error(`API is not ready at ${API}/health/ready`);
  const results: Result[] = new Array(TOTAL_REQUESTS);
  let counter = 0;
  const next = () => counter++;
  const started = performance.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker(next, results)));
  const elapsed = (performance.now() - started) / 1000;
  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const errors = results.filter((r) => !r.ok);
  const byPath = new Map<string, { count: number; errors: number; p95: number[] }>();
  for (const r of results) {
    const entry = byPath.get(r.path) ?? { count: 0, errors: 0, p95: [] };
    entry.count++;
    if (!r.ok) entry.errors++;
    entry.p95.push(r.ms);
    byPath.set(r.path, entry);
  }
  console.log(`[load] ${TOTAL_REQUESTS} requests, concurrency ${CONCURRENCY}, elapsed ${elapsed.toFixed(2)}s, rps ${(TOTAL_REQUESTS / elapsed).toFixed(1)}`);
  console.log(`[load] latency ms p50=${percentile(latencies, 50).toFixed(1)} p95=${percentile(latencies, 95).toFixed(1)} p99=${percentile(latencies, 99).toFixed(1)} max=${latencies[latencies.length - 1]?.toFixed(1) ?? '0'}`);
  for (const [pathName, entry] of byPath) {
    entry.p95.sort((a, b) => a - b);
    console.log(`[load] ${pathName}: n=${entry.count} errors=${entry.errors} p95=${percentile(entry.p95, 95).toFixed(1)}ms`);
  }
  if (errors.length > 0) {
    const sample = errors.slice(0, 3).map((e) => `${e.path} -> ${e.status}`).join(', ');
    throw new Error(`${errors.length} request(s) failed: ${sample}`);
  }
  console.log('[load] BOUNDARY READ LOAD PASSED (no external provider or chain calls placed)');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
