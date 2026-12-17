import { describe, expect, it } from 'vitest';
import { probeRedpanda, redpandaConfigFrom } from '../src/common/event-stream.js';

describe('Redpanda event stream configuration', () => {
  it('is disabled when no brokers are configured', () => {
    expect(redpandaConfigFrom({ redpandaBrokers: [], redpandaTopic: 'elysium.events', redpandaClientId: 'elysium' })).toBeNull();
  });

  it('builds a broker configuration with documented defaults', () => {
    const config = redpandaConfigFrom({ redpandaBrokers: ['redpanda:9092'], redpandaTopic: '', redpandaClientId: '' });
    expect(config).toEqual({ brokers: ['redpanda:9092'], topic: 'elysium.events', clientId: 'elysium' });
  });

  it('reports an unreachable broker as a failed probe instead of throwing', async () => {
    const result = await probeRedpanda({ brokers: ['127.0.0.1:1'], topic: 'elysium.events', clientId: 'elysium-test' }, 0);
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  }, 15_000);
});
