import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { FEATURE_FLAGS, type FeatureFlag } from '@elysium/shared';
import type { ChainDeployment } from '@elysium/chain';

export type { ChainDeployment };
export type AppEnv = 'local' | 'testnet' | 'production';
export type ChainEnv = 'local' | 'testnet' | 'production';

export interface AppConfig {
  projectRoot: string;
  appEnv: AppEnv;
  appUrl: string;
  apiPort: number;
  databaseUrl: string;
  redisUrl: string | null;
  redpandaBrokers: string[];
  redpandaTopic: string;
  redpandaClientId: string;
  evidenceDir: string;
  chainEnv: ChainEnv;
  chainId: number;
  rpcUrl: string;
  fallbackRpcs: string[];
  chainLogRange: number;
  explorerUrl: string;
  hypercoreEvidenceUrl: string;
  hypercoreMarketUrl: string;
  coingeckoMode: 'demo' | 'pro';
  coingeckoApiKey: string | null;
  sessionSecret: string;
  csrfSecret: string;
  resendApiKey: string;
  emailFrom: string;
  emailReplyTo: string | null;
  attestorPrivateKey: string | null;
  attestorAddresses: string[];
  deployerPrivateKey: string | null;
  treasuryAddress: string | null;
  restrictedJurisdictions: string[];
  enableDemoSeed: boolean;
  flags: Record<FeatureFlag, boolean>;
  localDevWalletKeys: string[];
  deployment: ChainDeployment | null;
  allTransactionsDisabledReason: string | null;
}

let cachedRoot: string | null = null;
let cachedConfig: AppConfig | null = null;

export function findProjectRoot(start = process.cwd()): string {
  let dir = path.resolve(start);
  for (let i = 0; i < 8; i += 1) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(start);
}

export function getProjectRoot(): string {
  if (cachedRoot) return cachedRoot;
  cachedRoot = findProjectRoot();
  return cachedRoot;
}

function loadEnv(): void {
  const root = getProjectRoot();
  const envPath = path.join(root, '.env');
  if (existsSync(envPath)) {
    // Treat an empty environment variable as unset so a stale/blank shell value
    // does not mask the value configured in .env. Non-empty env vars still win.
    const parsed = dotenv.parse(readFileSync(envPath));
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] === undefined || process.env[key] === '') process.env[key] = value;
    }
  }
  dotenv.config({ override: false });
}

function env(key: string, fallback = ''): string {
  return process.env[key] ?? fallback;
}

function envFlag(key: string, fallback: boolean): boolean {
  const raw = process.env[key];
  if (raw === undefined) return fallback;
  return raw === 'true' || raw === '1';
}

function chainDefaults(chainEnv: ChainEnv): { chainId: number; rpcUrl: string; explorerUrl: string } {
  if (chainEnv === 'testnet') {
    return {
      chainId: 99801,
      rpcUrl: env('ELYSIUM_RPC_URL') || 'https://testnet-rpc.elysium.kinetiq.xyz',
      explorerUrl: env('ELYSIUM_EXPLORER_URL') || 'https://elysium.kinetiq.xyz/testnet-explorer',
    };
  }
  if (chainEnv === 'local') {
    return {
      chainId: 31337,
      rpcUrl: env('ELYSIUM_RPC_URL') || 'http://127.0.0.1:8545',
      explorerUrl: env('ELYSIUM_EXPLORER_URL') || 'http://127.0.0.1:8545',
    };
  }
  return {
    chainId: 99901,
    rpcUrl: env('ELYSIUM_RPC_URL') || 'https://rpc.elysium.kinetiq.xyz',
    explorerUrl: env('ELYSIUM_EXPLORER_URL') || 'https://elysium.kinetiq.xyz/explorer',
  };
}

export function readDeployment(projectRoot: string, chainId: number): ChainDeployment | null {
  const file = path.join(projectRoot, 'deployments', `${chainId}.json`);
  if (!existsSync(file)) return null;
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof raw !== 'object' || raw === null) return null;
    const record = raw as Record<string, unknown>;
    if (record.chainId !== chainId || typeof record.contracts !== 'object' || record.contracts === null) return null;
    return raw as unknown as ChainDeployment;
  } catch {
    return null;
  }
}

