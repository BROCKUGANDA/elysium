#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const root = process.cwd();
const action = process.argv[2] || 'up';
const varDir = path.join(root, 'var');
const pgData = path.join(varDir, 'pgdata');
const pgLog = path.join(varDir, 'pg.log');
const redisLog = path.join(varDir, 'redis.log');
const redisPidFile = path.join(varDir, 'redis.pid');
const PG_PORT = process.env.LOCAL_PG_PORT || '54329';
const REDIS_PORT = process.env.LOCAL_REDIS_PORT || '6379';

function findPgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const candidates = [
    'C:/Program Files/PostgreSQL/17/bin',
    'C:/Program Files/PostgreSQL/16/bin',
    '/usr/lib/postgresql/17/bin',
    '/usr/lib/postgresql/16/bin',
    '/usr/local/bin',
    '/opt/homebrew/bin',
  ];
  for (const c of candidates) {
    if (existsSync(path.join(c, process.platform === 'win32' ? 'initdb.exe' : 'initdb'))) return c;
  }
  return null;
}

function run(bin, args, opts = {}) {
  const exe = process.platform === 'win32' && !bin.endsWith('.exe') && !bin.includes('/') ? `${bin}.exe` : bin;
  return spawnSync(exe, args, { encoding: 'utf8', ...opts });
}

function portOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port: Number(port), host });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(400);
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPort(port, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(port)) return true;
    await sleep(300);
  }
  return false;
}

function stopPg(pgBin) {
  if (!existsSync(pgData)) return;
  run(path.join(pgBin, 'pg_ctl'), ['-D', pgData, '-m', 'fast', 'stop'], { stdio: 'ignore' });
}

function stopRedis() {
  if (!existsSync(redisPidFile)) return;
  const pid = Number(readFileSync(redisPidFile, 'utf8').trim());
  if (pid) {
    try {
      process.kill(pid);
    } catch {
      /* already stopped */
    }
  }
}

async function down() {
  const pgBin = findPgBin();
  if (pgBin) stopPg(pgBin);
  stopRedis();
  console.log('Local services stopped (if running).');
}

async function up() {
  mkdirSync(varDir, { recursive: true });
  if (action === 'down') return down();

  const pgBin = findPgBin();
  if (!pgBin) {
    console.error('PostgreSQL binaries not found. Set PG_BIN to your PostgreSQL bin directory.');
    process.exitCode = 1;
  } else {
    const isWin = process.platform === 'win32';
    const initdb = path.join(pgBin, isWin ? 'initdb.exe' : 'initdb');
    const pgCtl = path.join(pgBin, isWin ? 'pg_ctl.exe' : 'pg_ctl');
    const createdb = path.join(pgBin, isWin ? 'createdb.exe' : 'createdb');
    if (!existsSync(path.join(pgData, 'PG_VERSION'))) {
      mkdirSync(varDir, { recursive: true });
      console.log('Initializing PostgreSQL cluster in var/pgdata ...');
      const init = run(initdb, ['-D', pgData, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C'], { stdio: 'pipe' });
      if (init.status !== 0) {
        console.error('initdb failed:', init.stdout, init.stderr);
        process.exitCode = 1;
      }
    }
    const status = run(pgCtl, ['-D', pgData, 'status'], { stdio: 'ignore' });
    if (status.status !== 0) {
      console.log(`Starting PostgreSQL on 127.0.0.1:${PG_PORT} ...`);
      const start = run(pgCtl, ['-D', pgData, '-o', `-p ${PG_PORT} -h 127.0.0.1`, '-l', pgLog, 'start'], { stdio: 'ignore' });
      if (start.status !== 0) {
        console.error('pg_ctl start failed:');
        try {
          console.error(readFileSync(pgLog, 'utf8').slice(-2000));
        } catch {}
        process.exitCode = 1;
      }
    }
    if (await waitPort(PG_PORT)) {
      const psql = path.join(pgBin, isWin ? 'psql.exe' : 'psql');
      const check = run(psql, ['-h', '127.0.0.1', '-p', PG_PORT, '-U', 'postgres', '-d', 'postgres', '-tAc', "SELECT 1 FROM pg_database WHERE datname='elysium'"], { stdio: 'pipe' });
      if (check.status === 0 && !check.stdout.trim().includes('1')) {
        const created = run(createdb, ['-h', '127.0.0.1', '-p', PG_PORT, '-U', 'postgres', 'elysium'], { stdio: 'pipe' });
        if (created.status !== 0) console.error('createdb elysium:', created.stderr);
      }
      console.log(`PostgreSQL ready: postgresql://postgres@127.0.0.1:${PG_PORT}/elysium`);
    } else {
      console.error('PostgreSQL did not become ready.');
      process.exitCode = 1;
    }
  }

  if (!(await portOpen(REDIS_PORT))) {
    console.log(`Starting Redis on 127.0.0.1:${REDIS_PORT} ...`);
    const logFd = openSync(redisLog, 'a');
    const child = spawn('redis-server', ['--port', String(REDIS_PORT), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no'], {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    });
    child.unref();
    writeFileSync(redisPidFile, String(child.pid ?? ''));
    if (await waitPort(REDIS_PORT)) console.log(`Redis ready: redis://127.0.0.1:${REDIS_PORT}`);
    else console.log('Redis did not become ready; continuing without Redis (some features degrade).');
  } else {
    console.log(`Redis already running on 127.0.0.1:${REDIS_PORT}`);
  }
}

up().catch((error) => {
  console.error(error);
  process.exit(1);
});
