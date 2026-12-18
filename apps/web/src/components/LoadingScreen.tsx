import { Glyph } from '@/components/glyphs/Glyph';

interface LoadingScreenProps {
  label?: string;
  compact?: boolean;
}

/** Branded loading screen: crest, wordmark and a gold sweep on the obsidian theme. */
export function LoadingScreen({ label = 'Entering the arena', compact = false }: LoadingScreenProps) {
  return (
    <div className={`flex w-full flex-col items-center justify-center text-center ${compact ? 'py-16' : 'min-h-[70vh] py-24'}`} role="status" aria-live="polite">
      <div className="relative flex h-20 w-20 items-center justify-center">
        <span className="pulse-ring absolute inset-0 rounded-full border border-gold/30" />
        <span className="orbit-slow absolute inset-1 rounded-full border border-dashed border-gold/25" aria-hidden="true" />
        <span className="absolute inset-2 rounded-full border border-gold/20" />
        <span className="breathe flex h-14 w-14 items-center justify-center rounded-full border border-gold/45 bg-gold/5">
          <Glyph name="crest" size={30} className="text-gold" />
        </span>
      </div>
      <div className="mt-6 font-display text-xl font-semibold tracking-[0.32em] text-ink">ELYSIUM</div>
      <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.34em] text-muted">Enter the arena</div>
      <div className="mt-7 h-px w-56 overflow-hidden bg-silver/10">
        <div className="sweep h-full w-1/3 bg-gradient-to-r from-transparent via-gold to-transparent" />
      </div>
      <div className="mt-4 text-[10px] uppercase tracking-[0.28em] text-muted">{label}…</div>
    </div>
  );
}
