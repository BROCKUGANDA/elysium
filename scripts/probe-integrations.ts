import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const root = process.cwd();
const probeDir = path.join(root, 'var', 'probes');
const TESTNET_RPC = process.env.ELYSIUM_RPC_URL || 'https://testnet-rpc.elysium.kinetiq.xyz';
const HYPERCORE_TESTNET = process.env.HYPERCORE_EVIDENCE_URL || 'https://api.hyperliquid-testnet.xyz/info';
const HYPERCORE_MAINNET = process.env.HYPERCORE_MARKET_URL || 'https://api.hyperliquid.xyz/info';
const COINGECKO = 'https://api.coingecko.com/api/v3';

async function rpc(url: string, method: string, params: unknown[] = []): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json: unknown = await res.json();
  if (isObject(json) && json.error) {
    const err = json.error;
    throw new Error(isObject(err) && typeof err.message === 'string' ? err.message : JSON.stringify(err));
  }
  return isObject(json) ? json.result : undefined;
}

interface RpcProbe {
  status: 'ACTIVE' | 'DEGRADED' | 'UNAVAILABLE';
  url: string;
  chainId?: number;
  expectedChainId?: number | null;
  blockNumber?: number;
  latencyMs: number;
  reason?: string;
}

async function probeRpc(url: string, expected?: number): Promise<RpcProbe> {
  const started = Date.now();
  try {
    const chainHex = await rpc(url, 'eth_chainId');
    const blockHex = await rpc(url, 'eth_blockNumber');
    if (typeof chainHex !== 'string' || typeof blockHex !== 'string') throw new Error('Invalid RPC response');
    const chainId = Number(BigInt(chainHex));
    return {
      status: expected && chainId !== expected ? 'DEGRADED' : 'ACTIVE',
      url,
      chainId,
      expectedChainId: expected ?? null,
      blockNumber: Number(BigInt(blockHex)),
      latencyMs: Date.now() - started,
    };
  } catch (error: unknown) {
    return { status: 'UNAVAILABLE', url, reason: errorMessage(error), latencyMs: Date.now() - started };
  }
}

type InfoProbe =
  | { ok: true; latencyMs: number; data: unknown }
  | { ok: false; latencyMs: number; reason: string };

async function postInfo(url: string, body: unknown): Promise<InfoProbe> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: unknown = await res.json();
    return { ok: true, latencyMs: Date.now() - started, data };
  } catch (error: unknown) {
    return { ok: false, latencyMs: Date.now() - started, reason: errorMessage(error) };
  }
}

function universeCount(result: InfoProbe): number | null {
  if (!result.ok || !Array.isArray(result.data)) return null;
  const meta = result.data[0];
  if (!isObject(meta) || !Array.isArray(meta.universe)) return null;
  return meta.universe.length;
}

interface El1Probe {
  status: 'ACTIVE' | 'UNAVAILABLE' | 'UNVERIFIED';
  checkedAt: string;
  reason: string;
  docsChecked?: string[];
  quickstartUrl?: string;
  candidateAddresses?: string[];
}

async function probeEl1Read(): Promise<El1Probe> {
  const checkedAt = new Date().toISOString();
  const docUrls = [
    'https://elysium.kinetiq.xyz/llms.txt',
    'https://elysium.kinetiq.xyz/docs/hypercore-market-data.md',
  ];
  const texts: string[] = [];
  for (const url of docUrls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (res.ok) texts.push(await res.text());
    } catch {
      /* docs unreachable */
    }
  }
  const combined = texts.join('\n');
  const links = [...combined.matchAll(/\[([^\]]*EL1Read[^\]]*)\]\(([^)]+)\)/gi)].map((m) => m[2]);
  const quickstartLink = links.find((href) => /quickstart|el1read/i.test(href));
  if (!quickstartLink) {
    return {
      status: 'UNAVAILABLE',
      checkedAt,
      reason:
        'No EL1Read quickstart link is published in the official docs index (https://elysium.kinetiq.xyz/llms.txt). Docs describe the HyperCore read/write edge as a post-launch upgrade. No guessed address or ABI is used.',
      docsChecked: docUrls,
    };
  }
  try {
    const pageUrl = new URL(quickstartLink, 'https://elysium.kinetiq.xyz').toString();
    const res = await fetch(pageUrl, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) {
      return { status: 'UNAVAILABLE', checkedAt, reason: `Official EL1Read quickstart returned HTTP ${res.status}`, quickstartUrl: pageUrl };
    }
    const text = await res.text();
    if (!/EL1Read/i.test(text)) {
      return {
        status: 'UNAVAILABLE',
        checkedAt,
        reason: 'The advertised EL1Read quickstart URL did not serve EL1Read documentation (placeholder/unrelated page). Treated as unavailable; no address or ABI guessed.',
        quickstartUrl: pageUrl,
      };
    }
    const addresses = [...text.matchAll(/0x[a-fA-F0-9]{40}/g)].map((m) => m[0]);
    const unique = [...new Set(addresses)];
    if (unique.length === 0) {
      return {
        status: 'UNVERIFIED',
        checkedAt,
        reason: 'Official quickstart found but no contract address could be parsed; manual adapter generation required.',
        quickstartUrl: pageUrl,
      };
    }
    return {
      status: 'UNVERIFIED',
      checkedAt,
      reason: 'Official quickstart found. ABI/selectors must be generated by a human-verified generator before activation; no automatic activation.',
      quickstartUrl: pageUrl,
      candidateAddresses: unique,
    };
  } catch (error: unknown) {
    return { status: 'UNAVAILABLE', checkedAt, reason: errorMessage(error) };
  }
}

