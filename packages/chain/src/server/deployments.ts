import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { ChainDeployment } from '../contracts.js';

const ContractSchema = z.object({
  address: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  blockNumber: z.number().optional(),
  txHash: z.string().optional(),
});

const DeploymentSchema = z.object({
  chainId: z.number(),
  rpcUrl: z.string(),
  deployer: z.string(),
  attestor: z.string().optional(),
  treasuryRecipient: z.string().optional(),
  contracts: z.record(z.string(), ContractSchema),
  verified: z.boolean(),
  deployedAt: z.string(),
});

export function readDeploymentFile(projectRoot: string, chainId: number): ChainDeployment | null {
  const file = path.join(projectRoot, 'deployments', `${chainId}.json`);
  if (!existsSync(file)) return null;
  try {
    const parsed = DeploymentSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    if (!parsed.success) return null;
    if (parsed.data.chainId !== chainId) return null;
    return parsed.data as unknown as ChainDeployment;
  } catch {
    return null;
  }
}
