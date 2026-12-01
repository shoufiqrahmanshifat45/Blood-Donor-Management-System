import dotenv from 'dotenv';
import path from 'path';

// Load environment variables from server/.env or root .env
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';
const IS_TEST = NODE_ENV === 'test';
const DEV_JWT_FALLBACK = 'dev_blood_donor_secret_key_change_in_production_32chars';

const jwtSecret = process.env.JWT_SECRET || DEV_JWT_FALLBACK;
if (IS_PRODUCTION && (!process.env.JWT_SECRET || jwtSecret === DEV_JWT_FALLBACK || jwtSecret.length < 32)) {
  throw new Error(
    'FATAL: JWT_SECRET must be set to a strong random string (at least 32 characters) when NODE_ENV=production.'
  );
}

if (IS_PRODUCTION && !process.env.DATABASE_URL) {
  throw new Error('FATAL: DATABASE_URL must be set when NODE_ENV=production.');
}

function parseCookieSameSite(value?: string): 'strict' | 'lax' | 'none' {
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'strict' || normalized === 'lax' || normalized === 'none') {
    return normalized;
  }
  // Cross-origin Vercel (frontend) <-> Render (backend) requires SameSite=None over HTTPS in production
  return IS_PRODUCTION ? 'none' : 'lax';
}

export const env = {
  PORT: parseInt(process.env.PORT || '5000', 10),
  NODE_ENV,
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/blood_donor_db?schema=public',
  DIRECT_URL: process.env.DIRECT_URL || process.env.DATABASE_URL || '',
  CORS_ORIGINS: (process.env.CORS_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  JWT_SECRET: jwtSecret,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  COOKIE_SAME_SITE: parseCookieSameSite(process.env.COOKIE_SAME_SITE),
  IS_PRODUCTION,
  IS_TEST,
  RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000, // 15 minutes
  RATE_LIMIT_MAX: parseInt(process.env.RATE_LIMIT_MAX || '200', 10),
  RATE_LIMIT_AUTH_MAX: parseInt(process.env.RATE_LIMIT_AUTH_MAX || '25', 10),
};
