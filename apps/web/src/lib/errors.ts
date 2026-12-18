import { ApiError } from '@/lib/api';

const ERROR_CODE_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: 'Connect your wallet and sign in to continue.',
  AUTH_NONCE_INVALID: 'Your sign-in challenge expired. Connect again for a fresh one.',
  CSRF_INVALID: 'Your session token expired. Refresh the page and retry.',
  INVALID_SIGNATURE: 'That signature did not verify. Sign again from your wallet.',
  CHAIN_MISMATCH: 'Your wallet is on the wrong network. Switch to Elysium and retry.',
  FORBIDDEN: 'This wallet does not have access to that action.',
  NOT_FOUND: 'We could not find what you were looking for.',
  VALIDATION_FAILED: 'Some details were invalid. Check the form and retry.',
  CONFLICT: 'That action conflicts with the current state. Refresh and try again.',
  INVALID_TRANSITION: 'That action is not allowed in the current state. Refresh and retry.',
  ALREADY_JOINED: 'You are already in this competition.',
  INSUFFICIENT_ELIGIBILITY: 'Your account does not meet the eligibility rules for this competition.',
  MARKET_NOT_ELIGIBLE: 'That market is excluded by the eligibility gate right now.',
  SETTLEMENT_BLOCKED: 'Settlement is waiting on evidence or a dispute. Retry later.',
  FEATURE_DISABLED: 'That feature is disabled in this environment.',
  RATE_LIMITED: 'Too many requests. Wait a moment and retry.',
  RPC_UNAVAILABLE: 'The Elysium chain is unreachable right now. Retry shortly.',
  PROVIDER_UNAVAILABLE: 'A market data service is temporarily unavailable. Retry shortly.',
  DATABASE_UNAVAILABLE: 'The arena database is temporarily unavailable. Retry shortly.',
  INTERNAL_ERROR: 'Something went wrong on our side. Retry shortly.',
};

function errorCode(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.code;
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

/** Human message for an error, preferring the stable API code over raw exception text. */
export function userMessageFor(error: unknown): string {
  const code = errorCode(error);
  if (code !== undefined && ERROR_CODE_MESSAGES[code] !== undefined) return ERROR_CODE_MESSAGES[code];
  if (error instanceof Error && error.message.length > 0 && !/Failed query|ECONNREFUSED|ENOTFOUND|at \S+:\d+/i.test(error.message)) {
    return error.message;
  }
  return 'Something went wrong. Retry, and refresh the page if it persists.';
}
