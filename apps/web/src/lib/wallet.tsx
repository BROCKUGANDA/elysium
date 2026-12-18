'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  http,
  type Abi,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { abiFor } from '@elysium/chain';
import { api, apiErrorMessage, APP_ENV, setStoredCsrf } from './api';
import type { SessionUser, SystemConfig, TransactionPlan } from './types';

const CHAIN_ENV = process.env.NEXT_PUBLIC_CHAIN_ENV || 'local';
const WALLETCONNECT_PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? '';
const RPC_URL = CHAIN_ENV === 'testnet' ? process.env.NEXT_PUBLIC_ELYSIUM_RPC_URL || 'https://testnet-rpc.elysium.kinetiq.xyz' : 'http://127.0.0.1:8545';

const activeChain: Chain = defineChain({
  id: CHAIN_ENV === 'testnet' ? 99801 : 31337,
  name: CHAIN_ENV === 'testnet' ? 'Elysium Testnet' : 'Anvil Local',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

interface LocalAccountOption {
  label: string;
  hint: string;
  privateKey: Hex;
}

const LOCAL_ACCOUNTS: LocalAccountOption[] =
  APP_ENV === 'local'
    ? [
        { label: 'Alice', hint: 'Anvil account #1 · creator', privateKey: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d' },
        { label: 'Bob', hint: 'Anvil account #2 · opponent', privateKey: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a' },
      ]
    : [];

interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface Eip6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}

interface Eip6963Announcement {
  info: Eip6963ProviderInfo;
  provider: Eip1193Provider;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

interface WalletContextValue {
  sessionUser: SessionUser | null;
  address: Address | null;
  chain: Chain;
  rpcUrl: string;
  localAccounts: Array<{ label: string; hint: string; address: Address }>;
  connecting: boolean;
  walletKind: 'local' | 'injected' | null;
  wallets: Array<{ id: string; name: string; icon: string }>;
  walletConnectAvailable: boolean;
  connectWallet: (id: string) => Promise<void>;
  connectWalletConnect: () => Promise<void>;
  publicClient: PublicClient;
  walletClient: WalletClient | null;
  systemConfig: SystemConfig | null;
  connectLocal: (index: number) => Promise<void>;
  connectInjected: () => Promise<void>;
  disconnect: () => Promise<void>;
  refreshSession: () => Promise<void>;
  loadConfig: () => Promise<SystemConfig | null>;
  sendPlan: (plan: TransactionPlan) => Promise<Hex>;
  writeContract: (abi: Abi, address: Address, functionName: string, args: readonly unknown[]) => Promise<Hex>;
  signMessage: (message: string) => Promise<Hex>;
  notify: (message: string, tone?: ToastItem['tone']) => void;
}

const WalletContext = createContext<WalletContextValue | null>(null);
const publicClient = createPublicClient({ chain: activeChain, transport: http(RPC_URL) });

const LOCAL_DERIVED = LOCAL_ACCOUNTS.map((a) => ({ ...a, account: privateKeyToAccount(a.privateKey), address: privateKeyToAccount(a.privateKey).address }));

export function WalletProvider({ children }: { children: ReactNode }) {
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [walletClient, setWalletClient] = useState<WalletClient | null>(null);
  const [walletKind, setWalletKind] = useState<'local' | 'injected' | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [systemConfig, setSystemConfig] = useState<SystemConfig | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [wallets, setWallets] = useState<Array<{ id: string; name: string; icon: string }>>([]);
  const announcedProviders = useRef(new Map<string, Eip1193Provider>());
  const toastCounter = useRef(0);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    toastCounter.current += 1;
    const id = toastCounter.current;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5200);
  }, []);

  const loadConfig = useCallback(async (): Promise<SystemConfig | null> => {
    try {
      const config = await api<SystemConfig>('/api/v1/system/config');
      setSystemConfig(config);
      return config;
    } catch {
      return null;
    }
  }, []);

  const finishSignIn = useCallback(async (signer: Address, signMessage: (message: string) => Promise<Hex>, client: WalletClient, kind: 'local' | 'injected') => {
    const nonce = await api<{ message: string }>(`/api/v1/auth/nonce?address=${signer}&chainId=${activeChain.id}`);
    const signature = await signMessage(nonce.message);
    const result = await api<{ user: SessionUser; csrfToken: string }>('/api/v1/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ message: nonce.message, signature }),
    });
    setStoredCsrf(result.csrfToken);
    setSessionUser(result.user);
    setAddress(signer);
    setWalletClient(client);
    setWalletKind(kind);
    notify(`Signed in as @${result.user.handle}`, 'success');
  }, [notify]);

  const refreshSession = useCallback(async () => {
    try {
      const res = await api<{ user: SessionUser }>('/api/v1/auth/me');
      setSessionUser(res.user);
      setAddress(res.user.walletAddress as Address);
      if (APP_ENV === 'local') {
        const match = LOCAL_DERIVED.find((a) => a.address.toLowerCase() === res.user.walletAddress.toLowerCase());
        if (match) {
          setWalletClient(createWalletClient({ account: match.account, chain: activeChain, transport: http(RPC_URL) }));
          setWalletKind('local');
        }
      }
    } catch {
      setSessionUser(null);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
    void loadConfig();
  }, [refreshSession, loadConfig]);

  useEffect(() => {
    const onAnnounce = (event: Event) => {
      const detail = (event as CustomEvent<Eip6963Announcement>).detail;
      if (!detail?.info?.uuid || announcedProviders.current.has(detail.info.uuid)) return;
      announcedProviders.current.set(detail.info.uuid, detail.provider);
      setWallets((current) => [...current, { id: detail.info.uuid, name: detail.info.name, icon: detail.info.icon }]);
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    return () => window.removeEventListener('eip6963:announceProvider', onAnnounce);
  }, []);

  const connectLocal = useCallback(async (index: number) => {
    const option = LOCAL_DERIVED[index];
    if (!option) throw new Error('Local dev account not available');
    setConnecting(true);
    try {
      const client = createWalletClient({ account: option.account, chain: activeChain, transport: http(RPC_URL) });
      await finishSignIn(option.address, (message) => option.account.signMessage({ message }), client, 'local');
    } catch (error: unknown) {
      notify(apiErrorMessage(error), 'error');
      throw error;
    } finally {
      setConnecting(false);
    }
  }, [finishSignIn, notify]);

  const connectProvider = useCallback(async (provider: Eip1193Provider) => {
    setConnecting(true);
    try {
      const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
      const signer = accounts[0] as Address | undefined;
      if (!signer) throw new Error('Wallet returned no accounts');
      const chainHex = (await provider.request({ method: 'eth_chainId' })) as string;
      if (Number(BigInt(chainHex)) !== activeChain.id) {
        try {
          await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${activeChain.id.toString(16)}` }] });
        } catch {
          try {
            await provider.request({
              method: 'wallet_addEthereumChain',
              params: [{ chainId: `0x${activeChain.id.toString(16)}`, chainName: activeChain.name, nativeCurrency: activeChain.nativeCurrency, rpcUrls: [RPC_URL] }],
            });
          } catch {
            throw new Error(`Switch your wallet to ${activeChain.name} (chain ID ${activeChain.id})`);
          }
        }
      }
      const client = createWalletClient({ account: signer, chain: activeChain, transport: custom(provider) });
      await finishSignIn(signer, (message) => client.signMessage({ account: signer, message }), client, 'injected');
    } catch (error: unknown) {
      notify(apiErrorMessage(error), 'error');
    } finally {
      setConnecting(false);
    }
  }, [finishSignIn, notify]);

  const connectInjected = useCallback(async () => {
    const discovered = announcedProviders.current.values().next().value;
    const provider = discovered ?? (typeof window !== 'undefined' ? window.ethereum : undefined);
    if (!provider) {
      notify('No injected EVM wallet found. Install a browser wallet configured for Elysium testnet.', 'error');
      return;
    }
    await connectProvider(provider);
  }, [connectProvider, notify]);

  const connectWallet = useCallback(async (id: string) => {
    const provider = announcedProviders.current.get(id);
    if (!provider) {
      notify('That wallet is no longer available. Reopen the dialog to rediscover it.', 'error');
      return;
    }
    await connectProvider(provider);
  }, [connectProvider, notify]);

  const connectWalletConnect = useCallback(async () => {
    if (WALLETCONNECT_PROJECT_ID.length === 0) {
      notify('WalletConnect needs NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID', 'error');
      return;
    }
    setConnecting(true);
    try {
      // WalletConnect plus its QR modal are heavy and only needed on this explicit
      // action, so they are loaded on demand instead of in every page bundle.
      const { EthereumProvider } = await import('@walletconnect/ethereum-provider');
      const provider = await EthereumProvider.init({
        projectId: WALLETCONNECT_PROJECT_ID,
        chains: [activeChain.id],
        optionalChains: [activeChain.id],
        showQrModal: true,
        metadata: { name: 'ELYSIUM', description: 'Evidence-backed trading arenas', url: window.location.origin, icons: [`${window.location.origin}/icon.png`] },
      });
      await provider.connect();
      await connectProvider(provider);
    } catch (error: unknown) {
      notify(apiErrorMessage(error), 'error');
    } finally {
      setConnecting(false);
    }
  }, [connectProvider, notify]);

  const disconnect = useCallback(async () => {
    try {
      await api('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      /* session may already be gone */
    }
    window.localStorage.removeItem('elysium_csrf');
    setSessionUser(null);
    setAddress(null);
    setWalletClient(null);
    setWalletKind(null);
    notify('Signed out', 'info');
  }, [notify]);

  const sendPlan = useCallback(async (plan: TransactionPlan): Promise<Hex> => {
    if (!walletClient || !address) throw new Error('Connect a wallet first');
    if (plan.approval) {
      const tokenAbi = abiFor('TestnetStakeToken') as Abi;
      const approveHash = await walletClient.writeContract({
        address: plan.approval.token as Address,
        abi: tokenAbi,
        functionName: 'approve',
        args: [plan.approval.spender as Address, BigInt(plan.approval.amount)],
        account: walletClient.account!,
        chain: activeChain,
      } as Parameters<WalletClient['writeContract']>[0]);
      const approveReceipt = await publicClient.waitForTransactionReceipt({ hash: approveHash, pollingInterval: 350, timeout: 90_000 });
      if (approveReceipt.status !== 'success') throw new Error('Token approval reverted');
    }
    const hash = await walletClient.sendTransaction({
      account: walletClient.account!,
      chain: activeChain,
      to: plan.to as Address,
      data: plan.data as Hex,
      value: 0n,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 350, timeout: 90_000 });
    if (receipt.status !== 'success') throw new Error('Transaction reverted');
    return hash;
  }, [walletClient, address]);

  const writeContract = useCallback(async (abi: Abi, contractAddress: Address, functionName: string, args: readonly unknown[]): Promise<Hex> => {
    if (!walletClient || !address) throw new Error('Connect a wallet first');
    const hash = await walletClient.writeContract({
      address: contractAddress,
      abi,
      functionName,
      args,
      account: walletClient.account!,
      chain: activeChain,
    } as Parameters<WalletClient['writeContract']>[0]);
    const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 350, timeout: 90_000 });
    if (receipt.status !== 'success') throw new Error('Transaction reverted');
    return hash;
  }, [walletClient, address]);

  const signMessage = useCallback(async (message: string): Promise<Hex> => {
    if (!walletClient || !walletClient.account) throw new Error('Connect a wallet first');
    return walletClient.signMessage({ account: walletClient.account, message });
  }, [walletClient]);

  const value = useMemo<WalletContextValue>(
    () => ({
      sessionUser,
      address,
      chain: activeChain,
      rpcUrl: RPC_URL,
      localAccounts: LOCAL_DERIVED.map((a) => ({ label: a.label, hint: a.hint, address: a.address })),
      connecting,
      walletKind,
      wallets,
      walletConnectAvailable: WALLETCONNECT_PROJECT_ID.length > 0,
      connectWallet,
      connectWalletConnect,
      publicClient,
      walletClient,
      systemConfig,
      connectLocal,
      connectInjected,
      disconnect,
      refreshSession,
      loadConfig,
      sendPlan,
      writeContract,
      signMessage,
      notify,
    }),
    [sessionUser, address, connecting, walletKind, wallets, connectLocal, connectInjected, connectWallet, connectWalletConnect, walletClient, systemConfig, disconnect, refreshSession, loadConfig, sendPlan, writeContract, signMessage, notify],
  );

  return (
    <WalletContext.Provider value={value}>
      {children}
      <div className="fixed bottom-5 right-5 z-[90] flex w-[min(360px,calc(100vw-2.5rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`panel px-4 py-3 text-sm shadow-2xl ${
              toast.tone === 'error' ? 'border-vermilion/50 text-vermilion' : toast.tone === 'success' ? 'border-jade/40 text-jade' : 'text-ink'
            }`}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used inside WalletProvider');
  return ctx;
}
