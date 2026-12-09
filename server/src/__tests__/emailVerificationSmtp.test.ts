import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import request from 'supertest';
import { Role, VerificationPurpose } from '@prisma/client';
import { app } from '../app.js';
import { prisma } from '../db/prisma.js';
import { notificationService } from '../services/notification.service.js';

interface CapturedEmail {
  from: any;
  to: any;
  subject: string;
  html: string;
  text: string;
  messageId: string;
}

function extractSixDigitCode(textOrHtml: string): string {
  const match = textOrHtml.match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error('Expected a 6-digit verification code in email payload');
  }
  return match[1];
}

describe('Email Verification & SMTP Integration Workflow', () => {
  const createdUserIds: string[] = [];
  const capturedEmails: CapturedEmail[] = [];

  const jsonTransport = nodemailer.createTransport({ jsonTransport: true });

  const installCapturingTransport = () => {
    notificationService.setTestTransport({
      sendMail: async (mailOptions: any) => {
        const compiled = await jsonTransport.sendMail(mailOptions);
        capturedEmails.push({
          from: mailOptions.from,
          to: mailOptions.to,
          subject: String(mailOptions.subject || ''),
          html: String(mailOptions.html || ''),
          text: String(mailOptions.text || ''),
          messageId: compiled.messageId,
        });
        return {
          messageId: compiled.messageId,
          accepted: [String(mailOptions.to)],
          rejected: [],
        };
      },
      verify: async () => true,
    } as any);
  };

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

  test('1. Health endpoint exposes safe emailProvider status without SMTP secrets', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.ok(res.body.emailProvider, 'emailProvider status should be returned');
    assert.equal(typeof res.body.emailProvider.configured, 'boolean');
    assert.equal(typeof res.body.emailProvider.provider, 'string');
    const serialized = JSON.stringify(res.body);
    assert.equal(res.body.emailProvider.pass, undefined);
    assert.equal(res.body.emailProvider.user, undefined);
    if (process.env.SMTP_PASS) {
      assert.ok(!serialized.includes(process.env.SMTP_PASS), 'must never leak SMTP password value');
    }
  });

  test('2. Member registration, email verification, invalid/expired/reused code, cooldown & resend', async () => {
    installCapturingTransport();
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const memberEmail = `member_smtp_${suffix}@example.com`;
    const otherEmail = `other_smtp_${suffix}@example.com`;

    // Register member A
    const regRes = await request(app).post('/api/auth/register').send({
      name: 'SMTP Member Tester',
      email: memberEmail,
      password: 'Password123!',
      phone: `+8801715${Math.floor(100000 + Math.random() * 899999)}`,
    });

    assert.equal(regRes.status, 201);
    const memberId = regRes.body.data.user.id as string;
    const memberToken = regRes.body.data.token as string;
    createdUserIds.push(memberId);

    assert.equal(regRes.body.data.user.emailVerified, false);
    assert.ok(regRes.body.data.verification.challengeId);
    assert.equal(regRes.body.data.verification.delivered, true);
    assert.equal(regRes.body.data.verification.acceptedByProvider, true);

    const firstEmail = capturedEmails.find((e) => String(e.to).includes(memberEmail));
    assert.ok(firstEmail, 'Registration verification email should be dispatched');
    assert.equal(firstEmail.subject, 'Verify Your RedPulse Email Address');
    assert.ok(firstEmail.html.includes('Every Beat Saves a Life'), 'Expected RedPulse branding in HTML');

    const firstCode = extractSixDigitCode(firstEmail.text);
    const firstChallengeId = regRes.body.data.verification.challengeId as string;

    // Register member B to test cross-user isolation
    const regOther = await request(app).post('/api/auth/register').send({
      name: 'Other Member',
      email: otherEmail,
      password: 'Password123!',
    });
    assert.equal(regOther.status, 201);
    const otherId = regOther.body.data.user.id as string;
    const otherToken = regOther.body.data.token as string;
    createdUserIds.push(otherId);

    // Cross-user verify attempt must fail with 403
    const crossVerify = await request(app)
      .post('/api/auth/verify-email')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ challengeId: firstChallengeId, code: firstCode });
    assert.equal(crossVerify.status, 403);

    // Incorrect code rejected
    const badVerify = await request(app)
      .post('/api/auth/verify-email')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ challengeId: firstChallengeId, code: '000000' === firstCode ? '111111' : '000000' });
    assert.equal(badVerify.status, 400);

    // Resend within 60s cooldown must be blocked with 429
    const cooldownRes = await request(app)
      .post('/api/auth/resend-code')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ purpose: 'EMAIL_VERIFICATION', challengeId: firstChallengeId });
    assert.equal(cooldownRes.status, 429);

    // Backdate challenge createdAt to simulate cooldown elapsed, then resend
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
    const secondChallengeId = resendRes.body.data.challengeId as string;
    assert.notEqual(secondChallengeId, firstChallengeId);

    // Old code must now be invalidated and rejected
    const oldCodeAttempt = await request(app)
      .post('/api/auth/verify-email')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ challengeId: firstChallengeId, code: firstCode });
    assert.equal(oldCodeAttempt.status, 400);

    // Expired code test: temporarily mark secondChallenge expired then try, then restore
    const secondEmail = capturedEmails[capturedEmails.length - 1];
    const secondCode = extractSixDigitCode(secondEmail.text);

    await prisma.verificationChallenge.update({
      where: { id: secondChallengeId },
      data: { expiresAt: new Date(Date.now() - 5000) },
    });
    const expiredRes = await request(app)
      .post('/api/auth/verify-email')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ challengeId: secondChallengeId, code: secondCode });
    assert.equal(expiredRes.status, 400);

    // Restore valid expiry and verify successfully
    await prisma.verificationChallenge.update({
      where: { id: secondChallengeId },
      data: { expiresAt: new Date(Date.now() + 10 * 60 * 1000) },
    });
    const okVerify = await request(app)
      .post('/api/auth/verify-email')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ challengeId: secondChallengeId, code: secondCode });
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.body.data.user.emailVerified, true);

    // Confirm DB persisted emailVerified = true and isUsed = true
    const dbUser = await prisma.user.findUnique({ where: { id: memberId } });
    assert.equal(dbUser?.emailVerified, true);
    assert.ok(dbUser?.emailVerifiedAt);
    const dbChallenge = await prisma.verificationChallenge.findUnique({ where: { id: secondChallengeId } });
    assert.equal(dbChallenge?.isUsed, true);

    // Code reuse must fail
    const reuseRes = await request(app)
      .post('/api/auth/verify-email')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({ challengeId: secondChallengeId, code: secondCode });
    assert.equal(reuseRes.status, 400);
  });

  test('3. Admin/Staff Organization Login (SUPER_ADMIN) real SMTP 2FA + non-admin rejection', async () => {
    installCapturingTransport();
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const adminEmail = `sa_smtp_${suffix}@example.com`;
    const donorEmail = `donor_block_${suffix}@example.com`;
    const pass = 'SuperAdminPass123!';
    const hash = await bcrypt.hash(pass, 10);

    const [saUser, donorUser] = await Promise.all([
      prisma.user.create({
        data: {
          name: 'Super Admin SMTP Tester',
          email: adminEmail,
          password: hash,
          role: Role.SUPER_ADMIN,
          isActive: true,
          emailVerified: true,
        },
      }),
      prisma.user.create({
        data: {
          name: 'Non-Admin Donor',
          email: donorEmail,
          password: hash,
          role: Role.DONOR,
          isActive: true,
        },
      }),
    ]);
    createdUserIds.push(saUser.id, donorUser.id);

    // Non-admin donor must be denied organization login initiation
    const deniedRes = await request(app).post('/api/auth/organization/initiate').send({
      email: donorEmail,
      password: pass,
    });
    assert.equal(deniedRes.status, 403);

    // SUPER_ADMIN initiates organization verification
    const beforeCount = capturedEmails.length;
    const initRes = await request(app).post('/api/auth/organization/initiate').send({
      email: adminEmail,
      password: pass,
    });
    assert.equal(initRes.status, 200);
    assert.equal(initRes.body.data.delivered, true);
    assert.equal(initRes.body.data.acceptedByProvider, true);

    const challengeId = initRes.body.data.challengeId as string;
    const adminMail = capturedEmails.slice(beforeCount).find((e) => String(e.to).includes(adminEmail));
    assert.ok(adminMail, 'Admin verification email must be dispatched');
    assert.equal(adminMail.subject, 'RedPulse Organization Sign-In Verification Code');
    const adminCode = extractSixDigitCode(adminMail.text);

    // Incorrect code must fail (do not allow verification bypass)
    const wrongAdminCode = await request(app).post('/api/auth/organization/verify').send({
      challengeId,
      code: adminCode === '999999' ? '888888' : '999999',
    });
    assert.equal(wrongAdminCode.status, 400);

    // Valid code authenticates SUPER_ADMIN
    const verifyRes = await request(app).post('/api/auth/organization/verify').send({
      challengeId,
      code: adminCode,
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.user.role, 'SUPER_ADMIN');
    assert.ok(verifyRes.body.data.token);

    // Replay / reuse rejected
    const replayRes = await request(app).post('/api/auth/organization/verify').send({
      challengeId,
      code: adminCode,
    });
    assert.equal(replayRes.status, 400);
  });

  test('4. Forgot Password & Reset Password with anti-enumeration and security confirmation email', async () => {
    installCapturingTransport();
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const userEmail = `reset_smtp_${suffix}@example.com`;
    const oldPass = 'OldPassword123!';
    const newPass = 'NewPassword456!';

    const user = await prisma.user.create({
      data: {
        name: 'Reset SMTP User',
        email: userEmail,
        password: await bcrypt.hash(oldPass, 10),
        role: Role.DONOR,
        isActive: true,
      },
    });
    createdUserIds.push(user.id);

    // Unknown email returns generic 200 without challengeId and sends zero email
    const emailsBeforeUnknown = capturedEmails.length;
    const unknownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: `nonexistent_${suffix}@example.com` });
    assert.equal(unknownRes.status, 200);
    assert.equal(unknownRes.body.data.challengeId, undefined);
    assert.equal(capturedEmails.length, emailsBeforeUnknown);

    // Known email receives reset code
    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: userEmail });
    assert.equal(forgotRes.status, 200);
    assert.equal(forgotRes.body.data.delivered, true);

    const resetEmail = capturedEmails[capturedEmails.length - 1];
    assert.ok(resetEmail.subject.includes('Password Reset'));
    const resetCode = extractSixDigitCode(resetEmail.text);

    // Complete reset via email + code (supports non-enumerating client flow)
    const countBeforeReset = capturedEmails.length;
    const resetRes = await request(app).post('/api/auth/reset-password').send({
      email: userEmail,
      code: resetCode,
      newPassword: newPass,
    });
    assert.equal(resetRes.status, 200);

    // Security confirmation email should have been sent
    const secMail = capturedEmails.slice(countBeforeReset).find((e) => String(e.to).includes(userEmail));
    assert.ok(secMail, 'Security confirmation email must be sent after password reset');

    // Old password no longer works; new password succeeds
    const oldLogin = await request(app).post('/api/auth/login').send({ email: userEmail, password: oldPass });
    assert.equal(oldLogin.status, 401);
    const newLogin = await request(app).post('/api/auth/login').send({ email: userEmail, password: newPass });
    assert.equal(newLogin.status, 200);

    // Reset code cannot be reused
    const reuseReset = await request(app).post('/api/auth/reset-password').send({
      challengeId: forgotRes.body.data.challengeId,
      code: resetCode,
      newPassword: 'AnotherPassword789!',
    });
    assert.equal(reuseReset.status, 400);
  });

  test('5. Graceful SMTP failure handling never fakes delivery success', async () => {
    notificationService.setTestTransport({
      sendMail: async () => {
        throw new Error('ECONNREFUSED: Simulated SMTP outage');
      },
      verify: async () => {
        throw new Error('ECONNREFUSED');
      },
    } as any);

    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const adminEmail = `sa_outage_${suffix}@example.com`;
    const pass = 'SuperOutage123!';
    const saUser = await prisma.user.create({
      data: {
        name: 'Outage Admin',
        email: adminEmail,
        password: await bcrypt.hash(pass, 10),
        role: Role.SUPER_ADMIN,
        isActive: true,
      },
    });
    createdUserIds.push(saUser.id);

    const initRes = await request(app).post('/api/auth/organization/initiate').send({
      email: adminEmail,
      password: pass,
    });
    assert.equal(initRes.status, 200);
    assert.equal(initRes.body.data.delivered, false);
    assert.equal(initRes.body.data.acceptedByProvider, false);
    assert.ok(initRes.body.data.challengeId, 'Challenge still persisted in DB for recovery');

    // Reset transport so real env behavior is restored
    notificationService.setTestTransport(null);
  });
});
