'use client';

import { Glyph } from '@/components/glyphs/Glyph';
import { userMessageFor } from '@/lib/errors';

interface ErrorScreenProps {
  error: unknown;
  onRetry: () => void;
}

/** Branded fault screen shared by route boundaries and the global boundary. */
export function ErrorScreen({ error, onRetry }: ErrorScreenProps) {
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
  const digest = typeof error === 'object' && error !== null && 'digest' in error && typeof error.digest === 'string' ? error.digest : undefined;

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 py-24 text-center" role="alert">
      <div className="relative flex h-20 w-20 items-center justify-center">
        <span className="pulse-ring absolute inset-0 rounded-full border border-vermilion/40" />
        <span className="orbit-slow absolute inset-1 rounded-full border border-dashed border-vermilion/30" aria-hidden="true" />
        <span className="breathe flex h-14 w-14 items-center justify-center rounded-full border border-vermilion/50 bg-vermilion/5">
          <Glyph name="integrity" size={28} className="text-vermilion" />
        </span>
      </div>
      <div className="mt-5 h-px w-40 overflow-hidden bg-silver/10" aria-hidden="true">
        <div className="sweep h-full w-1/3 bg-gradient-to-r from-transparent via-vermilion to-transparent" />
      </div>
      <h1 className="mt-6 font-display text-2xl text-ink md:text-3xl">The arena hit a fault</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{userMessageFor(error)}</p>
      {code !== undefined || digest !== undefined ? (
        <div className="mt-3 font-mono text-[10px] uppercase tracking-[0.2em] text-muted">Code {code ?? digest}</div>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn btn-gold" onClick={onRetry}>Try again</button>
        <a href="/" className="btn btn-ghost">Back to the arena</a>
      </div>
    </div>
  );
}
