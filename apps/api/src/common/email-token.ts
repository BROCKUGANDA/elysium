import { createHmac, timingSafeEqual } from 'node:crypto';

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function signature(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

/** Signed, expiring email-verification token: base64url(payload).hmac */
export function signEmailToken(secret: string, userId: string, email: string): string {
  const data = Buffer.from(JSON.stringify({ userId, email, exp: Date.now() + TOKEN_TTL_MS }), 'utf8').toString('base64url');
  return `${data}.${signature(secret, data)}`;
}

export function verifyEmailToken(secret: string, token: string): { userId: string; email: string } | null {
  const [data, provided] = token.split('.');
  if (!data || !provided) return null;
  const expected = signature(secret, data);
  if (provided.length !== expected.length || !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  if (!('userId' in parsed) || !('email' in parsed) || !('exp' in parsed)) return null;
  const { userId, email, exp } = parsed;
  if (typeof userId !== 'string' || typeof email !== 'string' || typeof exp !== 'number' || exp < Date.now()) return null;
  return { userId, email };
}
