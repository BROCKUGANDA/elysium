import { randomUUID } from 'node:crypto';
import { getDb } from '../db/client.js';
import { outboxEvents } from '../db/schema.js';
import { randomHex, type EventType } from '@elysium/shared';

export interface EmitEventInput {
  type: EventType;
  aggregateType: 'competition' | 'tournament' | 'user' | 'account' | 'market' | 'settlement' | 'provider' | 'squad';
  aggregateId: string;
  participantId?: string | null;
  payload: Record<string, unknown>;
  sourceTimestamp?: string;
  correlationId?: string;
  idempotencyKey?: string;
  source?: string;
  evidenceRef?: string | null;
  eventTimestamp?: string;
}

export async function emitEvent(input: EmitEventInput): Promise<void> {
  try {
    const now = new Date().toISOString();
    await getDb()
      .insert(outboxEvents)
      .values({
        eventId: randomUUID(),
        type: input.type,
        schemaVersion: 1,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        participantId: input.participantId ?? null,
        eventTimestamp: input.eventTimestamp ?? now,
        sourceTimestamp: input.sourceTimestamp ?? now,
        correlationId: input.correlationId ?? randomHex(8),
        idempotencyKey: input.idempotencyKey ?? `${input.type}:${input.aggregateId}:${randomUUID()}`,
        source: input.source ?? 'api',
        evidenceRef: input.evidenceRef ?? null,
        payload: input.payload,
        status: 'PENDING',
      })
      .onConflictDoNothing();
  } catch (error: unknown) {
    console.error(`outbox emit failed for ${input.type}:`, error instanceof Error ? error.message : error);
  }
}
