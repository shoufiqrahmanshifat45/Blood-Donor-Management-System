-- Additive Migration: Separated Role-Aware Admin & Member Notification System
-- Zero destructive changes; preserves all existing users, donors, requests, and notification/message history.

-- 1. Create NotificationAudience & NotificationCategory enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationAudience') THEN
    CREATE TYPE "NotificationAudience" AS ENUM ('ADMIN', 'MEMBER', 'ALL_MEMBERS');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'NotificationCategory') THEN
    CREATE TYPE "NotificationCategory" AS ENUM (
      'DONOR_REGISTRATION',
      'BLOOD_REQUEST',
      'EMERGENCY_ALERT',
      'REQUEST_UPDATE',
      'DONOR_OPPORTUNITY',
      'DONOR_AVAILABILITY',
      'APPOINTMENT_UPDATE',
      'DONATION_UPDATE',
      'ADMIN_MESSAGE',
      'SYSTEM_ANNOUNCEMENT'
    );
  END IF;
END$$;

-- 2. Extend notifications table additively
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "appointmentId" TEXT;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "audience" "NotificationAudience" NOT NULL DEFAULT 'MEMBER';
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "category" "NotificationCategory" NOT NULL DEFAULT 'SYSTEM_ANNOUNCEMENT';
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "targetRole" "Role";
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "readAt" TIMESTAMP(3);
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "eventKey" TEXT;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "metadata" JSONB;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "notifications_appointmentId_idx" ON "notifications"("appointmentId");
CREATE INDEX IF NOT EXISTS "notifications_audience_createdAt_idx" ON "notifications"("audience", "createdAt");
CREATE INDEX IF NOT EXISTS "notifications_category_idx" ON "notifications"("category");
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_userId_eventKey_key" ON "notifications"("userId", "eventKey");

-- 3. Safely classify historical records so private messages never appear in the Admin operational feed
UPDATE "notifications"
SET
  "audience" = 'MEMBER'::"NotificationAudience",
  "category" = 'ADMIN_MESSAGE'::"NotificationCategory"
WHERE "type" IN ('DONOR_MESSAGE', 'REQUEST_MESSAGE');

UPDATE "notifications"
SET "category" = 'APPOINTMENT_UPDATE'::"NotificationCategory"
WHERE "type" = 'APPOINTMENT';

UPDATE "notifications"
SET "category" = 'DONATION_UPDATE'::"NotificationCategory"
WHERE "relatedEntityType" = 'BloodDonation';

UPDATE "notifications"
SET
  "audience" = 'ADMIN'::"NotificationAudience",
  "category" = 'DONATION_UPDATE'::"NotificationCategory"
WHERE "type" = 'STOCK_ALERT';

-- 4. Create per-user read tracking table for ALL_MEMBERS broadcast announcements
CREATE TABLE IF NOT EXISTS "notification_read_states" (
  "id" TEXT NOT NULL,
  "notificationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_read_states_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_read_states_notificationId_userId_key"
  ON "notification_read_states"("notificationId", "userId");
CREATE INDEX IF NOT EXISTS "notification_read_states_userId_idx"
  ON "notification_read_states"("userId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notification_read_states_notificationId_fkey'
  ) THEN
    ALTER TABLE "notification_read_states"
      ADD CONSTRAINT "notification_read_states_notificationId_fkey"
      FOREIGN KEY ("notificationId") REFERENCES "notifications"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notification_read_states_userId_fkey'
  ) THEN
    ALTER TABLE "notification_read_states"
      ADD CONSTRAINT "notification_read_states_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END$$;
