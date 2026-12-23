-- CreateEnum
CREATE TYPE "DocumentCheckStatus" AS ENUM ('VERIFIED', 'REJECTED', 'UNVERIFIED');

-- DropIndex
DROP INDEX "Expense_eventId_invoiceNumber_idx";

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN     "documentCheck" JSONB,
ADD COLUMN     "documentCheckStatus" "DocumentCheckStatus" NOT NULL DEFAULT 'UNVERIFIED',
ADD COLUMN     "documentType" TEXT;
