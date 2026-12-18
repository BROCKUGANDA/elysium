export interface EmailContent {
  type: string;
  title: string;
  body: string;
  href: string | null;
  ctaLabel?: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Branded ELYSIUM notification email (inline styles only, for email clients). */
export function renderNotificationEmail(content: EmailContent, appUrl: string): RenderedEmail {
  const base = appUrl.replace(/\/$/, '');
  const href = content.href === null ? `${base}/notifications` : content.href.startsWith('http') ? content.href : `${base}${content.href}`;
  const title = escapeHtml(content.title);
  const body = escapeHtml(content.body);
  const kind = escapeHtml(content.type.replace(/_/g, ' '));
  const safeHref = escapeHtml(href);
  const ctaLabel = escapeHtml(content.ctaLabel ?? 'Open the arena');
  const subject = `${content.title} · ELYSIUM`;

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#0A0C0F;color:#E9EDF1;font-family:ui-sans-serif,system-ui,'Segoe UI',Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0A0C0F;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#11151A;border:1px solid #2A2F37;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:28px 28px 8px;">
                <div style="font-size:11px;letter-spacing:0.34em;color:#D7AD61;font-weight:700;">ELYSIUM</div>
                <div style="font-size:10px;letter-spacing:0.28em;color:#8A94A3;margin-top:6px;text-transform:uppercase;">${kind}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 28px 0;">
                <h1 style="margin:0;font-size:22px;line-height:1.3;color:#E9EDF1;">${title}</h1>
                <p style="margin:12px 0 0;font-size:14px;line-height:1.7;color:#B7C1CB;">${body}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 28px 28px;">
                <a href="${safeHref}" style="display:inline-block;background:#D7AD61;color:#0A0C0F;text-decoration:none;font-weight:700;font-size:13px;padding:11px 20px;border-radius:8px;">${ctaLabel}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px 26px;border-top:1px solid #2A2F37;">
                <p style="margin:0;font-size:11px;line-height:1.6;color:#8A94A3;">You are receiving this because you verified an email on ELYSIUM. Manage email notifications in your <a href="${base}/settings" style="color:#D7AD61;">settings</a>.</p>
              </td>
            </tr>
          </table>
          <p style="margin:16px 0 0;font-size:10px;color:#5A6472;">ELYSIUM · evidence-backed trading arenas · ${base}</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `ELYSIUM · ${content.type.replace(/_/g, ' ')}

${content.title}

${content.body}

Open the arena: ${href}
Manage email notifications: ${base}/settings`;

  return { subject, html, text };
}
