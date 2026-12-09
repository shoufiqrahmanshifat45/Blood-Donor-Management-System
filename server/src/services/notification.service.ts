import nodemailer, { Transporter } from 'nodemailer';
import {
  renderSecurityAlertEmail,
  renderVerificationEmail,
  VerificationTemplatePurpose,
} from './emailTemplates.js';

/**
 * Notification and SMTP Email Delivery Service
 *
 * Supports Nodemailer SMTP (Gmail App Password, custom SMTP servers, SSL/TLS)
 * and optional Resend HTTP API fallback when configured.
 * Never hardcodes credentials, never logs raw verification codes or passwords,
 * and never claims delivery succeeded unless accepted by the configured provider.
 */

export interface MessagingProviderStatus {
  configured: boolean;
  provider: string;
  details: string;
  smtpConfigured: boolean;
  resendConfigured: boolean;
}

export interface EmailSendResult {
  delivered: boolean;
  acceptedByProvider: boolean;
  provider: string;
  messageId?: string;
  message: string;
}

export class NotificationService {
  private customTransport: Transporter | null = null;

  /**
   * Test hook: allow automated test suites to attach a local Nodemailer stream/JSON transport
   */
  setTestTransport(transport: Transporter | null) {
    this.customTransport = transport;
  }

  private getSmtpConfig() {
    const host = process.env.SMTP_HOST?.trim() || '';
    const user = process.env.SMTP_USER?.trim() || '';
    const pass = process.env.SMTP_PASS?.trim() || '';
    const port = parseInt(process.env.SMTP_PORT || '587', 10) || 587;
    const fromEmail =
      process.env.SMTP_FROM?.trim() || process.env.EMAIL_FROM?.trim() || user;
    const fromName = process.env.SMTP_FROM_NAME?.trim() || 'RedPulse';

    const rawSecure = process.env.SMTP_SECURE?.trim().toLowerCase();
    const secure =
      rawSecure === 'true' ? true : rawSecure === 'false' ? false : port === 465;

    const configured = Boolean(host && user && pass && fromEmail);

    return {
      host,
      port,
      secure,
      user,
      pass,
      fromEmail,
      fromName,
      fromHeader: fromEmail.includes('<') ? fromEmail : `"${fromName}" <${fromEmail}>`,
      configured,
    };
  }

  private createSmtpTransporter(): Transporter {
    if (this.customTransport) {
      return this.customTransport;
    }

    const cfg = this.getSmtpConfig();
    return nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }

  /**
   * Report non-sensitive provider configuration status (safe for logs, API responses, and /api/health)
   */
  getProviderStatus(): MessagingProviderStatus {
    const smtp = this.getSmtpConfig();
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    const emailFrom = process.env.EMAIL_FROM?.trim() || smtp.fromEmail;
    const resendConfigured = Boolean(resendApiKey && emailFrom);

    if (this.customTransport) {
      return {
        configured: true,
        provider: 'SMTP (Nodemailer Test Transport)',
        details: 'Active Nodemailer test transport attached.',
        smtpConfigured: true,
        resendConfigured,
      };
    }

    if (smtp.configured) {
      const providerName = smtp.host.toLowerCase().includes('gmail')
        ? `Gmail SMTP (${smtp.port})`
        : `SMTP (${smtp.port})`;
      return {
        configured: true,
        provider: providerName,
        details: `Configured via SMTP (${smtp.secure ? 'SSL/TLS' : 'STARTTLS'} on port ${smtp.port}).`,
        smtpConfigured: true,
        resendConfigured,
      };
    }

    if (resendConfigured) {
      return {
        configured: true,
        provider: 'Resend API',
        details: 'Configured via RESEND_API_KEY and EMAIL_FROM.',
        smtpConfigured: false,
        resendConfigured: true,
      };
    }

    return {
      configured: false,
      provider: 'None (Unconfigured)',
      details:
        'External email delivery is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, and SMTP_SECURE in your backend environment variables (or RESEND_API_KEY + EMAIL_FROM).',
      smtpConfigured: false,
      resendConfigured: false,
    };
  }

  /**
   * Verify live SMTP connectivity safely without exposing credentials.
   */
  async verifySmtpConnection(): Promise<{ ok: boolean; provider: string; details: string }> {
    const status = this.getProviderStatus();
    if (!status.smtpConfigured) {
      return {
        ok: false,
        provider: status.provider,
        details: status.details,
      };
    }

    try {
      const transporter = this.createSmtpTransporter();
      await transporter.verify();
      return {
        ok: true,
        provider: status.provider,
        details: 'SMTP connection and authentication verified.',
      };
    } catch (err) {
      return {
        ok: false,
        provider: status.provider,
        details: `SMTP verification failed: ${(err as Error).message}`,
      };
    }
  }

