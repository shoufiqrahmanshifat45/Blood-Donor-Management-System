/**
 * Notification and Messaging Provider Service
 *
 * Checks environment for live email delivery credentials (Resend HTTP API or SMTP).
 * Never logs raw verification codes and never pretends an email was sent when unconfigured.
 */

export interface MessagingProviderStatus {
  configured: boolean;
  provider: string;
  details: string;
  smtpConfigured: boolean;
}

export class NotificationService {
  /**
   * Determine whether an active email provider is configured in environment variables.
   */
  getProviderStatus(): MessagingProviderStatus {
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    const emailFrom = process.env.EMAIL_FROM?.trim();
    const smtpHost = process.env.SMTP_HOST?.trim();
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    const smtpConfigured = Boolean(smtpHost && smtpUser && smtpPass);

    if (resendApiKey && emailFrom) {
      return {
        configured: true,
        provider: 'Resend API',
        details: 'Configured via RESEND_API_KEY and EMAIL_FROM.',
        smtpConfigured,
      };
    }

    if (smtpConfigured) {
      return {
        configured: false,
        provider: 'SMTP (Transport Not Installed)',
        details:
          'SMTP credentials are present, but no SMTP transport package is installed and Render Free blocks outbound SMTP ports (25/465/587). Configure RESEND_API_KEY + EMAIL_FROM for live HTTP email delivery.',
        smtpConfigured: true,
      };
    }

    return {
      configured: false,
      provider: 'None (Unconfigured)',
      details:
        'Email delivery is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM (or RESEND_API_KEY + EMAIL_FROM on hosts that block SMTP ports).',
      smtpConfigured: false,
    };
  }

  /**
   * Dispatch verification code to recipient email.
   */
  async sendVerificationCode(
    recipientEmail: string,
    code: string,
    purpose: 'ADMIN_LOGIN' | 'PASSWORD_RESET' | 'EMAIL_CHANGE'
  ): Promise<{ delivered: boolean; provider: string; message: string }> {
    const status = this.getProviderStatus();
    const masked = this.maskEmail(recipientEmail);
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    const emailFrom = process.env.EMAIL_FROM?.trim();

    if (status.configured && resendApiKey && emailFrom) {
      const subjectMap: Record<typeof purpose, string> = {
        ADMIN_LOGIN: 'RedPulse Organization Sign-In Verification Code',
        PASSWORD_RESET: 'RedPulse Password Reset Verification Code',
        EMAIL_CHANGE: 'RedPulse Email Change Verification Code',
      };

      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [recipientEmail],
            subject: subjectMap[purpose],
            text: `Your RedPulse verification code is: ${code}\n\nThis single-use code expires in 15 minutes. If you did not request this, please ignore this email.`,
          }),
        });

        if (res.ok) {
          console.log(`[EMAIL DISPATCH] Sent ${purpose} verification code to ${masked} via Resend API`);
          return {
            delivered: true,
            provider: 'Resend API',
            message: `A single-use verification code has been sent to ${masked}.`,
          };
        }

        const errText = await res.text().catch(() => '');
        console.error(`[EMAIL DISPATCH ERROR] Resend API failed (${res.status}) for ${masked}: ${errText}`);
        return {
          delivered: false,
          provider: 'Resend API (Failed)',
          message: `Failed to deliver verification email to ${masked}. Please verify email provider settings.`,
        };
      } catch (err) {
        console.error(`[EMAIL DISPATCH ERROR] Network failure sending ${purpose} to ${masked}:`, (err as Error).message);
        return {
          delivered: false,
          provider: 'Resend API (Unavailable)',
          message: `Email delivery service unreachable while sending code to ${masked}.`,
        };
      }
    }

    // Provider is NOT active: log audit event WITHOUT raw code
    console.warn(
      `[SECURITY AUDIT] Verification challenge generated for ${masked} (Purpose: ${purpose}). ` +
        `Email delivery is not configured (${status.details})`
    );

    return {
      delivered: false,
      provider: status.provider,
      message:
        `Verification challenge created for ${masked}, but live email delivery is not configured on the server. ` +
        `Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM (or RESEND_API_KEY + EMAIL_FROM) to send verification emails.`,
    };
  }

  /**
   * Dispatch a direct operational email to a donor or coordinator when Resend API is configured.
   * Never reports delivered=true unless the provider API confirms delivery.
   */
  async sendDirectEmail(
    recipientEmail: string,
    subject: string,
    textBody: string
  ): Promise<{ delivered: boolean; provider: string; message: string }> {
    const status = this.getProviderStatus();
    const masked = this.maskEmail(recipientEmail);
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    const emailFrom = process.env.EMAIL_FROM?.trim();

    if (status.configured && resendApiKey && emailFrom) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: emailFrom,
            to: [recipientEmail],
            subject,
            text: textBody,
          }),
        });

        if (res.ok) {
          return {
            delivered: true,
            provider: 'Resend API',
            message: `Email delivered to ${masked} via Resend API.`,
          };
        }

        return {
          delivered: false,
          provider: 'Resend API (Failed)',
          message: `Email provider returned status ${res.status} for ${masked}. Message was stored in-app.`,
        };
      } catch {
        return {
          delivered: false,
          provider: 'Resend API (Unavailable)',
          message: `Email provider unreachable for ${masked}. Message was stored in-app.`,
        };
      }
    }

    return {
      delivered: false,
      provider: status.provider,
      message: `Live email provider is not configured (${status.provider}). Message saved in RedPulse notification log only.`,
    };
  }

  /**
   * Mask email for secure privacy and display (e.g. sh***t@example.com)
   */
  maskEmail(email: string): string {
    const parts = email.split('@');
    if (parts.length !== 2) return '***@***';
    const [name, domain] = parts;
    if (name.length <= 2) {
      return `${name[0]}***@${domain}`;
    }
    return `${name.slice(0, 2)}***${name.slice(-1)}@${domain}`;
  }
}

export const notificationService = new NotificationService();
