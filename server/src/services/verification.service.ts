import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Role, VerificationPurpose } from '@prisma/client';
import { prisma, checkDatabaseConnection } from '../db/prisma.js';
import { env } from '../config/env.js';
import { notificationService } from './notification.service.js';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../utils/errors.js';

const RESEND_COOLDOWN_MS = 60 * 1000;
const RESEND_WINDOW_MS = 15 * 60 * 1000;
const MAX_RESENDS_PER_WINDOW = 5;

// Roles permitted to access the administrative dashboard
const ORGANIZATION_ROLES: Role[] = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.STAFF,
  Role.HOSPITAL_COORDINATOR,
];

// In-memory debug store for dev integration tests only (cleared in production)
const devCodeMemory = new Map<string, string>();

export class VerificationService {
  /**
   * Initiate Admin / Organization Verification Step 1:
   * Validates credentials and administrative eligibility, then issues a short-lived challenge
   */
  async initiateAdminVerification(data: { email: string; password: string }) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const normalizedEmail = data.email.trim().toLowerCase();

    // 1. Verify user exists
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      throw new UnauthorizedError('Invalid account credentials.');
    }

    if (!user.isActive) {
      throw new ForbiddenError('This organization account has been deactivated. Please contact your system administrator.');
    }

    // 2. Validate password safely
    let isMatch = false;
    try {
      isMatch = await bcrypt.compare(data.password, user.password);
    } catch {
      isMatch = false;
    }
    if (!isMatch) {
      throw new UnauthorizedError('Invalid account credentials.');
    }

    // 3. Strictly check administrative eligibility
    if (!ORGANIZATION_ROLES.includes(user.role)) {
      throw new ForbiddenError(
        'Access Denied: This account is not provisioned with administrative privileges. Please sign in through the General Member portal.'
      );
    }

    // 4. Rate-limiting verification challenges: Max 5 challenges per 15 minutes in production (50 in dev/test)
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    const recentChallengeCount = await prisma.verificationChallenge.count({
      where: {
        userId: user.id,
        purpose: VerificationPurpose.ADMIN_LOGIN,
        createdAt: { gte: fifteenMinutesAgo },
      },
    });

    const maxChallenges = env.NODE_ENV === 'production' ? 5 : 50;
    if (recentChallengeCount >= maxChallenges) {
      throw new BadRequestError('Too many verification requests. Please wait a few minutes before trying again.');
    }

    // 5. Invalidate any existing unused challenges for this user
    await prisma.verificationChallenge.updateMany({
      where: {
        userId: user.id,
        purpose: VerificationPurpose.ADMIN_LOGIN,
        isUsed: false,
      },
      data: { isUsed: true },
    });

    // 6. Generate unpredictable, short-lived 6-digit numeric verification code
    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(rawCode, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes expiry

    const challenge = await prisma.verificationChallenge.create({
      data: {
        userId: user.id,
        codeHash,
        purpose: VerificationPurpose.ADMIN_LOGIN,
        expiresAt,
        attempts: 0,
        maxAttempts: 5,
        isUsed: false,
      },
    });

    // In dev / test environment, store raw code in memory for programmatic test scripts (NEVER in API response)
    if (env.NODE_ENV !== 'production') {
      devCodeMemory.set(challenge.id, rawCode);
    }

    // 7. Dispatch via configured notification service (or record security audit)
    const dispatchResult = await notificationService.sendVerificationCode(
      user.email,
      rawCode,
      'ADMIN_LOGIN',
      user.name
    );

    const maskedEmail = notificationService.maskEmail(user.email);

    return {
      success: true,
      challengeId: challenge.id,
      maskedEmail,
      expiresInSeconds: 600,
      cooldownSeconds: 60,
      delivered: dispatchResult.delivered,
      acceptedByProvider: dispatchResult.acceptedByProvider,
      provider: dispatchResult.provider,
      providerConfigured: notificationService.getProviderStatus().configured,
      message: dispatchResult.delivered
        ? `A single-use verification code was sent to ${maskedEmail}. Valid for 10 minutes.`
        : dispatchResult.message,
    };
  }

  /**
   * Verify Admin / Organization Challenge Step 2:
   * Validates code, expiry, attempt limits, and single-use status before issuing administrative session
   */
  async verifyAdminChallenge(data: { challengeId: string; code: string }) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const { challengeId, code } = data;
    if (!challengeId || !code) {
      throw new BadRequestError('Challenge ID and verification code are required.');
    }

    const challenge = await prisma.verificationChallenge.findUnique({
      where: { id: challengeId },
      include: { user: true },
    });

    if (!challenge || challenge.purpose !== VerificationPurpose.ADMIN_LOGIN) {
      throw new BadRequestError('Invalid or expired verification session.');
    }

    // Check single-use status
    if (challenge.isUsed) {
      throw new BadRequestError('This verification code has already been used. Please request a new code.');
    }

    // Check expiry
    if (new Date() > challenge.expiresAt) {
      throw new BadRequestError('This verification code has expired. Please initiate a new sign-in.');
    }

    // Check attempt limits
    if (challenge.attempts >= challenge.maxAttempts) {
      throw new BadRequestError('Maximum verification attempts exceeded. Please initiate a new sign-in.');
    }

    // Increment attempts count
    const updatedAttempts = challenge.attempts + 1;
    await prisma.verificationChallenge.update({
      where: { id: challenge.id },
      data: { attempts: updatedAttempts },
    });

    // Verify code hash
    const isCodeValid = await bcrypt.compare(code.trim(), challenge.codeHash);
    if (!isCodeValid) {
      const remaining = challenge.maxAttempts - updatedAttempts;
      if (remaining <= 0) {
        throw new BadRequestError('Invalid verification code. Maximum attempts reached. Please initiate a new sign-in.');
      }
      throw new BadRequestError(`Invalid verification code. ${remaining} attempt(s) remaining.`);
    }

    // Mark challenge as used (single-use enforcement)
    await prisma.verificationChallenge.update({
      where: { id: challenge.id },
      data: { isUsed: true },
    });

    // Clean up dev memory
    devCodeMemory.delete(challenge.id);

    // Verify user is still authorized
    const user = challenge.user;
    if (!ORGANIZATION_ROLES.includes(user.role)) {
      throw new ForbiddenError('Unauthorized: Account lacks administrative privileges.');
    }

    // Update lastLoginAt
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    // Record Security Audit
    console.log(
      `[SECURITY AUDIT] Organization verification SUCCESS for user ${user.id} (${user.email}, role: ${user.role})`
    );

    // Generate JWT token with administrative role
    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN as any }
    );

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        avatarUrl: user.avatarUrl,
        isActive: user.isActive,
        createdAt: user.createdAt,
      },
      token,
    };
  }

  /**
   * Request password reset code
   */
  async initiatePasswordReset(email: string) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

    // Prevent account enumeration by always returning generic message
    const providerStatus = notificationService.getProviderStatus();
    if (!user) {
      return {
        success: true,
        cooldownSeconds: 60,
        delivered: false,
        acceptedByProvider: false,
        provider: providerStatus.provider,
        providerConfigured: providerStatus.configured,
        message: 'If an account exists with this email, a reset code has been dispatched.',
      };
    }

    // Invalidate existing password reset challenges
    await prisma.verificationChallenge.updateMany({
      where: {
        userId: user.id,
        purpose: VerificationPurpose.PASSWORD_RESET,
        isUsed: false,
      },
      data: { isUsed: true },
    });

    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(rawCode, 10);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins

    const challenge = await prisma.verificationChallenge.create({
      data: {
        userId: user.id,
        codeHash,
        targetEmail: user.email.toLowerCase(),
        purpose: VerificationPurpose.PASSWORD_RESET,
        expiresAt,
        attempts: 0,
        maxAttempts: 5,
        isUsed: false,
      },
    });

    if (env.NODE_ENV !== 'production') {
      devCodeMemory.set(`reset_${challenge.id}`, rawCode);
      devCodeMemory.set(challenge.id, rawCode);
    }

    const dispatchResult = await notificationService.sendVerificationCode(
      user.email,
      rawCode,
      'PASSWORD_RESET',
      user.name
    );

    return {
      success: true,
      challengeId: challenge.id,
      maskedEmail: notificationService.maskEmail(user.email),
      expiresInSeconds: 900,
      cooldownSeconds: 60,
      delivered: dispatchResult.delivered,
      acceptedByProvider: dispatchResult.acceptedByProvider,
      provider: dispatchResult.provider,
      providerConfigured: providerStatus.configured,
      message: dispatchResult.delivered
        ? 'If an account exists with this email, a reset code has been dispatched.'
        : dispatchResult.message,
    };
  }

  /**
   * Complete password reset with verified code
   */
  async resetPassword(data: { challengeId?: string; email?: string; code: string; newPassword: string }) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    let challenge: any = null;
    if (data.challengeId) {
      challenge = await prisma.verificationChallenge.findUnique({
        where: { id: data.challengeId },
        include: { user: true },
      });
    } else if (data.email) {
      const normalizedEmail = data.email.trim().toLowerCase();
      const user = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
      if (user) {
        challenge = await prisma.verificationChallenge.findFirst({
          where: {
            userId: user.id,
            purpose: VerificationPurpose.PASSWORD_RESET,
            isUsed: false,
          },
          orderBy: { createdAt: 'desc' },
          include: { user: true },
        });
      }
    }

    if (!challenge || challenge.purpose !== VerificationPurpose.PASSWORD_RESET) {
      throw new BadRequestError('Invalid or expired password reset request.');
    }

    if (challenge.isUsed || new Date() > challenge.expiresAt || challenge.attempts >= challenge.maxAttempts) {
      throw new BadRequestError('This reset code is invalid, expired, or max attempts have been exceeded.');
    }

    await prisma.verificationChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });

    const isMatch = await bcrypt.compare(data.code.trim(), challenge.codeHash);
    if (!isMatch) {
      throw new BadRequestError('Invalid reset code.');
    }

    const newHash = await bcrypt.hash(data.newPassword, 10);
    await prisma.$transaction([
      prisma.verificationChallenge.update({
        where: { id: challenge.id },
        data: { isUsed: true },
      }),
      prisma.user.update({
        where: { id: challenge.userId },
        data: { password: newHash },
      }),
    ]);

    devCodeMemory.delete(`reset_${challenge.id}`);
    devCodeMemory.delete(challenge.id);

    await notificationService.sendSecurityNotification({
      to: challenge.user.email,
      recipientName: challenge.user.name,
      subject: 'Your RedPulse Password Was Reset',
      heading: 'Password Reset Confirmation',
      summary:
        'Your RedPulse account password has been successfully updated using your single-use verification code. If you did not request this reset, contact an administrator immediately.',
    });

    return {
      success: true,
      message: 'Password reset successful. You may now sign in with your new password.',
    };
  }

  /**
   * Issue a single-use member email verification challenge (after signup or resend).
   */
  async issueMemberEmailVerification(userId: string, email: string, name?: string) {
    const normalizedEmail = email.trim().toLowerCase();

    await prisma.verificationChallenge.updateMany({
      where: {
        userId,
        purpose: VerificationPurpose.EMAIL_VERIFICATION,
        isUsed: false,
      },
      data: { isUsed: true },
    });

    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(rawCode, 10);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const challenge = await prisma.verificationChallenge.create({
      data: {
        userId,
        codeHash,
        targetEmail: normalizedEmail,
        purpose: VerificationPurpose.EMAIL_VERIFICATION,
        expiresAt,
        attempts: 0,
        maxAttempts: 5,
        isUsed: false,
      },
    });

    if (env.NODE_ENV !== 'production') {
      devCodeMemory.set(challenge.id, rawCode);
    }

    const dispatchResult = await notificationService.sendVerificationCode(
      normalizedEmail,
      rawCode,
      'EMAIL_VERIFICATION',
      name
    );

    const maskedEmail = notificationService.maskEmail(normalizedEmail);
    const providerStatus = notificationService.getProviderStatus();

    return {
      success: true,
      challengeId: challenge.id,
      maskedEmail,
      expiresInSeconds: 900,
      cooldownSeconds: 60,
      delivered: dispatchResult.delivered,
      acceptedByProvider: dispatchResult.acceptedByProvider,
      provider: dispatchResult.provider,
      providerConfigured: providerStatus.configured,
      message: dispatchResult.delivered
        ? `A 6-digit verification code was sent to ${maskedEmail}.`
        : dispatchResult.message,
    };
  }

  /**
   * Verify newly registered member's email ownership via 6-digit code.
   */
  async verifyMemberEmail(userId: string, data: { challengeId?: string; code: string }) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const challenge = data.challengeId
      ? await prisma.verificationChallenge.findUnique({
          where: { id: data.challengeId },
          include: { user: true },
        })
      : await prisma.verificationChallenge.findFirst({
          where: {
            userId,
            purpose: VerificationPurpose.EMAIL_VERIFICATION,
            isUsed: false,
          },
          orderBy: { createdAt: 'desc' },
          include: { user: true },
        });

    if (!challenge || challenge.purpose !== VerificationPurpose.EMAIL_VERIFICATION) {
      throw new BadRequestError('Invalid or expired email verification challenge.');
    }

    if (challenge.userId !== userId) {
      throw new ForbiddenError('You are not authorized to verify another member’s email.');
    }

    if (challenge.isUsed) {
      throw new BadRequestError('This verification code has already been used. Please request a new code.');
    }

    if (new Date() > challenge.expiresAt) {
      throw new BadRequestError('This verification code has expired. Please request a new code.');
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      throw new BadRequestError('Maximum verification attempts exceeded. Please request a new code.');
    }

    const updatedAttempts = challenge.attempts + 1;
    await prisma.verificationChallenge.update({
      where: { id: challenge.id },
      data: { attempts: updatedAttempts },
    });

    const isMatch = await bcrypt.compare(data.code.trim(), challenge.codeHash);
    if (!isMatch) {
      const remaining = challenge.maxAttempts - updatedAttempts;
      if (remaining <= 0) {
        throw new BadRequestError('Invalid verification code. Maximum attempts reached. Please request a new code.');
      }
      throw new BadRequestError(`Invalid verification code. ${remaining} attempt(s) remaining.`);
    }

    const [, updatedUser] = await prisma.$transaction([
      prisma.verificationChallenge.update({
        where: { id: challenge.id },
        data: { isUsed: true },
      }),
      prisma.user.update({
        where: { id: userId },
        data: {
          emailVerified: true,
          emailVerifiedAt: new Date(),
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          phone: true,
          avatarUrl: true,
          emailVerified: true,
          emailVerifiedAt: true,
          isActive: true,
          createdAt: true,
        },
      }),
    ]);

    devCodeMemory.delete(challenge.id);

    await notificationService.sendSecurityNotification({
      to: updatedUser.email,
      recipientName: updatedUser.name,
      subject: 'Welcome to RedPulse — Email Verified',
      heading: 'Your Email Address Is Verified',
      summary:
        'Thank you for verifying your email address on RedPulse. Your account security and donor notifications are now active.',
    });

    const token = jwt.sign(
      { userId: updatedUser.id, email: updatedUser.email, role: updatedUser.role },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN as any }
    );

    return {
      user: updatedUser,
      token,
      message: 'Your email address has been verified successfully.',
    };
  }

  /**
   * Resend verification code with 60s cooldown, sliding window rate limit, and previous code invalidation.
   */
  async resendVerificationCode(
    input: {
      purpose: 'ADMIN_LOGIN' | 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' | 'EMAIL_CHANGE';
      challengeId?: string;
      email?: string;
    },
    currentUserId?: string
  ) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const purpose = VerificationPurpose[input.purpose];
    if (
      (purpose === VerificationPurpose.EMAIL_VERIFICATION || purpose === VerificationPurpose.EMAIL_CHANGE) &&
      !currentUserId
    ) {
      throw new UnauthorizedError('Authentication is required to resend this verification code.');
    }

    let user: any = null;
    let targetEmail: string | null = null;

    if (input.challengeId) {
      const existingChallenge = await prisma.verificationChallenge.findUnique({
        where: { id: input.challengeId },
        include: { user: true },
      });
      if (!existingChallenge || existingChallenge.purpose !== purpose) {
        throw new BadRequestError('Invalid verification challenge reference.');
      }
      if (
        (purpose === VerificationPurpose.EMAIL_VERIFICATION || purpose === VerificationPurpose.EMAIL_CHANGE) &&
        existingChallenge.userId !== currentUserId
      ) {
        throw new ForbiddenError('You are not authorized to resend a code for another member.');
      }
      user = existingChallenge.user;
      targetEmail = existingChallenge.targetEmail || existingChallenge.user.email;
    } else if (purpose === VerificationPurpose.EMAIL_VERIFICATION && currentUserId) {
      user = await prisma.user.findUnique({ where: { id: currentUserId } });
      if (!user) throw new NotFoundError('User account not found.');
      targetEmail = user.email;
    } else if (purpose === VerificationPurpose.EMAIL_CHANGE && currentUserId) {
      user = await prisma.user.findUnique({ where: { id: currentUserId } });
      if (!user) throw new NotFoundError('User account not found.');
      const latestChange = await prisma.verificationChallenge.findFirst({
        where: { userId: currentUserId, purpose: VerificationPurpose.EMAIL_CHANGE },
        orderBy: { createdAt: 'desc' },
      });
      targetEmail = input.email?.trim().toLowerCase() || latestChange?.targetEmail || null;
      if (!targetEmail) {
        throw new BadRequestError('Please enter your new email address first.');
      }
    } else if (input.email) {
      const normalizedEmail = input.email.trim().toLowerCase();
      user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (!user) {
        const providerStatus = notificationService.getProviderStatus();
        return {
          success: true,
          cooldownSeconds: 60,
          delivered: false,
          acceptedByProvider: false,
          provider: providerStatus.provider,
          providerConfigured: providerStatus.configured,
          message: 'If an account exists with this email, a verification code has been dispatched.',
        };
      }
      targetEmail = user.email;
    } else {
      throw new BadRequestError('A challengeId or email address is required to resend the code.');
    }

    if (!user.isActive) {
      throw new ForbiddenError('This account is deactivated.');
    }

    if (purpose === VerificationPurpose.ADMIN_LOGIN && !ORGANIZATION_ROLES.includes(user.role)) {
      throw new ForbiddenError('Administrative role verification required.');
    }

    if (purpose === VerificationPurpose.EMAIL_CHANGE) {
      if (ORGANIZATION_ROLES.includes(user.role)) {
        throw new ForbiddenError('Administrator and organization staff account emails cannot be changed via this endpoint.');
      }
      const normalizedNew = (targetEmail || '').trim().toLowerCase();
      const [conflictUser, conflictAdmin] = await Promise.all([
        prisma.user.findUnique({ where: { email: normalizedNew }, select: { id: true } }),
        prisma.adminUser.findUnique({ where: { email: normalizedNew }, select: { id: true } }),
      ]);
      if ((conflictUser && conflictUser.id !== user.id) || conflictAdmin) {
        throw new ConflictError('This email address is already registered to another account.');
      }
    }

    if (purpose === VerificationPurpose.EMAIL_VERIFICATION && user.emailVerified) {
      throw new BadRequestError('Your email address is already verified.');
    }

    // Enforce 60-second resend cooldown & sliding 15-minute window limit
    const now = Date.now();
    const [latestChallenge, recentCount] = await Promise.all([
      prisma.verificationChallenge.findFirst({
        where: { userId: user.id, purpose },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.verificationChallenge.count({
        where: {
          userId: user.id,
          purpose,
          createdAt: { gte: new Date(now - RESEND_WINDOW_MS) },
        },
      }),
    ]);

    if (latestChallenge) {
      const elapsedMs = now - latestChallenge.createdAt.getTime();
      if (elapsedMs < RESEND_COOLDOWN_MS) {
        const retryAfterSeconds = Math.ceil((RESEND_COOLDOWN_MS - elapsedMs) / 1000);
        throw new AppError(
          `Please wait ${retryAfterSeconds} seconds before requesting another verification code.`,
          429,
          { retryAfterSeconds }
        );
      }
    }

    if (recentCount >= MAX_RESENDS_PER_WINDOW) {
      throw new AppError(
        'Too many verification code requests. Please wait 15 minutes before requesting another code.',
        429,
        { retryAfterSeconds: 900 }
      );
    }

    // Invalidate all previous unused codes for this user + purpose
    await prisma.verificationChallenge.updateMany({
      where: {
        userId: user.id,
        purpose,
        isUsed: false,
      },
      data: { isUsed: true },
    });

    const resolvedTarget = (targetEmail || user.email).trim().toLowerCase();
    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(rawCode, 10);
    const ttlMs = purpose === VerificationPurpose.ADMIN_LOGIN ? 10 * 60 * 1000 : 15 * 60 * 1000;
    const expiresAt = new Date(now + ttlMs);

    const newChallenge = await prisma.verificationChallenge.create({
      data: {
        userId: user.id,
        codeHash,
        targetEmail: resolvedTarget,
        purpose,
        expiresAt,
        attempts: 0,
        maxAttempts: 5,
        isUsed: false,
      },
    });

    if (env.NODE_ENV !== 'production') {
      devCodeMemory.set(newChallenge.id, rawCode);
      if (purpose === VerificationPurpose.PASSWORD_RESET) {
        devCodeMemory.set(`reset_${newChallenge.id}`, rawCode);
      }
    }

    const dispatchResult = await notificationService.sendVerificationCode(
      resolvedTarget,
      rawCode,
      input.purpose,
      user.name
    );

    const maskedEmail = notificationService.maskEmail(resolvedTarget);
    const providerStatus = notificationService.getProviderStatus();

    return {
      success: true,
      challengeId: newChallenge.id,
      maskedEmail,
      expiresInSeconds: Math.floor(ttlMs / 1000),
      cooldownSeconds: 60,
      delivered: dispatchResult.delivered,
      acceptedByProvider: dispatchResult.acceptedByProvider,
      provider: dispatchResult.provider,
      providerConfigured: providerStatus.configured,
      message: dispatchResult.delivered
        ? `A new verification code was sent to ${maskedEmail}. Previous codes have been invalidated.`
        : dispatchResult.message,
    };
  }

  /**
   * Step 1 of Member Email Change:
   * Validates authentication, prevents admin/super-admin modification, checks duplicate email,
   * and issues a single-use expiring verification challenge to the NEW email address.
   */
  async initiateEmailChange(userId: string, newEmail: string) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundError('User account not found.');
    }
    if (!user.isActive) {
      throw new ForbiddenError('Your account is deactivated.');
    }

    // Keep Super Admin and organization staff accounts completely unaffected by member self-service email change
    if (ORGANIZATION_ROLES.includes(user.role)) {
      throw new ForbiddenError(
        'Administrator and organization staff account emails are protected and cannot be changed via member self-service.'
      );
    }

    const normalizedNewEmail = newEmail.trim().toLowerCase();
    if (normalizedNewEmail === user.email.toLowerCase()) {
      throw new BadRequestError('The new email address must be different from your current email address.');
    }

    // Prevent duplicate email addresses across users and legacy admin_users
    const [existingUser, existingAdmin] = await Promise.all([
      prisma.user.findUnique({ where: { email: normalizedNewEmail }, select: { id: true } }),
      prisma.adminUser.findUnique({ where: { email: normalizedNewEmail }, select: { id: true } }),
    ]);

    if ((existingUser && existingUser.id !== userId) || existingAdmin) {
      throw new ConflictError('This email address is already registered to another account.');
    }

    // Rate limit email-change verification challenges per user
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    const recentCount = await prisma.verificationChallenge.count({
      where: {
        userId: user.id,
        purpose: VerificationPurpose.EMAIL_CHANGE,
        createdAt: { gte: fifteenMinutesAgo },
      },
    });
    const maxChallenges = env.NODE_ENV === 'production' ? 5 : 50;
    if (recentCount >= maxChallenges) {
      throw new BadRequestError('Too many email change requests. Please wait a few minutes before trying again.');
    }

    // Invalidate existing unused email-change challenges for this user
    await prisma.verificationChallenge.updateMany({
      where: {
        userId: user.id,
        purpose: VerificationPurpose.EMAIL_CHANGE,
        isUsed: false,
      },
      data: { isUsed: true },
    });

    const rawCode = crypto.randomInt(100000, 1000000).toString();
    const codeHash = await bcrypt.hash(rawCode, 10);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const challenge = await prisma.verificationChallenge.create({
      data: {
        userId: user.id,
        codeHash,
        targetEmail: normalizedNewEmail,
        purpose: VerificationPurpose.EMAIL_CHANGE,
        expiresAt,
        attempts: 0,
        maxAttempts: 5,
        isUsed: false,
      },
    });

    if (env.NODE_ENV !== 'production') {
      devCodeMemory.set(challenge.id, rawCode);
    }

    const dispatchResult = await notificationService.sendVerificationCode(
      normalizedNewEmail,
      rawCode,
      'EMAIL_CHANGE',
      user.name
    );
    const maskedEmail = notificationService.maskEmail(normalizedNewEmail);
    const providerStatus = notificationService.getProviderStatus();

    return {
      success: true,
      challengeId: challenge.id,
      maskedEmail,
      expiresInSeconds: 900,
      cooldownSeconds: 60,
      delivered: dispatchResult.delivered,
      acceptedByProvider: dispatchResult.acceptedByProvider,
      provider: dispatchResult.provider,
      providerConfigured: providerStatus.configured,
      message: dispatchResult.message,
    };
  }

  /**
   * Step 2 of Member Email Change:
   * Validates ownership, single-use code, expiry, and attempt limit,
   * then updates the existing user's email without creating any duplicate account.
   */
  async verifyEmailChange(userId: string, data: { challengeId: string; code: string }) {
    const isDbConnected = await checkDatabaseConnection();
    if (!isDbConnected) {
      throw new ServiceUnavailableError('Database service unavailable.');
    }

    const challenge = await prisma.verificationChallenge.findUnique({
      where: { id: data.challengeId },
      include: { user: true },
    });

    if (!challenge || challenge.purpose !== VerificationPurpose.EMAIL_CHANGE) {
      throw new BadRequestError('Invalid or expired email verification challenge.');
    }

    // Strict ownership enforcement: member can only verify their own challenge
    if (challenge.userId !== userId) {
      throw new ForbiddenError('You are not authorized to verify another member’s email change request.');
    }

    if (ORGANIZATION_ROLES.includes(challenge.user.role)) {
      throw new ForbiddenError('Administrator and organization staff account emails cannot be changed via this endpoint.');
    }

    if (challenge.isUsed) {
      throw new BadRequestError('This verification code has already been used. Please request a new code.');
    }

    if (new Date() > challenge.expiresAt) {
      throw new BadRequestError('This verification code has expired. Please request a new code.');
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      throw new BadRequestError('Maximum verification attempts exceeded. Please initiate a new email change.');
    }

    const updatedAttempts = challenge.attempts + 1;
    await prisma.verificationChallenge.update({
      where: { id: challenge.id },
      data: { attempts: updatedAttempts },
    });

    const isCodeValid = await bcrypt.compare(data.code.trim(), challenge.codeHash);
    if (!isCodeValid) {
      const remaining = challenge.maxAttempts - updatedAttempts;
      if (remaining <= 0) {
        throw new BadRequestError('Invalid verification code. Maximum attempts reached. Please request a new code.');
      }
      throw new BadRequestError(`Invalid verification code. ${remaining} attempt(s) remaining.`);
    }

    const targetEmail = challenge.targetEmail?.trim().toLowerCase();
    if (!targetEmail) {
      throw new BadRequestError('Verification challenge is missing the target email address.');
    }

    // Re-check uniqueness and linked donor, then apply atomically via batch $transaction (PgBouncer-safe)
    const [conflictUser, conflictAdmin, linkedDonor] = await Promise.all([
      prisma.user.findUnique({ where: { email: targetEmail }, select: { id: true } }),
      prisma.adminUser.findUnique({ where: { email: targetEmail }, select: { id: true } }),
      prisma.donor.findUnique({ where: { userId }, select: { id: true } }),
    ]);

    if ((conflictUser && conflictUser.id !== userId) || conflictAdmin) {
      throw new ConflictError('This email address is already registered to another account.');
    }

    const txOps: any[] = [
      prisma.verificationChallenge.update({
        where: { id: challenge.id },
        data: { isUsed: true },
      }),
      prisma.user.update({
        where: { id: userId },
        data: {
          email: targetEmail,
          emailVerified: true,
          emailVerifiedAt: new Date(),
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          phone: true,
          avatarUrl: true,
          emailVerified: true,
          emailVerifiedAt: true,
          isActive: true,
          createdAt: true,
        },
      }),
    ];

    if (linkedDonor) {
      txOps.push(
        prisma.donor.update({
          where: { id: linkedDonor.id },
          data: { email: targetEmail },
        })
      );
    }

    const txResults = await prisma.$transaction(txOps);
    const updatedUser = txResults[1];

    devCodeMemory.delete(challenge.id);

    await notificationService.sendSecurityNotification({
      to: updatedUser.email,
      recipientName: updatedUser.name,
      subject: 'Your RedPulse Email Address Was Updated',
      heading: 'Primary Email Address Changed',
      summary: `Your RedPulse account email has been successfully changed to ${updatedUser.email}. If you did not authorize this update, contact an administrator immediately.`,
    });

    const token = jwt.sign(
      { userId: updatedUser.id, email: updatedUser.email, role: updatedUser.role },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN as any }
    );

    return {
      user: updatedUser,
      token,
      message: 'Email address verified and updated successfully.',
    };
  }

  /**
   * Internal dev helper for integration test scripts only
   */
  getDevCodeForTest(challengeId: string): string | null {
    if (env.NODE_ENV === 'production') return null;
    return devCodeMemory.get(challengeId) || null;
  }
}

export const verificationService = new VerificationService();