export function loadConfig(): AppConfig {
  if (cachedConfig) return cachedConfig;
  loadEnv();
  const projectRoot = getProjectRoot();
  const appEnvRaw = env('APP_ENV', 'local');
  if (appEnvRaw !== 'local' && appEnvRaw !== 'testnet' && appEnvRaw !== 'production') {
    throw new Error(`Invalid APP_ENV: ${appEnvRaw}`);
  }
  const appEnv: AppEnv = appEnvRaw;
  const chainEnvRaw = env('CHAIN_ENV', appEnv === 'production' ? 'production' : appEnv === 'testnet' ? 'testnet' : 'local');
  if (chainEnvRaw !== 'local' && chainEnvRaw !== 'testnet' && chainEnvRaw !== 'production') {
    throw new Error(`Invalid CHAIN_ENV: ${chainEnvRaw}`);
  }
  const chainEnv: ChainEnv = chainEnvRaw;
  const allowMainnet = envFlag('ALLOW_MAINNET', false);
  if (allowMainnet || chainEnv === 'production' || appEnv === 'production') {
    throw new Error('Mainnet/production mode is disabled (ALLOW_MAINNET=false). Canonical USDC, real-money prize pools, and mainnet deployment require legal, custody, compliance and independent audit sign-off.');
  }
  const defaults = chainDefaults(chainEnv);
  const flags = FEATURE_FLAGS.reduce(
    (acc, flag) => {
      acc[flag] = envFlag(flag, flag !== 'ENABLE_TEAM_DUELS');
      return acc;
    },
    {} as Record<FeatureFlag, boolean>,
  );
  const evidenceDirRaw = env('EVIDENCE_DIR', 'var/evidence');
  const config: AppConfig = {
    projectRoot,
    appEnv,
    appUrl: env('APP_URL', 'http://localhost:3000'),
    apiPort: Number(env('API_PORT', '4000')),
    databaseUrl: env('DATABASE_URL', 'postgresql://postgres@127.0.0.1:54329/elysium'),
    redisUrl: env('REDIS_URL') || null,
    redpandaBrokers: env('REDPANDA_BROKERS')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    redpandaTopic: env('REDPANDA_TOPIC', 'elysium.events'),
    redpandaClientId: env('REDPANDA_CLIENT_ID', 'elysium'),
    evidenceDir: path.isAbsolute(evidenceDirRaw) ? evidenceDirRaw : path.join(projectRoot, evidenceDirRaw),
    chainEnv,
    chainId: defaults.chainId,
    rpcUrl: env('ELYSIUM_RPC_URL') || defaults.rpcUrl,
    fallbackRpcs: env('ELYSIUM_RPC_FALLBACK_URLS')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    chainLogRange: Math.max(1, Math.min(100_000, Number(env('CHAIN_LOG_RANGE', '2000')) || 2000)),
    explorerUrl: env('ELYSIUM_EXPLORER_URL') || defaults.explorerUrl,
    hypercoreEvidenceUrl: env('HYPERCORE_EVIDENCE_URL', chainEnv === 'local' ? 'https://api.hyperliquid-testnet.xyz/info' : 'https://api.hyperliquid-testnet.xyz/info'),
    hypercoreMarketUrl: env('HYPERCORE_MARKET_URL', 'https://api.hyperliquid.xyz/info'),
    coingeckoMode: env('COINGECKO_MODE', 'demo') === 'pro' ? 'pro' : 'demo',
    coingeckoApiKey: env('COINGECKO_API_KEY') || null,
    sessionSecret: env('SESSION_SECRET', ''),
    csrfSecret: env('CSRF_SECRET', ''),
    resendApiKey: env('RESEND_API_KEY'),
    emailFrom: env('EMAIL_FROM', 'ELYSIUM <arena@elysium.aiazimara.com>'),
    emailReplyTo: env('EMAIL_REPLY_TO') || null,
    attestorPrivateKey: env('ATTESTOR_PRIVATE_KEY') || null,
    attestorAddresses: env('ATTESTOR_ADDRESSES')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    deployerPrivateKey: env('DEPLOYER_PRIVATE_KEY') || null,
    treasuryAddress: env('TREASURY_ADDRESS') || null,
    restrictedJurisdictions: env('RESTRICTED_JURISDICTIONS')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean),
    enableDemoSeed: envFlag('ENABLE_DEMO_SEED', false),
    flags,
    localDevWalletKeys: env('LOCAL_DEV_WALLET_KEYS')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    deployment: readDeployment(projectRoot, defaults.chainId),
    allTransactionsDisabledReason: null,
  };
  if (config.sessionSecret.length < 24) throw new Error('SESSION_SECRET must be at least 24 characters');
  if (config.csrfSecret.length < 24) throw new Error('CSRF_SECRET must be at least 24 characters');
  if (chainEnv === 'testnet' && config.coingeckoMode === 'pro' && !config.coingeckoApiKey) {
    throw new Error('COINGECKO_API_KEY is required when COINGECKO_MODE=pro');
  }
  cachedConfig = config;
  return config;
}

export function resetConfigCache(): void {
  cachedConfig = null;
}