interface CoinGeckoProbe {
  status: 'ACTIVE' | 'DEGRADED' | 'UNAVAILABLE';
  latencyMs: number;
  assets: Array<{ id: string; symbol: string; currentPriceUsd: number | null; marketCapUsd: number | null; totalVolumeUsd: number | null; lastUpdated: string | null }>;
  reason?: string;
}

const numberOrNull = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const stringOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

async function probeCoinGecko(): Promise<CoinGeckoProbe> {
  const started = Date.now();
  try {
    const res = await fetch(`${COINGECKO}/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw: unknown = await res.json();
    if (!Array.isArray(raw)) throw new Error('Unexpected CoinGecko payload');
    const rows = raw.filter(isObject);
    const assets = rows.map((r) => ({
      id: stringOrNull(r.id) ?? 'unknown',
      symbol: stringOrNull(r.symbol) ?? 'unknown',
      currentPriceUsd: numberOrNull(r.current_price),
      marketCapUsd: numberOrNull(r.market_cap),
      totalVolumeUsd: numberOrNull(r.total_volume),
      lastUpdated: stringOrNull(r.last_updated),
    }));
    return { status: assets.length === 3 ? 'ACTIVE' : 'DEGRADED', latencyMs: Date.now() - started, assets };
  } catch (error: unknown) {
    return { status: 'UNAVAILABLE', reason: errorMessage(error), latencyMs: Date.now() - started, assets: [] };
  }
}

async function main(): Promise<void> {
  await mkdir(probeDir, { recursive: true });
  const fallbacks = (process.env.ELYSIUM_RPC_FALLBACK_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const rpcs = [await probeRpc(TESTNET_RPC, 99801), ...(await Promise.all(fallbacks.map((u) => probeRpc(u))))];
  const [hcTestnet, hcMainnet, cg] = await Promise.all([
    postInfo(HYPERCORE_TESTNET, { type: 'metaAndAssetCtxs' }),
    postInfo(HYPERCORE_MAINNET, { type: 'metaAndAssetCtxs' }),
    probeCoinGecko(),
  ]);
  const el1read = await probeEl1Read();

  const integration = {
    checkedAt: new Date().toISOString(),
    elysiumRpc: rpcs,
    hypercoreEvidence: {
      url: HYPERCORE_TESTNET,
      status: hcTestnet.ok ? 'ACTIVE' : 'UNAVAILABLE',
      latencyMs: hcTestnet.latencyMs,
      universeCount: universeCount(hcTestnet),
      reason: hcTestnet.ok ? undefined : hcTestnet.reason,
    },
    hypercoreReference: {
      url: HYPERCORE_MAINNET,
      status: hcMainnet.ok ? 'ACTIVE' : 'UNAVAILABLE',
      latencyMs: hcMainnet.latencyMs,
      universeCount: universeCount(hcMainnet),
      reason: hcMainnet.ok ? undefined : hcMainnet.reason,
    },
    coingecko: cg,
    el1read: { status: el1read.status, checkedAt: el1read.checkedAt, reason: el1read.reason },
  };

  await writeFile(path.join(probeDir, 'el1read.json'), JSON.stringify(el1read, null, 2));
  await writeFile(path.join(probeDir, 'integration-status.json'), JSON.stringify(integration, null, 2));

  console.log('ELYSIUM integration probe');
  console.log(`  Elysium RPC:        ${rpcs[0]?.status} chain=${rpcs[0]?.chainId ?? 'n/a'} block=${rpcs[0]?.blockNumber ?? 'n/a'}`);
  console.log(`  HyperCore testnet:  ${integration.hypercoreEvidence.status} universe=${integration.hypercoreEvidence.universeCount ?? 'n/a'}`);
  console.log(`  HyperCore mainnet:  ${integration.hypercoreReference.status} universe=${integration.hypercoreReference.universeCount ?? 'n/a'}`);
  console.log(`  CoinGecko:          ${cg.status} ${cg.status === 'ACTIVE' ? `assets=${cg.assets.map((a) => a.symbol).join(',')}` : cg.reason}`);
  console.log(`  EL1Read:            ${el1read.status} — ${el1read.reason}`);
  console.log(`  Evidence:           var/probes/el1read.json, var/probes/integration-status.json`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
