-- AlterEnum
ALTER TYPE "VerificationPurpose" ADD VALUE IF NOT EXISTS 'EMAIL_CHANGE';

-- CreateTable
CREATE TABLE "bd_divisions" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "bnName" TEXT NOT NULL,
    "bbsCode" TEXT,
    "url" TEXT,

    CONSTRAINT "bd_divisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bd_districts" (
    "id" INTEGER NOT NULL,
    "divisionId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "bnName" TEXT NOT NULL,
    "bbsCode" TEXT,
    "url" TEXT,
    "lat" TEXT,
    "lon" TEXT,

    CONSTRAINT "bd_districts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bd_upazilas" (
    "id" INTEGER NOT NULL,
    "districtId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "bnName" TEXT NOT NULL,
    "areaType" TEXT NOT NULL DEFAULT 'UPAZILA',
    "bbsCode" TEXT,
    "url" TEXT,

    CONSTRAINT "bd_upazilas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bd_unions" (
    "id" INTEGER NOT NULL,
    "upazilaId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "bnName" TEXT NOT NULL,
    "bbsCode" TEXT,
    "url" TEXT,

    CONSTRAINT "bd_unions_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "dateOfBirth" TIMESTAMP(3),
ADD COLUMN     "gender" "Gender",
ADD COLUMN     "permanentAddressDetails" TEXT,
ADD COLUMN     "permanentDistrictId" INTEGER,
ADD COLUMN     "permanentDistrictName" TEXT,
ADD COLUMN     "permanentDivisionId" INTEGER,
ADD COLUMN     "permanentDivisionName" TEXT,
ADD COLUMN     "permanentHouseRoad" TEXT,
ADD COLUMN     "permanentPostalCode" TEXT,
ADD COLUMN     "permanentUnionId" INTEGER,
ADD COLUMN     "permanentUnionName" TEXT,
ADD COLUMN     "permanentUpazilaId" INTEGER,
ADD COLUMN     "permanentUpazilaName" TEXT,
ADD COLUMN     "permanentVillageArea" TEXT,
ADD COLUMN     "presentAddressDetails" TEXT,
ADD COLUMN     "presentDistrictId" INTEGER,
ADD COLUMN     "presentDistrictName" TEXT,
ADD COLUMN     "presentDivisionId" INTEGER,
ADD COLUMN     "presentDivisionName" TEXT,
ADD COLUMN     "presentHouseRoad" TEXT,
ADD COLUMN     "presentPostalCode" TEXT,
ADD COLUMN     "presentUnionId" INTEGER,
ADD COLUMN     "presentUnionName" TEXT,
ADD COLUMN     "presentUpazilaId" INTEGER,
ADD COLUMN     "presentUpazilaName" TEXT,
ADD COLUMN     "presentVillageArea" TEXT,
ADD COLUMN     "sameAsPresentAddress" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "donors" ADD COLUMN     "districtId" INTEGER,
ADD COLUMN     "divisionId" INTEGER,
ADD COLUMN     "divisionName" TEXT,
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "unionId" INTEGER,
ADD COLUMN     "unionName" TEXT,
ADD COLUMN     "upazilaId" INTEGER;

-- AlterTable
ALTER TABLE "verification_challenges" ADD COLUMN     "targetEmail" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "bd_divisions_name_key" ON "bd_divisions"("name");

-- CreateIndex
CREATE INDEX "bd_districts_divisionId_idx" ON "bd_districts"("divisionId");

-- CreateIndex
CREATE UNIQUE INDEX "bd_districts_divisionId_name_key" ON "bd_districts"("divisionId", "name");

-- CreateIndex
CREATE INDEX "bd_upazilas_districtId_idx" ON "bd_upazilas"("districtId");

-- CreateIndex
CREATE INDEX "bd_upazilas_areaType_idx" ON "bd_upazilas"("areaType");

-- CreateIndex
CREATE UNIQUE INDEX "bd_upazilas_districtId_name_areaType_key" ON "bd_upazilas"("districtId", "name", "areaType");

-- CreateIndex
CREATE INDEX "bd_unions_upazilaId_idx" ON "bd_unions"("upazilaId");

-- CreateIndex
CREATE INDEX "users_presentDistrictId_presentUpazilaId_idx" ON "users"("presentDistrictId", "presentUpazilaId");

-- CreateIndex
CREATE INDEX "donors_districtId_upazilaId_idx" ON "donors"("districtId", "upazilaId");

-- AddForeignKey
ALTER TABLE "bd_districts" ADD CONSTRAINT "bd_districts_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "bd_divisions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bd_upazilas" ADD CONSTRAINT "bd_upazilas_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "bd_districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bd_unions" ADD CONSTRAINT "bd_unions_upazilaId_fkey" FOREIGN KEY ("upazilaId") REFERENCES "bd_upazilas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_presentDivisionId_fkey" FOREIGN KEY ("presentDivisionId") REFERENCES "bd_divisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_presentDistrictId_fkey" FOREIGN KEY ("presentDistrictId") REFERENCES "bd_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_presentUpazilaId_fkey" FOREIGN KEY ("presentUpazilaId") REFERENCES "bd_upazilas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_presentUnionId_fkey" FOREIGN KEY ("presentUnionId") REFERENCES "bd_unions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_permanentDivisionId_fkey" FOREIGN KEY ("permanentDivisionId") REFERENCES "bd_divisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_permanentDistrictId_fkey" FOREIGN KEY ("permanentDistrictId") REFERENCES "bd_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_permanentUpazilaId_fkey" FOREIGN KEY ("permanentUpazilaId") REFERENCES "bd_upazilas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_permanentUnionId_fkey" FOREIGN KEY ("permanentUnionId") REFERENCES "bd_unions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
