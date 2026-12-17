import { defineChain, type Chain } from 'viem';

export const elysiumLocal: Chain = defineChain({
  id: 31337,
  name: 'Anvil Local',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
  testnet: true,
});

export const elysiumTestnet: Chain = defineChain({
  id: 99801,
  name: 'Elysium Testnet',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://testnet-rpc.elysium.kinetiq.xyz'] } },
  blockExplorers: {
    default: { name: 'Elysium Testnet Explorer', url: 'https://elysium.kinetiq.xyz/testnet-explorer' },
  },
  testnet: true,
});

export function chainForId(chainId: number): Chain {
  return chainId === 99801 ? elysiumTestnet : elysiumLocal;
}
