import type { SVGProps } from 'react';

export type GlyphName =
  | 'crest'
  | 'duel'
  | 'tournament'
  | 'champion'
  | 'squad'
  | 'performance'
  | 'reputation'
  | 'escrow'
  | 'settlement'
  | 'evidence'
  | 'intelligence'
  | 'spectator'
  | 'rewards'
  | 'league'
  | 'integrity'
  | 'flame'
  | 'trendUp'
  | 'trendDown';

interface GlyphProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: GlyphName;
  size?: number;
  title?: string;
}

function Shapes({ name }: { name: GlyphName }) {
  switch (name) {
    case 'crest':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 3.5 15 9l5 .4-3.8 3.3 1.3 4.8L12 14.8 6.5 17.5l1.3-4.8L4 9.4 9 9z" />
          <path d="M12 7v10" />
        </>
      );
    case 'duel':
      return (
        <>
          <path d="M5 19 19 5" />
          <path d="m15 5 4 4" />
          <path d="M5 5l4 4" />
          <path d="m4 15 5 5" />
          <path d="m9 14 1 1" />
        </>
      );
    case 'tournament':
      return (
        <>
          <path d="M4 5h16v4a4 4 0 0 1-4 4h-1v3h3v3H6v-3h3v-3H8a4 4 0 0 1-4-4z" />
          <path d="M9 5V3h6v2" />
        </>
      );
    case 'champion':
      return (
        <>
          <path d="m4 8 4 3 4-6 4 6 4-3-2 11H6z" />
          <path d="M6 19h12" />
        </>
      );
    case 'squad':
      return (
        <>
          <circle cx="9" cy="8" r="3" />
          <circle cx="17" cy="10" r="2.2" />
          <path d="M3.5 20v-2a4.5 4.5 0 0 1 9 0v2" />
          <path d="M14 20v-1.5c0-1.8 1-3.2 3-3.4" />
        </>
      );
    case 'performance':
      return (
        <>
          <path d="M3 20h18" />
          <path d="m5 15 4-5 4 3 6-8" />
          <path d="M15 5h4v4" />
        </>
      );
    case 'reputation':
      return (
        <>
          <path d="M12 3 19 6v6c0 4-3 7-7 9-4-2-7-5-7-9V6z" />
          <path d="m9 12 2 2 4-4" />
        </>
      );
    case 'escrow':
      return (
        <>
          <rect x="5" y="10" width="14" height="10" rx="2" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          <circle cx="12" cy="15" r="1.4" />
        </>
      );
    case 'settlement':
      return (
        <>
          <path d="M4 7h13l-3-3" />
          <path d="M20 17H7l3 3" />
          <path d="M8 4v6" />
          <path d="M16 14v6" />
        </>
      );
    case 'evidence':
      return (
        <>
          <path d="M7 3h8l4 4v14H7z" />
          <path d="M15 3v4h4" />
          <path d="m9.5 14 2 2 3.5-4" />
        </>
      );
    case 'intelligence':
      return (
        <>
          <circle cx="11" cy="11" r="6" />
          <path d="m16 16 4 4" />
          <path d="M8 11h6M11 8v6" />
        </>
      );
    case 'spectator':
      return (
        <>
          <path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" />
          <circle cx="12" cy="12" r="2.5" />
        </>
      );
    case 'rewards':
      return (
        <>
          <path d="M4 10 12 4l8 6-8 10z" />
          <path d="M8 10h8" />
          <path d="M12 4v16" />
        </>
      );
    case 'league':
      return (
        <>
          <rect x="4" y="4" width="7" height="7" rx="1" />
          <rect x="13" y="13" width="7" height="7" rx="1" />
          <path d="M11 7h5v6" />
          <path d="M7 11v5h6" />
        </>
      );
    case 'integrity':
      return (
        <>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 7v5l3 3" />
          <path d="m4.5 4.5 15 15" />
        </>
      );
    case 'flame':
      return (
        <>
          <path d="M12 3c2 3 5 5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 2 0 2-3 1-5z" />
          <path d="M12 13c1 1 2 2 2 4a2 2 0 0 1-4 0c0-1 1-2 2-4z" />
        </>
      );
    case 'trendUp':
      return (
        <>
          <path d="M4 17 10 11l4 4 6-7" />
          <path d="M15 8h5v5" />
        </>
      );
    case 'trendDown':
      return (
        <>
          <path d="M4 7l6 6 4-4 6 7" />
          <path d="M15 16h5v-5" />
        </>
      );
    default:
      return null;
  }
}

export function Glyph({ name, size = 20, title, ...props }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <Shapes name={name} />
    </svg>
  );
}
