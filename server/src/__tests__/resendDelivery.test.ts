import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { Role } from '@prisma/client';
import { app } from '../app.js';
import { prisma } from '../db/prisma.js';
import { notificationService } from '../services/notification.service.js';

function extractSixDigitCode(textOrHtml: string): string {
  const match = textOrHtml.match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error('Expected a 6-digit verification code in email payload');
  }
  return match[1];
}

describe('Resend HTTPS API (Port 443) Production Email Delivery', () => {
  const createdUserIds: string[] = [];

  after(async () => {
    notificationService.setTestTransport(null);
    notificationService.setTestFetch(null);
    if (createdUserIds.length > 0) {
      await prisma.verificationChallenge.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  test('1. Resend HTTPS API (port 443) is prioritized over SMTP across all email flows without SMTP timeout', async () => {
    const prevEnv = {
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      EMAIL_FROM: process.env.EMAIL_FROM,
      EMAIL_FROM_NAME: process.env.EMAIL_FROM_NAME,
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      SMTP_USER: process.env.SMTP_USER,
      SMTP_PASS: process.env.SMTP_PASS,
      SMTP_FROM: process.env.SMTP_FROM,
    };

    const resendRequests: Array<{ url: string; authHeader: string; body: any }> = [];
    notificationService.setTestTransport(null);
    notificationService.setTestFetch((async (url: any, init: any) => {
      const parsedBody = JSON.parse(String(init?.body || '{}'));
      resendRequests.push({
        url: String(url),
        authHeader: String(init?.headers?.Authorization || ''),
        body: parsedBody,
      });
      return new Response(JSON.stringify({ id: `re_msg_${resendRequests.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as any);

    try {
      // Configure Resend alongside unreachable SMTP port to verify SMTP never blocks Resend
      process.env.RESEND_API_KEY = 're_test_secret_token_do_not_leak';
      process.env.EMAIL_FROM = 'noreply@redpulse.org';
      process.env.EMAIL_FROM_NAME = 'RedPulse';
      process.env.SMTP_HOST = '127.0.0.1';
      process.env.SMTP_PORT = '1';
      process.env.SMTP_USER = 'blocked@gmail.com';
      process.env.SMTP_PASS = 'blocked-pass';
      process.env.SMTP_FROM = 'blocked@gmail.com';

      // Health & startup check must prefer Resend over HTTPS 443 and skip SMTP probe
      const healthRes = await request(app).get('/api/health');
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.body.emailProvider.configured, true);
      assert.equal(healthRes.body.emailProvider.provider, 'Resend API (HTTPS 443)');
      assert.equal(healthRes.body.emailProvider.resendConfigured, true);
      assert.ok(!JSON.stringify(healthRes.body).includes(process.env.RESEND_API_KEY));

      const startupCheck = await notificationService.verifySmtpConnection();
      assert.equal(startupCheck.ok, true);
      assert.equal(startupCheck.provider, 'Resend API (HTTPS 443)');

      const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const pass = 'ResendTestPass123!';

      // Flow A: Member Registration verification + Resend code + Email Verification + Security welcome
      const memberEmail = `resend_member_${suffix}@example.com`;
      const regRes = await request(app).post('/api/auth/register').send({
        name: 'Resend Member',
        email: memberEmail,
        password: pass,
      });
      assert.equal(regRes.status, 201);
      createdUserIds.push(regRes.body.data.user.id);
      assert.equal(regRes.body.data.verification.delivered, true);
      assert.equal(regRes.body.data.verification.provider, 'Resend API (HTTPS 443)');

      const firstChallengeId = regRes.body.data.verification.challengeId as string;
      const memberToken = regRes.body.data.token as string;
      const sentMemberMail = resendRequests[resendRequests.length - 1];
      assert.equal(sentMemberMail.url, 'https://api.resend.com/emails');
      assert.equal(sentMemberMail.authHeader, `Bearer ${process.env.RESEND_API_KEY}`);
      assert.equal(sentMemberMail.body.from, 'RedPulse <noreply@redpulse.org>');
      assert.deepEqual(sentMemberMail.body.to, [memberEmail]);

      // Flow B: Resend Verification Code
      await prisma.verificationChallenge.update({
        where: { id: firstChallengeId },
        data: { createdAt: new Date(Date.now() - 65 * 1000) },
      });
      const resendRes = await request(app)
        .post('/api/auth/resend-code')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ purpose: 'EMAIL_VERIFICATION', challengeId: firstChallengeId });
      assert.equal(resendRes.status, 200);
      assert.equal(resendRes.body.data.delivered, true);
      assert.equal(resendRes.body.data.provider, 'Resend API (HTTPS 443)');
      const secondCode = extractSixDigitCode(resendRequests[resendRequests.length - 1].body.text);

      // Verify member email (triggers Welcome security notification via Resend)
      const beforeVerifyCount = resendRequests.length;
      const verifyMemberRes = await request(app)
        .post('/api/auth/verify-email')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ challengeId: resendRes.body.data.challengeId, code: secondCode });
      assert.equal(verifyMemberRes.status, 200);
      assert.equal(resendRequests.length, beforeVerifyCount + 1);
      assert.ok(resendRequests[resendRequests.length - 1].body.subject.includes('Email Verified'));

      // Flow C: Admin/Staff Organization Login verification via Resend
      const adminEmail = `resend_admin_${suffix}@example.com`;
      const adminUser = await prisma.user.create({
        data: {
          name: 'Resend Admin',
          email: adminEmail,
          password: await bcrypt.hash(pass, 10),
          role: Role.ADMIN,
          isActive: true,
        },
      });
      createdUserIds.push(adminUser.id);
      const adminInitRes = await request(app).post('/api/auth/organization/initiate').send({
        email: adminEmail,
        password: pass,
      });
      assert.equal(adminInitRes.status, 200);
      assert.equal(adminInitRes.body.data.delivered, true);
      assert.equal(adminInitRes.body.data.provider, 'Resend API (HTTPS 443)');
      const adminCode = extractSixDigitCode(resendRequests[resendRequests.length - 1].body.text);
      const adminVerifyRes = await request(app).post('/api/auth/organization/verify').send({
        challengeId: adminInitRes.body.data.challengeId,
        code: adminCode,
      });
      assert.equal(adminVerifyRes.status, 200);
      assert.ok(adminVerifyRes.body.data.token);

      // Flow D: Forgot Password + Reset confirmation security email via Resend
      const forgotRes = await request(app).post('/api/auth/forgot-password').send({ email: memberEmail });
      assert.equal(forgotRes.status, 200);
      assert.equal(forgotRes.body.data.delivered, true);
      assert.equal(forgotRes.body.data.provider, 'Resend API (HTTPS 443)');
      const resetCode = extractSixDigitCode(resendRequests[resendRequests.length - 1].body.text);

      const beforeResetCount = resendRequests.length;
      const resetRes = await request(app).post('/api/auth/reset-password').send({
        challengeId: forgotRes.body.data.challengeId,
        code: resetCode,
        newPassword: 'UpdatedResendPass123!',
      });
      assert.equal(resetRes.status, 200);
      assert.equal(resendRequests.length, beforeResetCount + 1);
      assert.ok(resendRequests[resendRequests.length - 1].body.subject.includes('Password Was Reset'));
    } finally {
      notificationService.setTestFetch(null);
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  test('2. Resend HTTPS API rejection (403) and network failures report accurate status without leaking secrets', async () => {
    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.EMAIL_FROM;
    notificationService.setTestTransport(null);

    try {
      process.env.RESEND_API_KEY = 're_secret_never_leak_999';
      process.env.EMAIL_FROM = 'unverified@example.org';

      // Case A: HTTP 403 domain verification rejection
      notificationService.setTestFetch((async () => {
        return new Response(JSON.stringify({ message: 'Domain example.org is not verified.' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as any);

      const rejectRes = await notificationService.sendVerificationCode('target@example.com', '654321', 'ADMIN_LOGIN');
      assert.equal(rejectRes.delivered, false);
      assert.equal(rejectRes.acceptedByProvider, false);
      assert.equal(rejectRes.provider, 'Resend API (Rejected)');
      assert.ok(rejectRes.message.includes('Domain example.org is not verified.'));
      assert.ok(!rejectRes.message.includes(process.env.RESEND_API_KEY));

      // Case B: HTTPS network failure
      notificationService.setTestFetch((async () => {
        throw new Error('EAI_AGAIN api.resend.com');
      }) as any);

      const outageRes = await notificationService.sendSecurityNotification({
        to: 'target@example.com',
        subject: 'Alert',
        heading: 'Security Alert',
        summary: 'Summary',
      });
      assert.equal(outageRes.delivered, false);
      assert.equal(outageRes.acceptedByProvider, false);
      assert.equal(outageRes.provider, 'Resend API (Unavailable)');
      assert.ok(outageRes.message.includes('EAI_AGAIN'));
      assert.ok(!outageRes.message.includes(process.env.RESEND_API_KEY));
    } finally {
      notificationService.setTestFetch(null);
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = prevFrom;
    }
  });
});
