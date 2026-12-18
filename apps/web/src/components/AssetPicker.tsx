'use client';

import { useMemo, useState } from 'react';
import { useAssetUniverse, type AssetUniverseEntry } from '@/lib/useAssetUniverse';

export type AssetStatus = 'ELIGIBLE' | 'EXCLUDED' | 'CHECKING' | 'ERROR' | 'IDLE';

interface AssetPickerProps {
  selected: string[];
  onToggle: (symbol: string) => void;
  max: number;
  statusFor?: (symbol: string) => AssetStatus;
  hint?: string;
}

const STATUS_CLASS: Record<AssetStatus, string> = {
  ELIGIBLE: 'bg-jade',
  EXCLUDED: 'bg-vermilion',
  CHECKING: 'bg-gold animate-pulse',
  ERROR: 'bg-vermilion',
  IDLE: '',
};

/** Searchable, grouped multi-select over the whole ELYSIUM universe (crypto + xyz HIP-3 markets). */
export function AssetPicker({ selected, onToggle, max, statusFor, hint }: AssetPickerProps) {
  const { assets, loading, error } = useAssetUniverse();
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const q = query.trim().toUpperCase();
    const matches = (assets ?? []).filter((asset) => asset.symbol.includes(q) || asset.name.toUpperCase().includes(q));
    return {
      crypto: matches.filter((asset) => asset.assetClass === 'CRYPTO'),
      stocks: matches.filter((asset) => asset.assetClass === 'STOCK'),
    };
  }, [assets, query]);

  const renderChip = (asset: AssetUniverseEntry) => {
    const isSelected = selected.includes(asset.symbol);
    const status = statusFor?.(asset.symbol) ?? 'IDLE';
    const atMax = !isSelected && selected.length >= max;
    return (
      <button
        key={asset.symbol}
        type="button"
        onClick={() => onToggle(asset.symbol)}
        disabled={atMax}
        aria-pressed={isSelected}
        title={atMax ? `Maximum ${max} markets` : asset.hyperCoreCoin}
        className={`btn btn-sm ${isSelected ? 'btn-gold' : 'btn-ghost'}`}
      >
        {status !== 'IDLE' ? <span className={`h-1.5 w-1.5 rounded-full ${STATUS_CLASS[status]}`} aria-hidden="true" /> : null}
        {asset.symbol}
      </button>
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input className="field !w-64" placeholder="Search 160 markets…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search markets" />
        <span className="font-mono text-[11px] text-muted">{selected.length}/{max} selected</span>
      </div>
      {hint ? <p className="mt-1 text-[11px] text-muted">{hint}</p> : null}
      {loading ? <p className="mt-3 text-xs text-muted">Loading markets…</p> : null}
      {error ? <p className="mt-3 text-xs text-vermilion">{error}</p> : null}
      {groups.crypto.length > 0 ? (
        <div className="mt-4">
          <div className="label">Crypto</div>
          <div className="flex flex-wrap gap-1.5">{groups.crypto.map(renderChip)}</div>
        </div>
      ) : null}
      {groups.stocks.length > 0 ? (
        <div className="mt-4">
          <div className="label">Stocks &amp; markets · {groups.stocks.length}</div>
          <div className="flex max-h-64 flex-wrap gap-1.5 overflow-y-auto pr-1">{groups.stocks.map(renderChip)}</div>
        </div>
      ) : null}
      {assets && groups.crypto.length + groups.stocks.length === 0 ? <p className="mt-3 text-xs text-muted">No market matches “{query}”.</p> : null}
    </div>
  );
}
