import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createPublicClient, createWalletClient, defineChain, http, parseAbi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), override: false });
const API = process.env.API_URL || 'http://localhost:4000';
const RPC = process.env.ELYSIUM_RPC_URL || 'http://127.0.0.1:8545';
const chain = defineChain({ id: 31337, name: 'Anvil Local', nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const publicClient = createPublicClient({ chain, transport: http(RPC) });
const deployment = JSON.parse(readFileSync(path.join(root, 'deployments', '31337.json'), 'utf8')) as { chainId: number; contracts: Record<string, { address: Address }> };
if (deployment.chainId !== 31337) throw new Error(`Unexpected deployment chain ${deployment.chainId}`);
const erc20Abi = parseAbi(['function balanceOf(address account) view returns (uint256)']);
const faucetArtifact = JSON.parse(readFileSync(path.join(root, 'packages', 'contracts', 'out', 'TestnetFaucet.sol', 'TestnetFaucet.json'), 'utf8')) as { abi: readonly unknown[] };
const faucetAbi = faucetArtifact.abi as never;

const ACCOUNTS: Array<{ label: string; key: Hex; country: string }> = [
  { label: 'Alice · creator', key: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d', country: 'US' },
  { label: 'Bob · opponent', key: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a', country: 'US' },
];

async function login(account: ReturnType<typeof privateKeyToAccount>): Promise<{ cookie: string; csrf: string }> {
  const address = account.address;
  const nonce = await fetch(`${API}/api/v1/auth/nonce?address=${address}&chainId=31337`).then(async (r) => {
    const j = (await r.json()) as { data?: { message: string }; error?: unknown };
    if (!r.ok || !j.data) throw new Error(`Nonce failed: ${JSON.stringify(j)}`);
    return j.data;
  });
  const signature = await account.signMessage({ message: nonce.message });
  const res = await fetch(`${API}/api/v1/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: nonce.message, signature }) });
  const json = (await res.json()) as { data?: { csrfToken: string }; error?: unknown };
  if (!res.ok || !json.data) throw new Error(`Verify failed: ${JSON.stringify(json)}`);
  return { cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), csrf: json.data.csrfToken };
}

async function main(): Promise<void> {
  for (const entry of ACCOUNTS) {
    const account = privateKeyToAccount(entry.key);
    const { cookie, csrf } = await login(account);
    const eligibility = await fetch(`${API}/api/v1/users/me/eligibility`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-elysium-csrf': csrf },
      body: JSON.stringify({ ageConfirmed: true, country: entry.country }),
    });
    if (!eligibility.ok && eligibility.status !== 403) throw new Error(`Eligibility failed for ${entry.label}: ${await eligibility.text()}`);

    let balance = await publicClient.readContract({
      address: deployment.contracts.TestnetStakeToken!.address,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [account.address],
    });
    if (balance < 100_000_000n) {
      try {
        const owner = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
        const wallet = createWalletClient({ account: owner, chain, transport: http(RPC) });
        const hash = await wallet.writeContract({
          address: deployment.contracts.TestnetFaucet!.address,
          abi: faucetAbi,
          functionName: 'claimFor',
          args: [account.address],
        });
        await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 200 });
        balance = await publicClient.readContract({
          address: deployment.contracts.TestnetStakeToken!.address,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [account.address],
        });
      } catch (error: unknown) {
        console.warn(`[seed] Faucet claim failed for ${entry.label} (cooldown or already funded): ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    console.log(`[seed] ${entry.label}: ${account.address} · tUSDC=${(Number(balance) / 1e6).toFixed(2)} · eligibility=${eligibility.ok ? 'confirmed' : 'restricted/skipped'}`);
  }
  console.log('[seed] Local accounts are ready. No fake competitions or fabricated performance were inserted.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
