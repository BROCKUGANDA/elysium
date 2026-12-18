import { eq } from 'drizzle-orm';
import { loadConfig } from '../config.js';
import { getDb } from '../db/client.js';
import { users } from '../db/schema.js';
import { renderNotificationEmail, type EmailContent } from './email-templates.js';

export interface EmailResult {
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  id?: string;
  reason?: string;
}

/** Sends a branded email through Resend; never throws into the caller's flow. */
export async function sendBrandedEmail(to: string, content: EmailContent): Promise<EmailResult> {
  const config = loadConfig();
  if (!config.resendApiKey) return { status: 'SKIPPED', reason: 'RESEND_API_KEY is not configured' };
  const rendered = renderNotificationEmail(content, config.appUrl);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${config.resendApiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [to],
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        ...(config.emailReplyTo === null ? {} : { reply_to: config.emailReplyTo }),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 240);
      console.error(`[email] Resend rejected ${response.status}: ${detail}`);
      return { status: 'FAILED', reason: `Resend ${response.status}` };
    }
    const payload: unknown = await response.json().catch(() => null);
    const id = typeof payload === 'object' && payload !== null && 'id' in payload && typeof payload.id === 'string' ? payload.id : undefined;
    return { status: 'SENT', id };
  } catch (error: unknown) {
    console.error('[email] send failed:', error);
    return { status: 'FAILED', reason: error instanceof Error ? error.message : 'send failed' };
  }
}

/** Emails a user about a notification when they have a verified address and have not opted out. */
export async function emailNotification(userId: string, content: EmailContent): Promise<EmailResult> {
  try {
    const row = (await getDb().select({ email: users.email, verifiedAt: users.emailVerifiedAt, enabled: users.emailNotifications }).from(users).where(eq(users.id, userId)).limit(1))[0];
    if (!row || row.email === null || row.verifiedAt === null) return { status: 'SKIPPED', reason: 'no verified email' };
    if (!row.enabled) return { status: 'SKIPPED', reason: 'email notifications disabled' };
    return await sendBrandedEmail(row.email, content);
  } catch (error: unknown) {
    console.error('[email] lookup failed:', error);
    return { status: 'FAILED', reason: 'lookup failed' };
  }
}
