import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createPublicClient, http } from 'viem';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), override: false });

type Gate = { name: string; ok: boolean; detail: string };
const gates: Gate[] = [];
const gate = (name: string, ok: boolean, detail: string) => gates.push({ name, ok, detail });

gate('ALLOW_MAINNET', process.env.ALLOW_MAINNET === 'true', 'Explicit mainnet opt-in is required; current value is not true.');

if (process.env.ELYSIUM_MAINNET_RPC_URL) {
  try {
    const client = createPublicClient({ transport: http(process.env.ELYSIUM_MAINNET_RPC_URL, { timeout: 20_000 }) });
    const chainId = await client.getChainId();
    gate('Mainnet RPC identity', chainId === 99901, chainId === 99901 ? 'eth_chainId = 99901.' : `Unexpected chain id ${chainId}.`);
  } catch (error) {
    gate('Mainnet RPC identity', false, `RPC check failed: ${error instanceof Error ? error.message : String(error)}`);
  }
} else {
  gate('Mainnet RPC identity', false, 'ELYSIUM_MAINNET_RPC_URL is not configured.');
}

const deploymentPath = path.join(root, 'deployments', '99901.json');
gate('Mainnet deployment artifact', existsSync(deploymentPath), existsSync(deploymentPath) ? 'deployments/99901.json exists.' : 'No mainnet deployment; nothing has been deployed.');

const readSignoff = (file: string, required: string[]): string | null => {
  const full = path.join(root, file);
  if (!existsSync(full)) return `${file} is missing.`;
  try {
    const json = JSON.parse(readFileSync(full, 'utf8')) as Record<string, unknown>;
    const missing = required.filter((key) => !json[key]);
    return missing.length ? `${file} is missing: ${missing.join(', ')}.` : null;
  } catch {
    return `${file} is not valid JSON.`;
  }
};

const auditIssue = readSignoff('docs/audit/mainnet-signoff.json', ['auditFirm', 'reportHash', 'signedAt', 'scope']);
gate('Independent contract audit', auditIssue === null, auditIssue ?? 'Independent audit sign-off present.');

const legalIssue = readSignoff('docs/legal/mainnet-signoff.json', ['counsel', 'jurisdictions', 'custodyPartner', 'licenses', 'signedAt']);
gate('Legal, licensing and custody review', legalIssue === null, legalIssue ?? 'Counsel and custody sign-off present.');

gate('Custody provider', Boolean(process.env.CUSTODY_PROVIDER), 'No regulated custody provider is configured.');

const probePath = path.join(root, 'var', 'probes', 'el1read.json');
let el1read = 'EL1Read probe has not been run.';
let el1readOk = false;
if (existsSync(probePath)) {
  try {
    const probe = JSON.parse(readFileSync(probePath, 'utf8')) as { status?: string; reason?: string };
    el1readOk = probe.status === 'ACTIVE';
    el1read = `EL1Read probe: ${probe.status ?? 'UNKNOWN'}${probe.reason ? ` (${probe.reason})` : ''}.`;
  } catch {
    el1read = 'EL1Read probe file is invalid.';
  }
}
gate('EL1Read execution interface', el1readOk, el1read);

console.log('ELYSIUM · MAINNET READINESS GATE\n');
for (const g of gates) console.log(`${g.ok ? 'PASS   ' : 'BLOCKED'}  ${g.name.padEnd(34)} ${g.detail}`);
const blocked = gates.filter((g) => !g.ok).length;
console.log(`\n${blocked === 0 ? 'READY' : 'BLOCKED'} · ${gates.length - blocked}/${gates.length} gates satisfied`);
console.log('This script performs no transactions.');
if (blocked > 0) process.exit(1);
