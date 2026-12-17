import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const ProbeSchema = z.object({
  status: z.enum(['ACTIVE', 'UNAVAILABLE', 'UNVERIFIED']),
  checkedAt: z.string().optional(),
  reason: z.string().optional(),
  quickstartUrl: z.string().optional(),
  candidateAddresses: z.array(z.string()).optional(),
});

export interface El1ReadProbe {
  status: 'ACTIVE' | 'UNAVAILABLE' | 'UNVERIFIED';
  checkedAt: string | null;
  reason: string;
}

export interface El1ReadVenueBook {
  available: boolean;
  source: 'EL1_READ';
  asset: string;
  midPrice: string | null;
  sourceTimestamp: string | null;
  sourceBlock: string | null;
  reason?: string;
}

/**
 * EL1Read is gated by the integration probe. There is intentionally no fallback ABI or guessed precompile address.
 * When the official quickstart is not published and verified on-chain, this provider fails closed and the market
 * service uses the HyperCore testnet Info API venue plane with an explicit source badge.
 */
export class El1ReadProvider {
  private readonly probe: El1ReadProbe;

  constructor(projectRoot: string) {
    this.probe = this.readProbe(projectRoot);
  }

  private readProbe(projectRoot: string): El1ReadProbe {
    const file = path.join(projectRoot, 'var', 'probes', 'el1read.json');
    if (!existsSync(file)) {
      return { status: 'UNAVAILABLE', checkedAt: null, reason: 'EL1Read probe has not been run (missing var/probes/el1read.json)' };
    }
    try {
      const parsed = ProbeSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
      if (!parsed.success) return { status: 'UNVERIFIED', checkedAt: null, reason: 'Invalid EL1Read probe file' };
      return {
        status: parsed.data.status,
        checkedAt: parsed.data.checkedAt ?? null,
        reason: parsed.data.reason ?? 'No reason recorded',
      };
    } catch {
      return { status: 'UNVERIFIED', checkedAt: null, reason: 'Unreadable EL1Read probe file' };
    }
  }

  getProbe(): El1ReadProbe {
    return this.probe;
  }

  isActive(): boolean {
    return this.probe.status === 'ACTIVE';
  }

  async readVenueBook(asset: string): Promise<El1ReadVenueBook> {
    if (!this.isActive()) {
      return {
        available: false,
        source: 'EL1_READ',
        asset,
        midPrice: null,
        sourceTimestamp: null,
        sourceBlock: null,
        reason: `EL1Read ${this.probe.status}: ${this.probe.reason}`,
      };
    }
    // A verified official ABI generator is a prerequisite before this branch can be implemented.
    // Until then an ACTIVE probe without a generated adapter remains unavailable instead of guessing calldata.
    return {
      available: false,
      source: 'EL1_READ',
      asset,
      midPrice: null,
      sourceTimestamp: null,
      sourceBlock: null,
      reason: 'EL1Read probe is ACTIVE but no verified adapter has been generated from the official quickstart; using labeled fallback.',
    };
  }
}
