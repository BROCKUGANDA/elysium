import type { Address } from 'viem';
import { ABIS, type ContractName } from './abis.generated.js';

export interface DeploymentContract {
  address: Address;
  blockNumber?: number;
  txHash?: string;
}

export interface ChainDeployment {
  chainId: number;
  rpcUrl: string;
  deployer: Address;
  attestor?: Address;
  treasuryRecipient?: Address;
  contracts: Record<string, DeploymentContract>;
  verified: boolean;
  deployedAt: string;
}

export function contractAddress(deployment: ChainDeployment | null, name: string): Address | null {
  if (!deployment) return null;
  const entry = deployment.contracts[name];
  if (!entry) return null;
  return entry.address;
}

export function abiFor(name: ContractName) {
  return ABIS[name];
}

export { ABIS };
export type { ContractName };
