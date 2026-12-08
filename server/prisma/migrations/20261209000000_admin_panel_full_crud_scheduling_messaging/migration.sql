-- Additive Migration: Admin Panel Full CRUD, Scheduling, Donations Tracking & Messaging
-- Preserves all existing production tables, rows, users, donors, requests, and history.

-- 1. Extend AppointmentStatus & NotificationType enums additively
ALTER TYPE "AppointmentStatus" ADD VALUE IF NOT EXISTS 'Confirmed';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'DONOR_MESSAGE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REQUEST_MESSAGE';

-- 2. Create DonationStatus enum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DonationStatus') THEN
    CREATE TYPE "DonationStatus" AS ENUM ('Completed', 'Pending', 'Cancelled');
  END IF;
END$$;

-- 3. Soft-delete support on donors (preserves historical donations, appointments, and requests)
ALTER TABLE "donors" ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "donors" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
ALTER TABLE "donors" ADD COLUMN IF NOT EXISTS "deletedById" TEXT;
CREATE INDEX IF NOT EXISTS "donors_isDeleted_idx" ON "donors"("isDeleted");

-- 4. BloodRequest donor assignment support
ALTER TABLE "blood_requests" ADD COLUMN IF NOT EXISTS "assignedDonorId" TEXT;
CREATE INDEX IF NOT EXISTS "blood_requests_assignedDonorId_idx" ON "blood_requests"("assignedDonorId");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'blood_requests_assignedDonorId_fkey'
  ) THEN
    ALTER TABLE "blood_requests"
      ADD CONSTRAINT "blood_requests_assignedDonorId_fkey"
      FOREIGN KEY ("assignedDonorId") REFERENCES "donors"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END$$;

-- 5. Appointment linkage to BloodRequest
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "bloodRequestId" TEXT;
CREATE INDEX IF NOT EXISTS "appointments_bloodRequestId_idx" ON "appointments"("bloodRequestId");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'appointments_bloodRequestId_fkey'
  ) THEN
    ALTER TABLE "appointments"
      ADD CONSTRAINT "appointments_bloodRequestId_fkey"
      FOREIGN KEY ("bloodRequestId") REFERENCES "blood_requests"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END$$;

-- 6. BloodDonation status & appointment deduplication
ALTER TABLE "blood_donations" ADD COLUMN IF NOT EXISTS "appointmentId" TEXT;
ALTER TABLE "blood_donations" ADD COLUMN IF NOT EXISTS "status" "DonationStatus" NOT NULL DEFAULT 'Completed';
CREATE UNIQUE INDEX IF NOT EXISTS "blood_donations_appointmentId_key" ON "blood_donations"("appointmentId");
CREATE INDEX IF NOT EXISTS "blood_donations_status_idx" ON "blood_donations"("status");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'blood_donations_appointmentId_fkey'
  ) THEN
    ALTER TABLE "blood_donations"
      ADD CONSTRAINT "blood_donations_appointmentId_fkey"
      FOREIGN KEY ("appointmentId") REFERENCES "appointments"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END$$;

-- 7. Notification / Admin Messaging metadata
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "senderId" TEXT;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "donorId" TEXT;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "bloodRequestId" TEXT;
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "channel" TEXT NOT NULL DEFAULT 'IN_APP';
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "deliveryStatus" TEXT NOT NULL DEFAULT 'STORED';
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "recipientLabel" TEXT;
CREATE INDEX IF NOT EXISTS "notifications_donorId_idx" ON "notifications"("donorId");
CREATE INDEX IF NOT EXISTS "notifications_bloodRequestId_idx" ON "notifications"("bloodRequestId");
