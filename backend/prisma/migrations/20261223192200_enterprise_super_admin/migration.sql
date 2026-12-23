-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'SYSTEM_ADMIN', 'SUPPORT_ADMIN', 'FINANCE_AUDITOR', 'MODERATOR');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "adminMfaEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "adminMfaSecret" VARCHAR(128),
ADD COLUMN     "adminRole" "AdminRole",
ADD COLUMN     "lastReauthAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "EmailDeliveryLog" (
    "id" UUID NOT NULL,
    "toEmail" VARCHAR(255) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "template" VARCHAR(64) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "errorMessage" VARCHAR(500),
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailDeliveryLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackupRecord" (
    "id" UUID NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "sha256Checksum" VARCHAR(64),
    "status" VARCHAR(32) NOT NULL,
    "location" VARCHAR(255) NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BackupRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityEvent" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "eventType" VARCHAR(64) NOT NULL,
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(512),
    "detailsJson" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SecurityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemAnnouncement" (
    "id" UUID NOT NULL,
    "titleEn" VARCHAR(160) NOT NULL,
    "titleBn" VARCHAR(160) NOT NULL,
    "bodyEn" VARCHAR(1000) NOT NULL,
    "bodyBn" VARCHAR(1000) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_status_createdAt_idx" ON "EmailDeliveryLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BackupRecord_createdAt_idx" ON "BackupRecord"("createdAt");

-- CreateIndex
CREATE INDEX "SecurityEvent_eventType_createdAt_idx" ON "SecurityEvent"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "SecurityEvent_userId_createdAt_idx" ON "SecurityEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SystemAnnouncement_isActive_createdAt_idx" ON "SystemAnnouncement"("isActive", "createdAt");
