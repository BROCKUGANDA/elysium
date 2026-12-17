export function toNumber(value: string | number | null | undefined, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function formatBaseUnits(value: string | null | undefined, decimals = 6, maximumFractionDigits = 2): string {
  const n = toNumber(value, 0) / 10 ** decimals;
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits });
}

export function formatUsd(value: string | number | null | undefined, digits = 2): string {
  const n = toNumber(value, 0);
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(digits)}B`;
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(digits)}M`;
  if (abs >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: digits })}`;
}

export function formatPct(value: string | number | null | undefined, digits = 2, signed = true): string {
  if (value === null || value === undefined) return '—';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '—';
  const sign = signed && n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

export function pnlToneClass(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return 'text-silver';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 'text-silver';
  if (n > 0) return 'text-jade';
  if (n < 0) return 'text-vermilion';
  return 'text-ink';
}

export function shortAddress(address: string | null | undefined, head = 6, tail = 4): string {
  if (!address) return 'Not linked';
  if (address.length <= head + tail + 2) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function relativeTime(value: string | null | undefined): string {
  if (!value) return '—';
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return '—';
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  const units: Array<[number, string]> = [
    [86_400_000, 'd'],
    [3_600_000, 'h'],
    [60_000, 'm'],
    [1000, 's'],
  ];
  for (const [size, label] of units) {
    if (abs >= size) {
      const amount = Math.floor(abs / size);
      return diff >= 0 ? `in ${amount}${label}` : `${amount}${label} ago`;
    }
  }
  return diff >= 0 ? 'now' : 'just now';
}

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  REGISTRATION: 'Registration open',
  READY: 'Ready',
  ACTIVE: 'Live',
  SETTLING: 'Settling',
  DISPUTE_WINDOW: 'Dispute window',
  FINALIZED: 'Finalized',
  CANCELLED: 'Cancelled',
  PAUSED: 'Paused',
  INVALIDATED: 'Invalidated',
  PENDING: 'Pending',
  BLOCKED: 'Blocked',
  PROPOSED: 'Proposed',
  FAILED: 'Failed',
  OPEN: 'Open',
  RESOLVED: 'Resolved',
};

export function statusLabel(status: string | null | undefined): string {
  if (!status) return '—';
  return STATUS_LABELS[status] ?? status.replace(/_/g, ' ').toLowerCase();
}

export function statusTone(status: string | null | undefined): 'gold' | 'jade' | 'red' | 'muted' | 'silver' {
  if (!status) return 'muted';
  if (['ACTIVE', 'FINALIZED', 'CLAIMABLE', 'REFUNDABLE', 'RESOLVED', 'CLEAN', 'VERIFIED', 'ELIGIBLE', 'ACTIVE'].includes(status)) return 'jade';
  if (['REGISTRATION', 'READY', 'DISPUTE_WINDOW', 'SETTLING', 'PUBLISHED', 'PENDING_DISPUTE', 'PENDING', 'PROPOSED'].includes(status)) return 'gold';
  if (['INVALIDATED', 'CANCELLED', 'FAILED', 'BLOCKED', 'DISQUALIFIED', 'EXCLUDED', 'UNAVAILABLE', 'DEGRADED', 'REVOKED'].includes(status)) return 'red';
  return 'silver';
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${(seconds / 3600).toFixed(seconds % 3600 === 0 ? 0 : 1)}h`;
}

export function formatCountdown(targetIso: string | null | undefined, nowMs: number): string {
  if (!targetIso) return '—';
  const diff = Math.max(0, Date.parse(targetIso) - nowMs);
  const total = Math.floor(diff / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
