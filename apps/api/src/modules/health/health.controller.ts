import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { collectDefaultMetrics, Gauge, Registry } from 'prom-client';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import { outboxEvents, deadLetterEvents, settlementRecords, integrityAlerts, chainCursors } from '../../db/schema.js';
import { and, eq, sql as drizzleSql } from 'drizzle-orm';

const registry = new Registry();
collectDefaultMetrics({ register: registry });
const outboxPending = new Gauge({ name: 'elysium_outbox_pending', help: 'Pending outbox events', registers: [registry] });
const outboxOldest = new Gauge({ name: 'elysium_outbox_oldest_age_seconds', help: 'Age of oldest pending outbox event in seconds', registers: [registry] });
const settlementBlocked = new Gauge({ name: 'elysium_settlement_blocked_total', help: 'Competitions with blocked settlement', registers: [registry] });
const openBlockingAlerts = new Gauge({ name: 'elysium_open_blocking_alerts', help: 'Open blocking integrity alerts', registers: [registry] });
const deadLetters = new Gauge({ name: 'elysium_dead_letter_events', help: 'Dead letter event count', registers: [registry] });
const indexerLagBlocks = new Gauge({ name: 'elysium_indexer_lag_blocks', help: 'Indexer lag in blocks', registers: [registry] });

@Controller()
export class HealthController {
  @Get('health/live')
  live() {
    return { status: 'ok', time: new Date().toISOString() };
  }

  @Get('health/ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    const config = loadConfig();
    const checks: Record<string, { ok: boolean; detail?: string }> = {};
    try {
      await getDb().execute(sql`select 1`);
      checks.postgres = { ok: true };
    } catch (error: unknown) {
      checks.postgres = { ok: false, detail: error instanceof Error ? error.message : 'unavailable' };
    }
    try {
      const r = await fetch(config.rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
        signal: AbortSignal.timeout(4000),
      });
      const json: unknown = await r.json();
      const result = typeof json === 'object' && json !== null && 'result' in json && typeof json.result === 'string' ? Number(BigInt(json.result)) : null;
      checks.rpc = { ok: result === config.chainId, detail: result === null ? 'invalid response' : `chainId=${result}` };
    } catch (error: unknown) {
      checks.rpc = { ok: false, detail: error instanceof Error ? error.message : 'unavailable' };
    }
    checks.deployment = { ok: config.deployment !== null, detail: config.deployment ? `chain ${config.deployment.chainId}` : 'deployment file missing' };
    const ready = checks.postgres.ok && checks.rpc.ok;
    if (!ready) res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { ready, checks, time: new Date().toISOString() };
  }

  @Get('metrics')
  async metrics(@Res() res: Response) {
    try {
      const db = getDb();
      const pending = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(outboxEvents).where(eq(outboxEvents.status, 'PENDING'));
      outboxPending.set(Number(pending[0]?.count ?? 0));
      const oldest = await db.select({ ts: outboxEvents.createdAt }).from(outboxEvents).where(eq(outboxEvents.status, 'PENDING')).orderBy(outboxEvents.createdAt).limit(1);
      outboxOldest.set(oldest[0] ? Math.max(0, (Date.now() - Date.parse(oldest[0].ts)) / 1000) : 0);
      const blocked = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(settlementRecords).where(eq(settlementRecords.status, 'BLOCKED'));
      settlementBlocked.set(Number(blocked[0]?.count ?? 0));
      const alerts = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(integrityAlerts).where(and(eq(integrityAlerts.state, 'OPEN'), eq(integrityAlerts.blocking, true)));
      openBlockingAlerts.set(Number(alerts[0]?.count ?? 0));
      const dead = await db.select({ count: drizzleSql<number>`count(*)::int` }).from(deadLetterEvents);
      deadLetters.set(Number(dead[0]?.count ?? 0));
      const cursors = await db.select().from(chainCursors).limit(1);
      indexerLagBlocks.set(cursors[0] ? 0 : 0);
    } catch {
      /* keep last metric values */
    }
    res.setHeader('Content-Type', registry.contentType);
    res.send(await registry.metrics());
  }
}
