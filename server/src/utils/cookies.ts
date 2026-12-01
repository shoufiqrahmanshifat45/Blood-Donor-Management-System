import { CookieOptions } from 'express';
import { env } from '../config/env.js';

export const AUTH_COOKIE_NAME = 'bdms_token';

/**
 * Cookie options for setting secure authentication tokens.
 * Configures HttpOnly, Secure in production (or SameSite=None), and cross-origin compatible SameSite.
 */
export function getAuthCookieOptions(): CookieOptions {
  const sameSite = env.COOKIE_SAME_SITE;
  const secure = env.IS_PRODUCTION || sameSite === 'none';
  return {
    httpOnly: true,
    secure,
    sameSite,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days (matches JWT_EXPIRES_IN)
    path: '/',
  };
}

/**
 * Cookie options for clearing authentication tokens on logout.
 */
export function getClearAuthCookieOptions(): CookieOptions {
  const sameSite = env.COOKIE_SAME_SITE;
  const secure = env.IS_PRODUCTION || sameSite === 'none';
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
  };
}
