import { describe, expect, it } from 'vitest';
import { abiFor, contractAddress, type ChainDeployment } from '../src/contracts.js';

const deployment: ChainDeployment = {
  chainId: 31337,
  rpcUrl: 'http://127.0.0.1:8545',
  deployer: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  contracts: {
    PrizeDistribution: {
      address: '0x0000000000000000000000000000000000000001',
      blockNumber: 1,
    },
  },
  verified: false,
  deployedAt: '2026-12-17T00:00:00.000Z',
};

describe('chain contract registry', () => {
  it('returns non-empty ABIs for core competition contracts', () => {
    for (const name of ['ElysiumCompetitionFactory', 'CompetitionEscrow', 'SettlementEngine', 'EvidenceCommitment', 'DisputeResolution', 'PrizeDistribution'] as const) {
      const abi = abiFor(name);
      expect(Array.isArray(abi)).toBe(true);
      expect(abi.length).toBeGreaterThan(0);
    }
  });

  it('resolves only deployed contract addresses', () => {
    expect(contractAddress(deployment, 'PrizeDistribution')).toBe('0x0000000000000000000000000000000000000001');
    expect(contractAddress(deployment, 'Unknown')).toBeNull();
    expect(contractAddress(null, 'PrizeDistribution')).toBeNull();
  });
});
