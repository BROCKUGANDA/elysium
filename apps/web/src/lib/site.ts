/**
 * Single source of truth for canonical site identity, used by page metadata,
 * robots.txt, sitemap.xml, the web manifest, JSON-LD and og/twitter cards.
 */
export const SITE_NAME = 'ELYSIUM';
export const SITE_TAGLINE = 'Enter the Arena. Trade for Glory.';

export const SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL ||
  process.env.APP_URL ||
  'https://elysium.aiazimara.com'
).replace(/\/$/, '');

export const SITE_DESCRIPTION =
  'ELYSIUM is the global arena for competitive trading: verified trading accounts, on-chain duel escrow, deterministic scoring, proof-of-performance evidence, tournaments and championships.';

export const SITE_KEYWORDS = [
  'ELYSIUM',
  'competitive trading',
  'trading arena',
  'Elysium testnet',
  'HyperCore',
  'trading tournaments',
  'proof of performance',
  'on-chain escrow',
  'deterministic scoring',
];
