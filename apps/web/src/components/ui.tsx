import type { ReactNode } from 'react';
import { Glyph, type GlyphName } from './glyphs/Glyph';
import { statusLabel, statusTone } from '@/lib/format';

export function Panel({ children, className = '', gold = false }: { children: ReactNode; className?: string; gold?: boolean }) {
  return <div className={`panel ${gold ? 'panel-gold' : ''} ${className}`}>{children}</div>;
}

type Tone = 'gold' | 'jade' | 'red' | 'silver' | 'muted';
const TONE_CLASS: Record<Tone, string> = {
  gold: 'chip chip-gold',
  jade: 'chip chip-jade',
  red: 'chip chip-red',
  silver: 'chip',
  muted: 'chip opacity-70',
};

export function Badge({ children, tone = 'silver', className = '' }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={`${TONE_CLASS[tone]} ${className}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const tone = statusTone(status);
  return (
    <span className={TONE_CLASS[tone]}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone === 'jade' ? 'bg-jade' : tone === 'gold' ? 'bg-gold' : tone === 'red' ? 'bg-vermilion' : 'bg-silver'}`} />
      {statusLabel(status)}
    </span>
  );
}

export function Stat({ label, value, sub, icon, tone = 'ink' }: { label: string; value: ReactNode; sub?: ReactNode; icon?: GlyphName; tone?: 'ink' | 'gold' | 'jade' | 'vermilion' }) {
  const toneClass = tone === 'gold' ? 'text-gold' : tone === 'jade' ? 'text-jade' : tone === 'vermilion' ? 'text-vermilion' : 'text-ink';
  return (
    <div className="panel-flat px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="label !mb-0">{label}</span>
        {icon ? <Glyph name={icon} size={16} className="text-gold/80" /> : null}
      </div>
      <div className={`mt-2 font-mono text-2xl font-semibold tabular ${toneClass}`}>{value}</div>
      {sub ? <div className="mt-1 text-xs text-muted">{sub}</div> : null}
    </div>
  );
}

export function SectionHeader({ eyebrow, title, sub, action }: { eyebrow?: string; title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow ? <div className="eyebrow mb-1.5">{eyebrow}</div> : null}
        <h2 className="font-display text-2xl font-semibold tracking-tight text-ink md:text-3xl">{title}</h2>
        {sub ? <p className="mt-1 max-w-2xl text-sm text-muted">{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, body, action, icon = 'crest' }: { title: string; body: string; action?: ReactNode; icon?: GlyphName }) {
  return (
    <div className="panel flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-gold/30 bg-gold/5 text-gold">
        <Glyph name={icon} size={26} />
      </div>
      <h3 className="font-display text-xl text-ink">{title}</h3>
      <p className="mt-2 max-w-md text-sm text-muted">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="panel border-vermilion/40 px-4 py-3 text-sm text-vermilion" role="alert">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{message}</span>
        {onRetry ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>
            Retry
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function Skeleton({ className = 'h-24 w-full' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function PageHeader({ eyebrow, title, sub, actions }: { eyebrow?: string; title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
      <div>
        {eyebrow ? <div className="eyebrow mb-2">{eyebrow}</div> : null}
        <h1 className="font-display text-4xl font-semibold leading-[1.05] tracking-tight text-ink md:text-5xl">{title}</h1>
        {sub ? <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted md:text-base">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Divider({ className = '' }: { className?: string }) {
  return <div className={`hairline ${className}`} />;
}
