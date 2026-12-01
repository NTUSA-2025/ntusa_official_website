-- CreateEnum
CREATE TYPE "LoginAuditResult" AS ENUM ('SUCCESS', 'DENIED');

-- CreateTable
CREATE TABLE "LoginAuditEvent" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" "LoginAuditResult" NOT NULL,
    "email" TEXT,
    "emailDomain" TEXT,
    "role" TEXT,
    "department" TEXT,
    "reason" TEXT,
    "environment" TEXT,
    "requestId" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "LoginAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginAlertState" (
    "key" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3) NOT NULL,
    "sentCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginAlertState_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "LoginAuditEvent_email_createdAt_idx" ON "LoginAuditEvent"("email", "createdAt");

-- CreateIndex
CREATE INDEX "LoginAuditEvent_createdAt_idx" ON "LoginAuditEvent"("createdAt");

-- CreateIndex
CREATE INDEX "LoginAuditEvent_result_ip_createdAt_idx" ON "LoginAuditEvent"("result", "ip", "createdAt");

