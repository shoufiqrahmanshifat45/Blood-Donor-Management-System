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
  private customFetch: typeof fetch | null = null;

  /**
   * Test hook: allow automated test suites to attach a local Nodemailer stream/JSON transport
   */
  setTestTransport(transport: Transporter | null) {
    this.customTransport = transport;
  }

  /**
   * Test hook: allow automated test suites to mock Resend HTTPS fetch calls cleanly
   */
  setTestFetch(fetchFn: typeof fetch | null) {
    this.customFetch = fetchFn;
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

  private getResendConfig() {
    const apiKey = process.env.RESEND_API_KEY?.trim() || '';
    const rawFrom = process.env.EMAIL_FROM?.trim() || '';
    const fromName =
      process.env.EMAIL_FROM_NAME?.trim() || process.env.SMTP_FROM_NAME?.trim() || 'RedPulse';
    const configured = Boolean(apiKey && rawFrom);
    const fromHeader = !rawFrom
      ? ''
      : rawFrom.includes('<')
        ? rawFrom
        : `${fromName} <${rawFrom}>`;

    return {
      apiKey,
      rawFrom,
      fromHeader,
      configured,
    };
  }

  /**
   * Report non-sensitive provider configuration status (safe for logs, API responses, and /api/health)
   */
  getProviderStatus(): MessagingProviderStatus {
    const smtp = this.getSmtpConfig();
    const resend = this.getResendConfig();

    if (this.customTransport) {
      return {
        configured: true,
        provider: 'SMTP (Nodemailer Test Transport)',
        details: 'Active Nodemailer test transport attached.',
        smtpConfigured: true,
        resendConfigured: resend.configured,
      };
    }

    if (resend.configured) {
      return {
        configured: true,
        provider: 'Resend API (HTTPS 443)',
        details: 'Configured via RESEND_API_KEY and EMAIL_FROM over HTTPS port 443.',
        smtpConfigured: smtp.configured,
        resendConfigured: true,
      };
    }

    if (smtp.configured) {
      const providerName = smtp.host.toLowerCase().includes('gmail')
        ? `Gmail SMTP (${smtp.port})`
        : `SMTP (${smtp.port})`;
      return {
        configured: true,
        provider: providerName,
        details: `Configured via SMTP (${smtp.secure ? 'SSL/TLS' : 'STARTTLS'} on port ${smtp.port}). Note: Free cloud instances often block outbound SMTP ports 25/465/587; use RESEND_API_KEY + EMAIL_FROM for HTTPS delivery.`,
        smtpConfigured: true,
        resendConfigured: false,
      };
    }

    return {
      configured: false,
      provider: 'None (Unconfigured)',
      details:
        'External email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM (recommended for Render Free over HTTPS 443), or configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM, and SMTP_SECURE.',
      smtpConfigured: false,
      resendConfigured: false,
    };
  }

  /**
   * Verify active email transport startup readiness safely without exposing credentials.
   * Skips SMTP port probing when Resend HTTPS API is active so Render Free startup never stalls on blocked SMTP ports.
   */
  async verifySmtpConnection(): Promise<{ ok: boolean; provider: string; details: string }> {
    const status = this.getProviderStatus();
    if (status.resendConfigured && !this.customTransport) {
      return {
        ok: true,
        provider: status.provider,
        details: status.details,
      };
    }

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
   * Send a formatted email through the configured provider:
   * 1. Explicit test transport (automated tests)
   * 2. Resend HTTPS API over port 443 (primary production transport when RESEND_API_KEY & EMAIL_FROM are set)
   * 3. Optional Nodemailer SMTP fallback (for environments with open outbound SMTP ports)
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
    const resend = this.getResendConfig();

    // 1. Explicit automated test transport hook
    if (this.customTransport) {
      return this.sendViaSmtp(params, masked, 'SMTP (Nodemailer Test Transport)', smtp.fromHeader);
    }

    // 2. Primary Production Delivery: Resend HTTPS API (Port 443 — works cleanly on Render Free)
    if (resend.configured) {
      try {
        const httpFetch = this.customFetch || fetch;
        const res = await httpFetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resend.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: resend.fromHeader,
            to: [params.to],
            subject: params.subject,
            text: params.text,
            ...(params.html ? { html: params.html } : {}),
          }),
          signal: AbortSignal.timeout(15000),
        });

        const payload: any = await res.json().catch(() => null);

        if (res.ok) {
          const messageId = payload?.id ? String(payload.id) : undefined;
          console.log(
            `[EMAIL DISPATCH] ${params.purposeLabel || 'Email'} to ${masked} accepted by Resend API (HTTPS 443)${messageId ? ` (id: ${messageId})` : ''}`
          );
          return {
            delivered: true,
            acceptedByProvider: true,
            provider: 'Resend API (HTTPS 443)',
            messageId,
            message: `Verification email accepted by Resend API for ${masked}.`,
          };
        }

        const providerError =
          payload?.message || payload?.error || `HTTP ${res.status} ${res.statusText || ''}`.trim();
        console.error(
          `[EMAIL DISPATCH ERROR] Resend API rejected (${res.status}) for ${masked}: ${providerError}`
        );
        return {
          delivered: false,
          acceptedByProvider: false,
          provider: 'Resend API (Rejected)',
          message: `Resend API rejected delivery to ${masked}: ${providerError}`,
        };
      } catch (err) {
        const errMsg = (err as Error)?.message || 'Unknown network error';
        console.error(
          `[EMAIL DISPATCH ERROR] Resend API request failed for ${masked}:`,
          errMsg
        );
        return {
          delivered: false,
          acceptedByProvider: false,
          provider: 'Resend API (Unavailable)',
          message: `Resend API delivery failed for ${masked}: ${errMsg}`,
        };
      }
    }

    // 3. Optional Nodemailer SMTP fallback (when Resend is not configured)
    if (smtp.configured) {
      return this.sendViaSmtp(params, masked, status.provider, smtp.fromHeader);
    }

    // 4. Unconfigured: honest audit log WITHOUT raw code or credentials
    console.warn(
      `[SECURITY AUDIT] ${params.purposeLabel || 'Email'} generated for ${masked}, but external email provider is not configured (${status.details})`
    );
    return {
      delivered: false,
      acceptedByProvider: false,
      provider: status.provider,
      message:
        `Verification challenge created for ${masked}, but external email delivery is not configured on the server. ` +
        `Configure RESEND_API_KEY and EMAIL_FROM (recommended for Render Free over HTTPS 443) or SMTP credentials.`,
    };
  }

  private async sendViaSmtp(
    params: {
      to: string;
      subject: string;
      html?: string;
      text: string;
      purposeLabel?: string;
    },
    masked: string,
    providerLabel: string,
    fromHeader: string
  ): Promise<EmailSendResult> {
    try {
      const transporter = this.createSmtpTransporter();
      const resolvedFrom = this.customTransport
        ? fromHeader || '"RedPulse" <no-reply@redpulse.local>'
        : fromHeader;

      const info = await transporter.sendMail({
        from: resolvedFrom,
        to: params.to,
        subject: params.subject,
        text: params.text,
        ...(params.html ? { html: params.html } : {}),
      });

      const acceptedCount = Array.isArray(info.accepted) ? info.accepted.length : 1;
      const rejectedCount = Array.isArray(info.rejected) ? info.rejected.length : 0;
      const acceptedByProvider = acceptedCount > 0 && rejectedCount === 0;

      console.log(
        `[EMAIL DISPATCH] ${params.purposeLabel || 'Email'} to ${masked} accepted by ${providerLabel} (messageId: ${info.messageId || 'n/a'})`
      );

      return {
        delivered: acceptedByProvider,
        acceptedByProvider,
        provider: providerLabel,
        messageId: info.messageId,
        message: acceptedByProvider
          ? `Verification email accepted by ${providerLabel} for ${masked}.`
          : `Email provider rejected delivery to ${masked}.`,
      };
    } catch (err) {
      console.error(
        `[EMAIL DISPATCH ERROR] ${providerLabel} failed for ${masked}:`,
        (err as Error).message
      );
      return {
        delivered: false,
        acceptedByProvider: false,
        provider: `${providerLabel} (Failed)`,
        message: `Email delivery failed via ${providerLabel}: ${(err as Error).message}`,
      };
    }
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