  /**
   * Send a formatted email through configured Nodemailer SMTP or Resend HTTP API.
   * Distinguishes email acceptance by provider vs failure honestly.
   */
  async sendEmail(params: {
    to: string;
    subject: string;
    html?: string;
    text: string;
    purposeLabel?: string;
  }): Promise<EmailSendResult> {
    const masked = this.maskEmail(params.to);
    const status = this.getProviderStatus();
    const smtp = this.getSmtpConfig();

    // 1. Prefer Nodemailer SMTP (or attached test transport)
    if (this.customTransport || smtp.configured) {
      try {
        const transporter = this.createSmtpTransporter();
        const fromHeader = this.customTransport
          ? smtp.fromHeader || '"RedPulse" <no-reply@redpulse.local>'
          : smtp.fromHeader;

        const info = await transporter.sendMail({
          from: fromHeader,
          to: params.to,
          subject: params.subject,
          text: params.text,
          ...(params.html ? { html: params.html } : {}),
        });

        const acceptedCount = Array.isArray(info.accepted) ? info.accepted.length : 1;
        const rejectedCount = Array.isArray(info.rejected) ? info.rejected.length : 0;
        const acceptedByProvider = acceptedCount > 0 && rejectedCount === 0;

        console.log(
          `[EMAIL DISPATCH] ${params.purposeLabel || 'Email'} to ${masked} accepted by ${status.provider} (messageId: ${info.messageId || 'n/a'})`
        );

        return {
          delivered: acceptedByProvider,
          acceptedByProvider,
          provider: status.provider,
          messageId: info.messageId,
          message: acceptedByProvider
            ? `Verification email accepted by ${status.provider} for ${masked}.`
            : `Email provider rejected delivery to ${masked}.`,
        };
      } catch (err) {
        console.error(
          `[EMAIL DISPATCH ERROR] ${status.provider} failed for ${masked}:`,
          (err as Error).message
        );
        return {
          delivered: false,
          acceptedByProvider: false,
          provider: `${status.provider} (Failed)`,
          message: `Email delivery failed via ${status.provider}: ${(err as Error).message}`,
        };
      }
    }

    // 2. Optional Resend HTTP fallback if configured
    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    const resendFrom = process.env.EMAIL_FROM?.trim() || smtp.fromEmail;
    if (resendApiKey && resendFrom) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: resendFrom,
            to: [params.to],
            subject: params.subject,
            text: params.text,
            ...(params.html ? { html: params.html } : {}),
          }),
        });

        if (res.ok) {
          const json: any = await res.json().catch(() => ({}));
          console.log(
            `[EMAIL DISPATCH] ${params.purposeLabel || 'Email'} to ${masked} accepted by Resend API`
          );
          return {
            delivered: true,
            acceptedByProvider: true,
            provider: 'Resend API',
            messageId: json?.id,
            message: `Email accepted by Resend API for ${masked}.`,
          };
        }

        const errText = await res.text().catch(() => '');
        console.error(
          `[EMAIL DISPATCH ERROR] Resend API failed (${res.status}) for ${masked}: ${errText}`
        );
        return {
          delivered: false,
          acceptedByProvider: false,
          provider: 'Resend API (Failed)',
          message: `Resend API rejected delivery to ${masked} (HTTP ${res.status}).`,
        };
      } catch (err) {
        console.error(
          `[EMAIL DISPATCH ERROR] Resend API unreachable for ${masked}:`,
          (err as Error).message
        );
        return {
          delivered: false,
          acceptedByProvider: false,
          provider: 'Resend API (Unavailable)',
          message: `Email delivery service unreachable while sending to ${masked}.`,
        };
      }
    }

    // 3. Unconfigured: honest audit log WITHOUT raw code
    console.warn(
      `[SECURITY AUDIT] ${params.purposeLabel || 'Email'} generated for ${masked}, but external email provider is not configured (${status.details})`
    );
    return {
      delivered: false,
      acceptedByProvider: false,
      provider: status.provider,
      message:
        `Verification challenge created for ${masked}, but external email delivery is not configured on the server. ` +
        `Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, and SMTP_SECURE in server environment variables.`,
    };
  }

  /**
   * Dispatch branded RedPulse verification code email (never logs raw code).
   */
  async sendVerificationCode(
    recipientEmail: string,
    code: string,
    purpose: VerificationTemplatePurpose,
    recipientName?: string | null
  ): Promise<EmailSendResult> {
    const expiresMinutes = purpose === 'ADMIN_LOGIN' ? 10 : 15;
    const rendered = renderVerificationEmail({
      purpose,
      code,
      recipientName,
      expiresMinutes,
    });

    return this.sendEmail({
      to: recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      purposeLabel: `${purpose} verification code`,
    });
  }

  /**
   * Dispatch security notification email (non-blocking, zero passwords/codes).
   */
  async sendSecurityNotification(params: {
    to: string;
    recipientName?: string | null;
    subject: string;
    heading: string;
    summary: string;
  }): Promise<EmailSendResult> {
    const rendered = renderSecurityAlertEmail(params);
    return this.sendEmail({
      to: params.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      purposeLabel: 'Security notification',
    });
  }

  /**
   * Dispatch a direct operational email when email provider is configured.
   */
  async sendDirectEmail(
    recipientEmail: string,
    subject: string,
    textBody: string
  ): Promise<{ delivered: boolean; provider: string; message: string }> {
    const res = await this.sendEmail({
      to: recipientEmail,
      subject,
      text: textBody,
      purposeLabel: 'Operational notice',
    });
    return {
      delivered: res.delivered,
      provider: res.provider,
      message: res.message,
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
