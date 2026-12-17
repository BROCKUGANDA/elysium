import { Kafka, logLevel, type Producer } from 'kafkajs';

/**
 * Redpanda / Kafka adapter for the transactional outbox relay.
 *
 * The worker publishes every outbox row to the `elysium.events` topic before
 * marking it PUBLISHED. Consumers are expected to be idempotent on `eventId`
 * (the relay is at-least-once when a publish succeeds but the DB update fails).
 */

export interface RedpandaConfig {
  brokers: string[];
  topic: string;
  clientId: string;
}

export interface RedpandaEventEnvelope {
  eventId: string;
  type: string;
  schemaVersion: number;
  aggregateType: string;
  aggregateId: string;
  participantId: string | null;
  eventTimestamp: string;
  sourceTimestamp: string;
  correlationId: string;
  idempotencyKey: string;
  source: string;
  evidenceRef: string | null;
  payload: Record<string, unknown>;
  streamedAt: string;
}

export interface RedpandaProbeResult {
  ok: boolean;
  latencyMs: number;
  clusterId?: string;
  controllerId?: number | null;
  brokersOnline?: number;
  topicCount?: number;
  topicExists?: boolean;
  partitions?: number;
  error?: string;
}

export function redpandaConfigFrom(config: { redpandaBrokers: string[]; redpandaTopic: string; redpandaClientId: string }): RedpandaConfig | null {
  if (!config.redpandaBrokers.length) return null;
  return {
    brokers: [...config.redpandaBrokers],
    topic: config.redpandaTopic || 'elysium.events',
    clientId: config.redpandaClientId || 'elysium',
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createKafka(config: RedpandaConfig, clientIdSuffix: string): Kafka {
  return new Kafka({
    clientId: `${config.clientId}${clientIdSuffix}`,
    brokers: config.brokers,
    logLevel: logLevel.NOTHING,
  });
}

export class RedpandaEventStream {
  private readonly kafka: Kafka;
  private producer: Producer | null = null;
  private connecting: Promise<Producer> | null = null;

  constructor(private readonly config: RedpandaConfig) {
    this.kafka = createKafka(config, '');
  }

  /** Creates the events topic when absent and opens the producer. */
  async connect(): Promise<void> {
    const admin = this.kafka.admin();
    await admin.connect();
    try {
      await admin.createTopics({
        waitForLeaders: true,
        topics: [{ topic: this.config.topic, numPartitions: 3, replicationFactor: 1 }],
      });
    } catch (error: unknown) {
      // Topic already exists is the expected steady state.
      if (!/already exists|TOPIC_ALREADY_EXISTS/i.test(errorMessage(error))) throw error;
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
    await this.ensureProducer();
  }

  private async ensureProducer(): Promise<Producer> {
    if (this.producer) return this.producer;
    if (!this.connecting) {
      this.connecting = (async () => {
        const producer = this.kafka.producer({ allowAutoTopicCreation: true, idempotent: true });
        await producer.connect();
        this.producer = producer;
        return producer;
      })().finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting;
  }

  /** Publishes one outbox event. Throws when the broker does not acknowledge it. */
  async publish(envelope: Omit<RedpandaEventEnvelope, 'streamedAt'>): Promise<void> {
    const producer = await this.ensureProducer();
    try {
      const message: RedpandaEventEnvelope = { ...envelope, streamedAt: new Date().toISOString() };
      await producer.send({
        topic: this.config.topic,
        acks: -1,
        messages: [{ key: envelope.aggregateId, value: JSON.stringify(message) }],
      });
    } catch (error: unknown) {
      await this.resetProducer();
      throw error;
    }
  }

  private async resetProducer(): Promise<void> {
    const producer = this.producer;
    this.producer = null;
    if (producer) await producer.disconnect().catch(() => undefined);
  }

  async close(): Promise<void> {
    await this.resetProducer();
  }
}

let cachedProbe: { key: string; at: number; result: RedpandaProbeResult } | null = null;

/** Probes cluster metadata and the events topic. Never throws. */
export async function probeRedpanda(config: RedpandaConfig, cacheTtlMs = 15_000): Promise<RedpandaProbeResult> {
  const key = `${config.brokers.join(',')}|${config.topic}`;
  const now = Date.now();
  if (cachedProbe && cachedProbe.key === key && now - cachedProbe.at < cacheTtlMs) return cachedProbe.result;

  const started = now;
  const kafka = new Kafka({
    clientId: `${config.clientId}-health`,
    brokers: config.brokers,
    logLevel: logLevel.NOTHING,
    connectionTimeout: 2500,
    requestTimeout: 4000,
    retry: { retries: 0 },
  });
  const admin = kafka.admin();
  let result: RedpandaProbeResult;
  try {
    await admin.connect();
    const cluster = await admin.describeCluster();
    const topics = await admin.listTopics();
    const topicExists = topics.includes(config.topic);
    let partitions: number | undefined;
    if (topicExists) {
      const metadata = await admin.fetchTopicMetadata({ topics: [config.topic] });
      partitions = metadata.topics.find((t) => t.name === config.topic)?.partitions.length;
    }
    result = {
      ok: true,
      latencyMs: Date.now() - started,
      clusterId: cluster.clusterId,
      controllerId: cluster.controller,
      brokersOnline: cluster.brokers.length,
      topicCount: topics.length,
      topicExists,
      partitions,
    };
  } catch (error: unknown) {
    result = { ok: false, latencyMs: Date.now() - started, error: errorMessage(error) };
  } finally {
    await admin.disconnect().catch(() => undefined);
  }
  cachedProbe = { key, at: Date.now(), result };
  return result;
}
