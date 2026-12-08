-- CreateEnum
CREATE TYPE "VerificationPurpose" AS ENUM ('ADMIN_LOGIN', 'PASSWORD_RESET');

-- AlterTable
ALTER TABLE "users" ALTER COLUMN "role" SET DEFAULT 'DONOR';

-- CreateTable
CREATE TABLE IF NOT EXISTS "playing_with_neon" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "value" REAL,

    CONSTRAINT "playing_with_neon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_challenges" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "purpose" "VerificationPurpose" NOT NULL DEFAULT 'ADMIN_LOGIN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "isUsed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "verification_challenges_userId_purpose_idx" ON "verification_challenges"("userId", "purpose");

-- CreateIndex
CREATE INDEX "verification_challenges_expiresAt_idx" ON "verification_challenges"("expiresAt");

-- AddForeignKey
ALTER TABLE "verification_challenges" ADD CONSTRAINT "verification_challenges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
