-- Additive Migration: Member Registration Email Verification Support
-- Safe & non-destructive: defaults emailVerified=true for all existing accounts so existing members and Admins/Super Admins remain unaffected.

ALTER TYPE "VerificationPurpose" ADD VALUE IF NOT EXISTS 'EMAIL_VERIFICATION';

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emailVerified" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);

