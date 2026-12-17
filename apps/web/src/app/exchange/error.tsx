'use client';

import { useEffect } from 'react';

export default function ExchangeError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[exchange] render failed', error);
  }, [error]);

  return (
    <div className="panel mx-auto mt-12 max-w-xl p-8 text-center">
      <div className="eyebrow">Exchange</div>
      <h1 className="mt-2 font-display text-3xl text-ink">Market intelligence is temporarily unavailable</h1>
      <p className="mt-3 text-sm text-muted">The exchange view failed to render. No market data is being guessed or substituted.</p>
      <p className="mt-3 break-all rounded-lg border border-[var(--border)] bg-obsidian/40 p-3 font-mono text-[11px] text-silver">{error.message}</p>
      <button type="button" className="btn btn-gold mt-5" onClick={reset}>Retry exchange</button>
    </div>
  );
}
