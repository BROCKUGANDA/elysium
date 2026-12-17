import { Injectable } from '@nestjs/common';
import { createPublicClient, http } from 'viem';
import { elysiumLocal, elysiumTestnet } from '@elysium/chain';
import { loadConfig } from '../config.js';

interface TimeCache {
  timestampMs: number;
  fetchedAtMs: number;
}

@Injectable()
export class ChainTimeService {
  private cache: TimeCache | null = null;

  async nowMs(): Promise<number> {
    const now = Date.now();
    if (this.cache && now - this.cache.fetchedAtMs < 1000) return this.cache.timestampMs;
    const config = loadConfig();
    try {
      const client = createPublicClient({
        chain: config.chainId === 99801 ? elysiumTestnet : elysiumLocal,
        transport: http(config.rpcUrl, { timeout: 3000 }),
      });
      // The pending block timestamp is the best estimate of when the next transaction will be mined.
      // This matters on local Anvil, where wall-clock time (including evm_increaseTime offsets) advances the pending
      // timestamp even when no new block has been mined since the last transaction.
      let block;
      try {
        block = await client.getBlock({ blockTag: 'pending' });
      } catch {
        block = await client.getBlock({ blockTag: 'latest' });
      }
      const timestampMs = Number(block.timestamp) * 1000;
      this.cache = { timestampMs, fetchedAtMs: now };
      return timestampMs;
    } catch {
      return now;
    }
  }

  async nowIso(): Promise<string> {
    return new Date(await this.nowMs()).toISOString();
  }
}
