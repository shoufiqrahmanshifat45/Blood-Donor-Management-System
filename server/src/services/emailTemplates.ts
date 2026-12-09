/**
 * Responsive HTML & Plain-Text Email Templates for RedPulse
 * Compatible with Gmail Desktop, Gmail Mobile, Apple Mail, and Outlook.
 */

export type VerificationTemplatePurpose =
  | 'EMAIL_VERIFICATION'
  | 'ADMIN_LOGIN'
  | 'PASSWORD_RESET'
  | 'EMAIL_CHANGE';

interface RenderedEmail {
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

function getLogoUrl(): string {
  const configuredOrigin = (process.env.APP_URL || process.env.CORS_ORIGINS || '')
    .split(',')[0]
    ?.trim()
    .replace(/\/+$/, '');
  if (configuredOrigin && configuredOrigin.startsWith('http')) {
    return `${configuredOrigin}/logo.png`;
  }
  return 'https://redpulse-ten.vercel.app/logo.png';
}

function wrapRedPulseLayout(params: {
  preheader: string;
  badgeText: string;
  badgeBg?: string;
  heading: string;
  greeting: string;
  bodyHtml: string;
  footerNote: string;
}): string {
  const logoUrl = escapeHtml(getLogoUrl());
  const badgeBg = params.badgeBg || '#fef2f2';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(params.preheader)}</div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f4f7fb;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
          <!-- Top Crimson Accent -->
          <tr>
            <td style="height:6px;background:linear-gradient(90deg,#dc2626,#e11d48);"></td>
          </tr>
          <!-- Brand Header -->
          <tr>
            <td style="padding:24px 28px 16px 28px;border-bottom:1px solid #f1f5f9;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td width="46" valign="middle">
                    <img src="${logoUrl}" alt="RedPulse" width="40" height="40" style="display:block;border-radius:10px;object-fit:contain;" />
                  </td>
                  <td valign="middle" style="padding-left:10px;">
                    <div style="font-size:20px;font-weight:800;color:#dc2626;letter-spacing:-0.3px;line-height:1.1;">RedPulse</div>
                    <div style="font-size:11px;font-weight:600;color:#64748b;margin-top:2px;">Every Beat Saves a Life</div>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:5px 10px;border-radius:999px;background-color:${badgeBg};color:#b91c1c;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;">
                      ${escapeHtml(params.badgeText)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Main Content -->
          <tr>
            <td style="padding:26px 28px;">
              <h1 style="margin:0 0 12px 0;font-size:20px;font-weight:800;color:#0f172a;line-height:1.3;">
                ${escapeHtml(params.heading)}
              </h1>
              <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#334155;">
                ${escapeHtml(params.greeting)}
              </p>
              ${params.bodyHtml}
            </td>
          </tr>
          <!-- Security Footer -->
          <tr>
            <td style="padding:18px 28px 24px 28px;background-color:#f8fafc;border-top:1px solid #f1f5f9;">
              <p style="margin:0 0 8px 0;font-size:11.5px;line-height:1.5;color:#475569;">
                ${escapeHtml(params.footerNote)}
              </p>
              <p style="margin:0;font-size:11px;color:#94a3b8;">
                &copy; ${new Date().getFullYear()} RedPulse Blood Donor Management System &bull; Automated Security Notification
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderVerificationEmail(params: {
  purpose: VerificationTemplatePurpose;
  code: string;
  recipientName?: string | null;
  expiresMinutes: number;
}): RenderedEmail {
  const greetingName = params.recipientName?.trim()
    ? `Hello ${params.recipientName.trim()},`
    : 'Hello,';

  const configMap: Record<
    VerificationTemplatePurpose,
    {
      subject: string;
      badge: string;
      heading: string;
      intro: string;
      warning: string;
    }
  > = {
    EMAIL_VERIFICATION: {
      subject: 'Verify Your RedPulse Email Address',
      badge: 'Member Verification',
      heading: 'Verify Your Email Address',
      intro:
        'Thank you for registering with RedPulse. Enter the verification code below on the RedPulse verification page to confirm ownership of your email address:',
      warning:
        'If you did not create a RedPulse account, you can safely ignore this email. Never share this verification code with anyone.',
    },
    ADMIN_LOGIN: {
      subject: 'RedPulse Organization Sign-In Verification Code',
      badge: 'Admin 2FA Security',
      heading: 'Organization Sign-In Verification',
      intro:
        'A sign-in attempt was initiated for your RedPulse Organization Administrator or Staff account. Enter the single-use 2FA code below to continue:',
      warning:
        'Security Warning: Never share this 2FA code with anyone, including RedPulse personnel. If you did not attempt to sign in, reset your password immediately.',
    },
    PASSWORD_RESET: {
      subject: 'RedPulse Password Reset Verification Code',
      badge: 'Password Recovery',
      heading: 'Reset Your RedPulse Password',
      intro:
        'We received a request to reset the password for your RedPulse account. Enter this single-use recovery code on the password reset page to choose a new password:',
      warning:
        'If you did not request a password reset, ignore this email—your current password remains unchanged. Never share this recovery code with anyone.',
    },
    EMAIL_CHANGE: {
      subject: 'RedPulse Email Change Verification Code',
      badge: 'Email Security',
      heading: 'Confirm Your New Email Address',
      intro:
        'A request was made in your RedPulse Member Profile to update your account email address to this address. Enter the confirmation code below to verify ownership:',
      warning:
        'Your current email remains unchanged until this code is verified. If you did not request this change, ignore this email and review your account security.',
    },
  };

  const cfg = configMap[params.purpose];
  const safeCode = escapeHtml(params.code);

  const bodyHtml = `
    <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#475569;">
      ${escapeHtml(cfg.intro)}
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 20px 0;">
      <tr>
        <td align="center" style="background-color:#f8fafc;border:2px dashed #fca5a5;border-radius:14px;padding:18px 16px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;color:#64748b;margin-bottom:8px;">
            Single-Use Verification Code
          </div>
          <div style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#dc2626;line-height:1.1;">
            ${safeCode}
          </div>
          <div style="font-size:12px;font-weight:600;color:#475569;margin-top:10px;">
            Expires in ${params.expiresMinutes} minutes
          </div>
        </td>
      </tr>
    </table>
    <div style="padding:12px 14px;border-radius:10px;background-color:#fffbeb;border:1px solid #fde68a;font-size:12.5px;line-height:1.5;color:#92400e;">
      <strong>Security Notice:</strong> ${escapeHtml(cfg.warning)}
    </div>
  `;

  const html = wrapRedPulseLayout({
    preheader: `${params.code} is your RedPulse verification code (valid for ${params.expiresMinutes} minutes).`,
    badgeText: cfg.badge,
    heading: cfg.heading,
    greeting: greetingName,
    bodyHtml,
    footerNote:
      'Need help? Return to RedPulse and use the Resend Code option if this code expires before use.',
  });

  const text = [
    `RedPulse — Every Beat Saves a Life`,
    `${cfg.heading}`,
    ``,
    greetingName,
    ``,
    cfg.intro,
    ``,
    `VERIFICATION CODE: ${params.code}`,
    `Expires in: ${params.expiresMinutes} minutes`,
    ``,
    cfg.warning,
  ].join('\n');

  return { subject: cfg.subject, html, text };
}

export function renderSecurityAlertEmail(params: {
  recipientName?: string | null;
  subject: string;
  heading: string;
  summary: string;
}): RenderedEmail {
  const greetingName = params.recipientName?.trim()
    ? `Hello ${params.recipientName.trim()},`
    : 'Hello,';

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:14px;line-height:1.6;color:#475569;">
      ${escapeHtml(params.summary)}
    </p>
    <div style="padding:12px 14px;border-radius:10px;background-color:#f0fdf4;border:1px solid #bbf7d0;font-size:12.5px;line-height:1.5;color:#166534;">
      This automated security notice confirms recent activity on your RedPulse account at ${escapeHtml(new Date().toUTCString())}.
    </div>
  `;

  const html = wrapRedPulseLayout({
    preheader: params.summary,
    badgeText: 'Security Alert',
    badgeBg: '#fef3c7',
    heading: params.heading,
    greeting: greetingName,
    bodyHtml,
    footerNote:
      'If you did not authorize this change, please reset your password immediately or contact your RedPulse administrator.',
  });

  const text = [
    `RedPulse Security Alert`,
    `${params.heading}`,
    ``,
    greetingName,
    ``,
    params.summary,
    ``,
    `Time: ${new Date().toUTCString()}`,
    `If you did not authorize this change, reset your password immediately.`,
  ].join('\n');

  return { subject: params.subject, html, text };
}

