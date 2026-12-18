import { describe, expect, it, vi } from 'vitest';
import { renderNotificationEmail } from '../src/common/email-templates.js';
import { signEmailToken, verifyEmailToken } from '../src/common/email-token.js';

describe('branded email', () => {
  it('renders a branded html and text body with an absolute link', () => {
    const rendered = renderNotificationEmail({ type: 'RESULT_FINALIZED', title: 'Victory in the arena', body: 'You won "Gold Rush".', href: '/arena/abc' }, 'https://elysium.aiazimara.com');
    expect(rendered.subject).toBe('Victory in the arena · ELYSIUM');
    expect(rendered.html).toContain('ELYSIUM');
    expect(rendered.html).toContain('https://elysium.aiazimara.com/arena/abc');
    expect(rendered.html).toContain('RESULT FINALIZED');
    expect(rendered.text).toContain('You won "Gold Rush".');
  });

  it('escapes html from titles and bodies', () => {
    const rendered = renderNotificationEmail({ type: 'TEST', title: '<script>alert(1)</script>', body: 'a & b', href: null }, 'https://example.test');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;');
    expect(rendered.html).toContain('a &amp; b');
    expect(rendered.html).toContain('https://example.test/notifications');
  });
});

describe('email verification tokens', () => {
  const secret = 'x'.repeat(32);

  it('round-trips a signed token', () => {
    const token = signEmailToken(secret, 'user-1', 'trader@example.com');
    expect(verifyEmailToken(secret, token)).toEqual({ userId: 'user-1', email: 'trader@example.com' });
  });

  it('rejects tampered or foreign tokens', () => {
    const token = signEmailToken(secret, 'user-1', 'trader@example.com');
    expect(verifyEmailToken(secret, `${token}x`)).toBeNull();
    expect(verifyEmailToken('y'.repeat(32), token)).toBeNull();
    expect(verifyEmailToken(secret, 'not-a-token')).toBeNull();
  });

  it('rejects expired tokens', () => {
    const token = signEmailToken(secret, 'user-1', 'trader@example.com');
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
    expect(verifyEmailToken(secret, token)).toBeNull();
    vi.useRealTimers();
  });
});
