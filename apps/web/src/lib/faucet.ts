'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Abi, Address } from 'viem';
import { abiFor } from '@elysium/chain';
import { apiErrorMessage } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { useWallet } from '@/lib/wallet';

interface StakeTokenFaucet {
  balance: string | null;
  busy: boolean;
  error: string | null;
  available: boolean;
  claim: () => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Shared testnet tUSDC faucet state: balance of the stake token, claim through
 * the deployed TestnetFaucet and the cooldown/error surface every caller needs.
 */
export function useStakeTokenFaucet(): StakeTokenFaucet {
  const { address, systemConfig, publicClient, writeContract, notify, loadConfig } = useWallet();
  const [balance, setBalance] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!systemConfig) void loadConfig();
  }, [systemConfig, loadConfig]);

  const refresh = useCallback(async () => {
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
    void refresh();
  }, [refresh]);

  const claim = useCallback(async () => {
    if (!address) {
      setError('Connect a wallet to claim.');
      return;
    }
    if (!systemConfig?.contracts.testnetFaucet) {
      setError('Faucet is unavailable in this environment.');
      return;
    }
    if (!publicClient) {
      setError('Wallet is not ready. Reconnect and retry.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const hash = await writeContract(abiFor('TestnetFaucet') as Abi, systemConfig.contracts.testnetFaucet as Address, 'claimFor', [address]);
      notify(`Testnet tUSDC claimed: ${shortAddress(hash)}`, 'success');
      await publicClient.waitForTransactionReceipt({ hash });
      await refresh();
    } catch (e: unknown) {
      const message = apiErrorMessage(e);
      setError(/cooldown/i.test(message) ? 'Faucet cooldown: this address already claimed in the last 24 hours.' : message);
    } finally {
      setBusy(false);
    }
  }, [address, systemConfig, publicClient, writeContract, notify, refresh]);

  return {
    balance,
    busy,
    error,
    available: Boolean(systemConfig?.contracts.testnetFaucet) && (systemConfig?.features?.ENABLE_FAUCET ?? true),
    claim,
    refresh,
  };
}
