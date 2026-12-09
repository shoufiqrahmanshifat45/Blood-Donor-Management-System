import { Router } from 'express';
import { AuthController } from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import { authenticate, optionalAuthenticate } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimiter.js';
import {
  registerSchema,
  loginSchema,
  updateProfileSchema,
  changePasswordSchema,
  organizationInitiateSchema,
  organizationVerifySchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  initiateEmailChangeSchema,
  verifyEmailChangeSchema,
  verifyEmailSchema,
  resendCodeSchema,
} from '../validation/auth.schema.js';

const router = Router();
const controller = new AuthController();

// Public routes with brute-force rate limiting
router.post('/register', authLimiter, validate({ body: registerSchema }), controller.register);
router.post('/login', authLimiter, validate({ body: loginSchema }), controller.login);
router.post('/logout', controller.logout);

// Organization Admin 2FA verification challenge routes
router.post(
  '/organization/initiate',
  authLimiter,
  validate({ body: organizationInitiateSchema }),
  controller.initiateOrganizationLogin
);
router.post(
  '/organization/verify',
  authLimiter,
  validate({ body: organizationVerifySchema }),
  controller.verifyOrganizationLogin
);

// Password recovery routes
router.post(
  '/forgot-password',
  authLimiter,
  validate({ body: forgotPasswordSchema }),
  controller.initiatePasswordReset
);
router.post(
  '/reset-password',
  authLimiter,
  validate({ body: resetPasswordSchema }),
  controller.resetPassword
);

// Development test challenge reader (only active in development)
router.get('/dev-code/:challengeId', controller.getDevCode);

// Verification code resend (supports public flows & authenticated member flows)
router.post(
  '/resend-code',
  authLimiter,
  optionalAuthenticate,
  validate({ body: resendCodeSchema }),
  controller.resendCode
);

// Protected routes
router.get('/me', authenticate, controller.getCurrentUser);
router.post(
  '/verify-email',
  authenticate,
  authLimiter,
  validate({ body: verifyEmailSchema }),
  controller.verifyEmail
);
router.patch('/profile', authenticate, validate({ body: updateProfileSchema }), controller.updateProfile);
router.patch('/change-password', authenticate, validate({ body: changePasswordSchema }), controller.changePassword);
router.post(
  '/email-change/initiate',
  authenticate,
  authLimiter,
  validate({ body: initiateEmailChangeSchema }),
  controller.initiateEmailChange
);
router.post(
  '/email-change/verify',
  authenticate,
  authLimiter,
  validate({ body: verifyEmailChangeSchema }),
  controller.verifyEmailChange
);

export default router;
