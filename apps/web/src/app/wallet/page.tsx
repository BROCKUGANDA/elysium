'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { Abi, Address } from 'viem';
import { abiFor } from '@elysium/chain';
import { useWallet } from '@/lib/wallet';
import { apiErrorMessage, APP_ENV } from '@/lib/api';
import { EmptyState, ErrorBanner, PageHeader, Panel, Stat } from '@/components/ui';
import { PageTransition } from '@/components/motion';
import { formatBaseUnits, formatDateTime, shortAddress } from '@/lib/format';

export default function WalletPage() {
  const { sessionUser, address, systemConfig, publicClient, writeContract, notify, loadConfig } = useWallet();
  const envLabel = APP_ENV === 'local' ? 'Local Anvil devnet' : APP_ENV === 'testnet' ? 'Elysium testnet 99801' : 'Elysium mainnet 99901';
  const [balance, setBalance] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!systemConfig) void loadConfig();
  }, [systemConfig, loadConfig]);

  const loadBalance = useCallback(async () => {
    if (!systemConfig?.token?.address || !address || !publicClient) return;
    try {
      const result = await publicClient.readContract({
        address: systemConfig.token.address as Address,
        abi: abiFor('TestnetStakeToken') as Abi,
        functionName: 'balanceOf',
        args: [address],
      });
      setBalance((result as bigint).toString());
      setError(null);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    }
  }, [systemConfig, address, publicClient]);

  useEffect(() => {
    void loadBalance();
  }, [loadBalance]);

  const claimFaucet = async () => {
    if (!address || !systemConfig?.contracts.testnetFaucet || !publicClient) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await writeContract(abiFor('TestnetFaucet') as Abi, systemConfig.contracts.testnetFaucet as Address, 'claimFor', [address]);
      notify(`Testnet tUSDC claimed: ${shortAddress(hash)}`, 'success');
      setTimeout(() => void loadBalance(), 1500);
    } catch (e: unknown) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!sessionUser || !address) {
    return (
      <PageTransition>
        <PageHeader eyebrow="Wallet" title="Your arena identity" sub="Wallet connectivity, network status, testnet tUSDC balance and faucet." />
        <EmptyState icon="escrow" title="Connect a wallet to open your arena wallet" body="Use the Connect Wallet button in the header. In local development mode you can choose a seeded Anvil account." />
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <PageHeader eyebrow="Wallet" title="Your arena identity" sub="The wallet signs authentication challenges, competition entries, dispute bonds and reward claims." actions={<Link href="/accounts" className="btn btn-ghost">Trading accounts</Link>} />
      {error ? <div className="mb-5"><ErrorBanner message={error} /></div> : null}
      <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <Panel gold className="p-6">
          <div className="eyebrow mb-2">Connected wallet</div>
          <div className="break-all font-mono text-xl text-gold">{address}</div>
          <div className="mt-1 text-xs text-muted">@{sessionUser.handle} · {envLabel}</div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <Stat label="Stake token balance" value={balance === null ? '…' : `${formatBaseUnits(balance)} tUSDC`} icon="rewards" tone="gold" sub={systemConfig?.token?.address ? `Token ${shortAddress(systemConfig.token.address, 8, 5)}` : 'Not deployed'} />
            <Stat label="Network" value={systemConfig ? `Chain ${systemConfig.chainId}` : '…'} icon="league" sub={systemConfig?.rpcUrl ?? ''} />
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className="btn btn-gold" disabled={busy || !systemConfig?.contracts.testnetFaucet} onClick={() => void claimFaucet()}>{busy ? 'Claiming…' : 'Claim testnet tUSDC'}</button>
            <button type="button" className="btn btn-ghost" onClick={() => void loadBalance()}>Refresh balance</button>
          </div>
          {!systemConfig?.contracts.testnetFaucet ? <p className="mt-3 text-[11px] text-muted">Faucet is unavailable in this environment. In testnet mode claim via the deployed testnet faucet; only testnet tUSDC is ever used.</p> : null}
        </Panel>
        <div className="space-y-5">
          <Panel className="p-5">
            <div className="eyebrow mb-2">What your wallet authorizes</div>
            <ul className="space-y-2.5 text-xs leading-relaxed text-muted">
              <li>• <span className="text-silver">Sign-in:</span> SIWE challenge signature; no gas, no transaction.</li>
              <li>• <span className="text-silver">Competition entry:</span> ERC-20 approval of the exact stake to EntryManager, then a join transaction.</li>
              <li>• <span className="text-silver">Disputes:</span> exact bond approval and openDispute transaction within the dispute window.</li>
              <li>• <span className="text-silver">Rewards:</span> pull-based claim transactions from on-chain allocations.</li>
              <li>• <span className="text-silver">Account linking:</span> message signature proving control of the same address for read-only HyperCore evidence.</li>
            </ul>
            <p className="mt-3 text-[11px] text-muted">ELYSIUM never asks for seed phrases or private keys, and no contract admin can withdraw participant stakes individually.</p>
          </Panel>
          {systemConfig ? (
            <Panel className="p-5">
              <div className="eyebrow mb-3">Deployed contracts</div>
              <div className="space-y-1.5 font-mono text-[11px]">
                {Object.entries(systemConfig.contracts).filter(([, v]) => Boolean(v)).slice(0, 9).map(([key, value]) => (
                  <div key={key} className="flex justify-between gap-3"><span className="text-muted">{key}</span><span className="text-silver">{shortAddress(String(value), 10, 6)}</span></div>
                ))}
              </div>
              <div className="mt-3 text-[10px] text-muted">Source timestamps are recorded separately from ingestion timestamps. Config loaded {formatDateTime(new Date().toISOString()).slice(0, 16)}.</div>
            </Panel>
          ) : null}
        </div>
      </div>
    </PageTransition>
  );
}
