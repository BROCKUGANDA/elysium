import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { deployTo } from './deploy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env'), override: false });

const RPC = process.env.ELYSIUM_RPC_URL || 'http://127.0.0.1:8545';
const PORT = Number(new URL(RPC).port || 8545);

function portOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host: '127.0.0.1' });
    const done = (v: boolean) => {
      socket.destroy();
      resolve(v);
    };
    socket.setTimeout(400);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

async function chainId(): Promise<number | null> {
  try {
    const res = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    if (typeof json === 'object' && json !== null && 'result' in json && typeof json.result === 'string') {
      return Number(BigInt(json.result));
    }
    return null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const varDir = path.join(ROOT, 'var');
  mkdirSync(varDir, { recursive: true });
  const pidFile = path.join(varDir, 'anvil.pid');
  const logFile = path.join(varDir, 'anvil.log');

  let id = await chainId();
  if (id === null) {
    console.log(`Starting Anvil on 127.0.0.1:${PORT} ...`);
    const fd = openSync(logFile, 'a');
    const child = spawn('anvil', ['--chain-id', '31337', '--port', String(PORT), '--host', '127.0.0.1', '--silent'], {
      detached: true,
      stdio: ['ignore', fd, fd],
      windowsHide: true,
    });
    child.unref();
    closeSync(fd);
    writeFileSync(pidFile, String(child.pid ?? ''));
    for (let i = 0; i < 40; i += 1) {
      await new Promise((r) => setTimeout(r, 250));
      if (await portOpen(PORT)) break;
    }
    id = await chainId();
  }
  if (id === null) {
    const log = existsSync(logFile) ? readFileSync(logFile, 'utf8').slice(-1000) : '';
    throw new Error(`Anvil did not start on ${RPC}. ${log}`);
  }
  if (id !== 31337) throw new Error(`RPC ${RPC} is chain ${id}, expected local Anvil 31337`);
  console.log('Anvil chain 31337 is ready.');
  await deployTo('local');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
