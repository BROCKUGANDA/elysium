'use client';

import { useEffect, useState } from 'react';
import { api, apiErrorMessage } from '@/lib/api';

export interface AssetUniverseEntry {
  symbol: string;
  name: string;
  assetClass: 'CRYPTO' | 'STOCK';
  hyperCoreCoin: string;
  dex: string | null;
}

let cached: AssetUniverseEntry[] | null = null;

/** Loads the ELYSIUM market universe once per page and reuses it across components. */
export function useAssetUniverse(): { assets: AssetUniverseEntry[] | null; loading: boolean; error: string | null } {
  const [assets, setAssets] = useState<AssetUniverseEntry[] | null>(cached);
  const [loading, setLoading] = useState(cached === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cached) {
      setAssets(cached);
      setLoading(false);
      return;
    }
    let cancelled = false;
    api<AssetUniverseEntry[]>('/api/v1/markets/universe')
      .then((data) => {
        cached = data;
        if (!cancelled) {
          setAssets(data);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(apiErrorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { assets, loading, error };
}
