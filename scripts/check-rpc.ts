import 'dotenv/config';
import { createPublicClient, http } from 'viem';

const targets = [
  { name: 'active', url: process.env.ELYSIUM_RPC_URL, expected: undefined as number | undefined },
  { name: 'testnet', url: process.env.ELYSIUM_TESTNET_RPC_URL, expected: 99801 },
  { name: 'mainnet', url: process.env.ELYSIUM_MAINNET_RPC_URL, expected: 99901 },
];

let failed = false;
for (const target of targets) {
  if (!target.url) {
    console.log(`${target.name.padEnd(8)} not configured`);
    continue;
  }
  try {
    const client = createPublicClient({ transport: http(target.url, { timeout: 20_000 }) });
    const [chainId, blockNumber] = await Promise.all([client.getChainId(), client.getBlockNumber()]);
    const match = target.expected === undefined || target.expected === chainId;
    if (!match) failed = true;
    console.log(`${target.name.padEnd(8)} chainId=${chainId} block=${blockNumber} ${target.expected === undefined ? '' : match ? 'OK' : `MISMATCH expected ${target.expected}`}`);
  } catch (error) {
    failed = true;
    console.log(`${target.name.padEnd(8)} FAILED ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed) process.exit(1);
