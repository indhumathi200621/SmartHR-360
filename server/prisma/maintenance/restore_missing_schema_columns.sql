ALTER TABLE "Attendance"
  ADD COLUMN IF NOT EXISTS "earlyDepartureNote" TEXT;

ALTER TABLE "LeaveType"
  ADD COLUMN IF NOT EXISTS "daysAllowedPerYear" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "policy" JSONB;

ALTER TABLE "LeaveBalance"
  ADD COLUMN IF NOT EXISTS "pendingDays" DECIMAL(6,2) NOT NULL DEFAULT 0;

ALTER TYPE "CorrectionStatus" ADD VALUE IF NOT EXISTS 'TL_RECOMMENDED';
ALTER TYPE "LeaveDuration" ADD VALUE IF NOT EXISTS 'MULTI_DAY';

ALTER TABLE "AttendanceCorrection"
  ADD COLUMN IF NOT EXISTS "dateString" VARCHAR(10) NOT NULL DEFAULT '';

UPDATE "AttendanceCorrection" AS correction
SET "dateString" = attendance."dateString"
FROM "Attendance" AS attendance
WHERE correction."attendanceId" = attendance."id"
  AND correction."dateString" = '';

ALTER TABLE "AttendanceCorrection"
  ALTER COLUMN "attendanceId" DROP NOT NULL;

ALTER TABLE "AttendanceVerification"
  ALTER COLUMN "latitude" DROP NOT NULL,
  ALTER COLUMN "longitude" DROP NOT NULL;

CREATE INDEX IF NOT EXISTS "AttendanceCorrection_requesterId_dateString_idx"
  ON "AttendanceCorrection"("requesterId", "dateString");
